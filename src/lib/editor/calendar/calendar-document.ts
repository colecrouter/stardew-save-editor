import type {
	T_StardewValley_Network_LocationWeather as LocationWeatherClass,
	T_StardewValley_Farmer as Player,
	Value as Save,
} from "../../../../generated/save-format/save.ts";
import { getStatValue, setStatValue } from "../character/player-stats.ts";
import { stringifySavedData } from "../session/saved-data.ts";
import {
	type CalendarWeatherChoices,
	dateInRange,
	DAYS_PER_SEASON,
	forcedWeather,
	type GameDate,
	greenRainDay,
	isWeatherId,
	MAX_YEAR,
	nextDay,
	planCalendarWeather,
	seasonIndex,
	SEASONS,
	seasonWeathers,
	totalDays,
	WEATHER_FLAGS,
	type WeatherFlags,
	weatherFromFlags,
	type WeatherId,
} from "./calendar.ts";
import { CalendarDocumentError } from "./calendarErrors.ts";
import {
	planRainWatering,
	type WateringMark,
	type WateringTarget,
	type WateringWrite,
} from "./calendarWatering.ts";
import { locationWeatherContext } from "./locationWeather.ts";

export interface CalendarViewState {
	date: GameDate;
	daysPlayed: number;
	today: string;
	tomorrow: string;
	choices: CalendarWeatherChoices;
	loadedFlags: WeatherFlags;
}
export interface CalendarDocumentState extends CalendarViewState {
	version: 1;
	watering: WateringMark[];
	targets: { key: string; id: string; fingerprint: string }[];
}
export type CalendarEdit =
	| { type: "calendar-date"; change: Partial<GameDate> }
	| { type: "calendar-weather"; day: "today" | "tomorrow"; value: string };

export function valleyWeather(game: Save): LocationWeatherClass | undefined {
	return game.locationWeather?.find((entry) => entry.key === "Default")?.value;
}
const flags = [
	["isRaining", "IsRaining"],
	["isSnowing", "IsSnowing"],
	["isLightning", "IsLightning"],
	["isDebrisWeather", "IsDebrisWeather"],
	["isGreenRain", "IsGreenRain"],
] as const;

const fixed = (game: Save, state: CalendarViewState, tomorrow: boolean) => {
	const date = tomorrow ? nextDay(state.date) : state.date;
	return forcedWeather(
		date,
		state.daysPlayed + (tomorrow ? 1 : 0),
		greenRainDay(
			date.year,
			Number(game.uniqueIDForThisGame),
			game.useLegacyRandom === true,
		),
	);
};

export function readCalendarView(game: Save): CalendarViewState {
	const seasonText = (game.currentSeason ?? "").trim().toLowerCase();
	const seasonNumber = /^-?\d+$/.test(seasonText)
		? Number(seasonText)
		: Number.NaN;
	// A GameDate must contain an actual season. Reject unsupported spellings
	// instead of asserting that arbitrary saved text belongs to the season union.
	const season =
		SEASONS[seasonNumber] ??
		SEASONS.find((value) => value.toLowerCase() === seasonText);
	if (season === undefined)
		throw new CalendarDocumentError(
			{ code: "season-saved" },
			"Choose a valid saved season",
		);
	const weather = valleyWeather(game);
	const loadedFlags = {
		isRaining: game.isRaining === true,
		isSnowing: game.isSnowing === true,
		isLightning: game.isLightning === true,
		isDebrisWeather: game.isDebrisWeather === true,
		isGreenRain: weather?.IsGreenRain === true,
	} satisfies WeatherFlags;
	const fromFlags = weatherFromFlags(loadedFlags);
	const named = weather?.Weather ?? weather?.weather;
	const state = {
		date: {
			year: game.year ?? Number.NaN,
			season,
			day: game.dayOfMonth ?? Number.NaN,
		},
		daysPlayed: game.player ? getStatValue(game.player, "daysPlayed") : 0,
		today:
			named != null &&
			named !== "" &&
			(!isWeatherId(named) ||
				weatherFromFlags(WEATHER_FLAGS[named]) === fromFlags)
				? named
				: fromFlags,
		tomorrow: game.weatherForTomorrow ?? "Sun",
		choices: {},
		loadedFlags,
	} satisfies CalendarViewState;
	if (state.today !== fixed(game, state, false)?.weather)
		state.choices = { ...state.choices, today: state.today };
	if (state.tomorrow !== fixed(game, state, true)?.weather)
		state.choices = { ...state.choices, tomorrow: state.tomorrow };
	return state;
}

export function writeCalendarDate(
	game: Save,
	date: GameDate,
	players: readonly Player[] = [
		...(game.player ? [game.player] : []),
		...(game.farmhands ?? []).filter(
			(player): player is Player => player !== null,
		),
	],
) {
	const host = players[0];
	if (host) setStatValue(host, "daysPlayed", totalDays(date) + 1);
	game.year = date.year;
	game.currentSeason = date.season;
	game.dayOfMonth = date.day;
	for (const player of players) {
		player.dayOfMonthForSaveGame = date.day;
		player.seasonForSaveGame = seasonIndex(date.season);
		player.yearForSaveGame = date.year;
	}
}

export function writeCalendarToday(
	game: Save,
	id: string,
	loadedFlags: WeatherFlags,
) {
	const selected = isWeatherId(id) ? WEATHER_FLAGS[id] : loadedFlags;
	game.isRaining = selected.isRaining;
	game.isSnowing = selected.isSnowing;
	game.isLightning = selected.isLightning;
	game.isDebrisWeather = selected.isDebrisWeather;
	const weather = valleyWeather(game);
	if (!weather) return;
	weather.weather = id;
	weather.Weather = id;
	for (const [field, property] of flags) {
		weather[field] = selected[field];
		weather[property] = selected[field];
	}
}

export function writeCalendarTomorrow(game: Save, id: string) {
	game.weatherForTomorrow = id;
	const weather = valleyWeather(game);
	if (!weather) return;
	weather.weatherForTomorrow = id;
	weather.WeatherForTomorrow = id;
}

type BoundTarget =
	| Omit<Extract<WateringTarget, { kind: "soil" }>, "id">
	| Omit<Extract<WateringTarget, { kind: "bowl" }>, "id">;
interface TargetBinding {
	key: string;
	fingerprint: string;
	target: BoundTarget;
	write: (write: WateringWrite) => void;
}

/** Resolved by keys, never array positions. Unannotated topology/content changes fail closed. */
function bindings(game: Save): Map<string, TargetBinding> {
	const result = new Map<string, TargetBinding>();
	const locations = new Set<string>();
	const add = (binding: TargetBinding) => {
		if (result.has(binding.key))
			throw new CalendarDocumentError(
				{ code: "ambiguous" },
				"Calendar target key is ambiguous",
			);
		result.set(binding.key, binding);
	};
	for (const location of game.locations ?? []) {
		if (
			!location ||
			location.$type === "$unknown" ||
			location.name === undefined
		)
			continue;
		const context = locationWeatherContext({
			name: location.name,
			$type: location.$type,
		});
		if (location.isOutdoors !== true || context !== "Default") continue;
		const locationKey =
			location.uniqueName != null && location.uniqueName !== ""
				? location.uniqueName
				: location.name;
		if (locations.has(locationKey))
			throw new CalendarDocumentError(
				{ code: "ambiguous" },
				"Calendar location key is ambiguous",
			);
		locations.add(locationKey);
		for (const building of location.buildings ?? []) {
			if (!building || building.$type !== "StardewValley.Buildings.PetBowl")
				continue;
			if (!(building.id != null && building.id !== ""))
				throw new CalendarDocumentError(
					{ code: "bowl" },
					"A pet bowl is missing its building ID",
				);
			const { watered: _watered, ...detail } = building;
			add({
				key: JSON.stringify([locationKey, "bowl", building.id]),
				fingerprint: stringifySavedData(detail) ?? "",
				target: {
					context,
					outdoors: true,
					kind: "bowl",
					value: building.watered,
				},
				write: (write) => {
					if (write.kind !== "bowl")
						throw new CalendarDocumentError(
							{ code: "changed" },
							"Calendar target kind changed",
						);
					if (write.value === undefined) delete building.watered;
					else building.watered = write.value;
				},
			});
		}
		for (const entry of location.terrainFeatures ?? []) {
			const feature = entry.value;
			if (feature.$type !== "StardewValley.TerrainFeatures.HoeDirt") continue;
			const tile = entry.key;
			if (!Number.isInteger(tile.X) || !Number.isInteger(tile.Y))
				throw new CalendarDocumentError(
					{ code: "tile" },
					"A tilled tile is missing its map coordinates",
				);
			const { state: _state, ...detail } = feature;
			add({
				key: JSON.stringify([locationKey, "soil", tile.X, tile.Y]),
				fingerprint: stringifySavedData(detail) ?? "",
				target: { context, outdoors: true, kind: "soil", value: feature.state },
				write: (write) => {
					if (write.kind !== "soil")
						throw new CalendarDocumentError(
							{ code: "changed" },
							"Calendar target kind changed",
						);
					if (write.value === undefined) delete feature.state;
					else feature.state = write.value;
				},
			});
		}
	}
	return result;
}

function assertCalendarDocument(game: Save) {
	// Decoding establishes field shapes. Calendar operations additionally require
	// the optional date, host statistics and location collection to be present.
	if (
		game.year === undefined ||
		game.dayOfMonth === undefined ||
		!game.player?.stats ||
		game.locations === undefined
	)
		throw new CalendarDocumentError(
			{ code: "missing" },
			"Calendar requires a date, host stats and locations",
		);
}

export function initializeCalendarDocument(game: Save): CalendarDocumentState {
	assertCalendarDocument(game);
	return {
		...readCalendarView(game),
		version: 1,
		watering: [],
		targets: [...bindings(game).values()].map((binding, index) => ({
			key: binding.key,
			id: `calendar:${index + 1}`,
			fingerprint: binding.fingerprint,
		})),
	};
}

export function prepareCalendarDocument<T extends Save>(
	input: T,
	current: CalendarDocumentState,
	edit: CalendarEdit,
): { game: T; state: CalendarDocumentState } {
	assertCalendarDocument(input);
	const game = structuredClone(input);
	const state = structuredClone(current);
	const live = bindings(game);
	const resolve = (key: string) => {
		const binding = live.get(key);
		if (!binding)
			throw new CalendarDocumentError(
				{ code: "changed" },
				"A farm object is no longer available",
			);
		return binding;
	};
	if (
		live.size !== state.targets.length ||
		state.targets.some(
			(target) => live.get(target.key)?.fingerprint !== target.fingerprint,
		)
	)
		throw new CalendarDocumentError(
			{ code: "changed" },
			"Farm objects changed. Undo that edit before changing the date or weather.",
		);
	const ids = new Set(state.targets.map((target) => target.id));
	if (
		ids.size !== state.targets.length ||
		new Set(state.targets.map((target) => target.key)).size !==
			state.targets.length
	)
		throw new CalendarDocumentError(
			{ code: "ambiguous" },
			"Some farm objects could not be matched uniquely",
		);
	const owned = new Map(
		state.targets.map((target) => [target.id, resolve(target.key).target]),
	);
	const marks = new Set<string>();
	for (const mark of state.watering) {
		const target = owned.get(mark.id);
		if (
			!target ||
			target.kind !== mark.kind ||
			target.context !== mark.context ||
			marks.has(mark.id)
		)
			throw new CalendarDocumentError(
				{ code: "watering" },
				"Recorded watering no longer matches the farm",
			);
		marks.add(mark.id);
	}
	const writeToday = (id: string) => {
		const wasRaining = game.isRaining === true;
		writeCalendarToday(game, id, state.loadedFlags);
		const prepared = planRainWatering({
			targets: state.targets.map((target) => ({
				...resolve(target.key).target,
				id: target.id,
			})),
			provenance: state.watering,
			context: "Default",
			wasRaining,
			raining: game.isRaining === true,
		});
		for (const write of prepared.writes) {
			const target = state.targets.find(
				(targetCandidate) => targetCandidate.id === write.id,
			);
			if (!target)
				throw new CalendarDocumentError(
					{ code: "changed" },
					"A farm object is no longer available",
				);
			resolve(target.key).write(write);
		}
		state.watering = prepared.provenance;
		state.today = id;
	};
	if (edit.type === "calendar-date") {
		const { change } = edit;
		if (
			!(Object.keys(change).length > 0) ||
			Object.keys(change).some(
				(key) => !["year", "season", "day"].includes(key),
			)
		)
			throw new CalendarDocumentError(
				{ code: "field" },
				"Choose a calendar date field",
			);
		if (
			"year" in change &&
			(!Number.isInteger(change.year) ||
				change.year < 1 ||
				change.year > MAX_YEAR)
		)
			throw new CalendarDocumentError(
				{ code: "year", max: MAX_YEAR },
				`The year must be from 1 to ${MAX_YEAR}`,
			);
		if (
			"day" in change &&
			(!Number.isInteger(change.day) ||
				change.day < 1 ||
				change.day > DAYS_PER_SEASON)
		)
			throw new CalendarDocumentError(
				{ code: "day", max: DAYS_PER_SEASON },
				`The day must be from 1 to ${DAYS_PER_SEASON}`,
			);
		if (
			"season" in change &&
			!SEASONS.some((season) => season === change.season)
		)
			throw new CalendarDocumentError(
				{ code: "season" },
				"Choose a valid season",
			);
		state.date = dateInRange({ ...state.date, ...change });
		writeCalendarDate(game, state.date);
		state.daysPlayed = totalDays(state.date) + 1;
		const weather = planCalendarWeather({
			date: state.date,
			daysPlayed: state.daysPlayed,
			gameId: Number(game.uniqueIDForThisGame),
			legacyRandom: game.useLegacyRandom === true,
			choices: state.choices,
		});
		if (weather.today !== state.today) writeToday(weather.today);
		if (weather.tomorrow !== state.tomorrow) {
			writeCalendarTomorrow(game, weather.tomorrow);
			state.tomorrow = weather.tomorrow;
		}
	} else {
		const tomorrow = edit.day === "tomorrow";
		if (edit.day !== "today" && !tomorrow)
			throw new CalendarDocumentError(
				{ code: "weekday" },
				"Choose today or tomorrow",
			);
		const forced = fixed(game, state, tomorrow);
		const date = tomorrow ? nextDay(state.date) : state.date;
		const allowed: WeatherId[] = forced
			? [forced.weather]
			: seasonWeathers(date.season).filter(
					(id) => tomorrow || id !== "GreenRain",
				);
		if (!allowed.some((weather) => weather === edit.value))
			throw forced
				? new CalendarDocumentError(
						{ code: "forced", weather: forced.weather, date },
						forced.reason,
					)
				: new CalendarDocumentError(
						{ code: "weather" },
						"Weather is not allowed on this date",
					);
		if (tomorrow) {
			if (!forced) state.choices = { ...state.choices, tomorrow: edit.value };
			writeCalendarTomorrow(game, edit.value);
			state.tomorrow = edit.value;
		} else {
			if (!forced) state.choices = { ...state.choices, today: edit.value };
			writeToday(edit.value);
		}
	}
	return { game, state };
}
