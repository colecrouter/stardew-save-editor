import { expect, it } from "@effect/vitest";
import { Effect, Exit } from "effect";

import {
	initializeCalendarDocument,
	valleyWeather,
} from "../../src/lib/editor/calendar/calendar-document.ts";
import { CalendarSeason } from "../../src/lib/editor/calendar/calendarSeason.ts";
import { getStatValue } from "../../src/lib/editor/character/player-stats.ts";
import type {
	DomainState,
	DomainValue,
	SaveDocument,
} from "../../src/lib/editor/session/domain.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history.ts";
import {
	coreOperations,
	EditorOperations,
	type Operations,
} from "../../src/lib/editor/session/operations.ts";
import {
	requireArray,
	requireDefined,
	requireRecord,
} from "../helpers/assertions.ts";
import {
	documentFixture,
	editorFixture,
	malformedFixture,
} from "../helpers/fixtures/document.ts";
import {
	calendarFarmFixture,
	calendarSoilFixture,
} from "../helpers/fixtures/farm.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";
import { fixtureGame, loadFullSaveFixture } from "./fixture.ts";

const gameOf = fixtureGame;
// Read only the serialized fields used by these assertions, checking their raw container.
const calendarOf = (domain: DomainState) => {
	const calendar = requireRecord(domain["calendar"]);
	return {
		today: calendar["today"],
		tomorrow: calendar["tomorrow"],
		watering: requireArray(calendar["watering"]),
	};
};
const today = (value: string) =>
	({ type: "calendar-weather", day: "today", value }) as const;
const day = (value: number) =>
	({ type: "calendar-date", change: { day: value } }) as const;

it.effect(
	"moves backward across a year boundary while preserving farm and farmhand records",
	() =>
		Effect.gen(function* () {
			const document = editorFixture();
			const game = document.SaveGame;
			// Start on Spring 1 of year two with an independently tracked farmhand.
			game.year = 2;
			game.currentSeason = CalendarSeason.Spring;
			game.dayOfMonth = 1;
			game.player.stats = { Values: [{ key: "daysPlayed", value: 113 }] };
			game.weatherForTomorrow = "Rain";
			game.farmhands = [
				{
					...structuredClone(game.player),
					name: "Guest",
					UniqueMultiplayerID: 2n,
					stats: { Values: [{ key: "daysPlayed", value: 7 }] },
				},
			];
			// Import first so nullable defaults match a real editing session.
			const session = yield* makeHistorySession(
				parser.parse(exportDocument(document)),
			);
			const before = yield* session.snapshot;
			const after = yield* session.execute([
				{
					type: "calendar-date",
					change: { year: 1, season: CalendarSeason.Winter, day: 28 },
				},
			]);
			const result = after.document.SaveGame;

			// Year one ends on the 112th played day. The farmhand date copy
			// follows the host's date, while their independent statistic stays put.
			expect(getStatValue(result.player, "daysPlayed")).toBe(112);
			expect(result.farmhands[0]).toMatchObject({
				yearForSaveGame: 1,
				seasonForSaveGame: 3,
				dayOfMonthForSaveGame: 28,
				stats: { Values: [{ key: "daysPlayed", value: 7 }] },
			});
			expect(result.locations).toEqual(before.document.SaveGame.locations);
			expect(result.player.questLog).toEqual(
				before.document.SaveGame.player.questLog,
			);
			expect(calendarOf(after.domainState).tomorrow).toBe("Sun");
			expect(parser.parse(exportDocument(after.document))).toEqual(
				after.document,
			);
			expect((yield* session.undo).document).toEqual(before.document);
		}),
);

it.effect(
	"a real-save date transaction updates all farmers, exports unknown data and restores domain state with undo/redo",
	() =>
		Effect.gen(function* () {
			const original = yield* Effect.promise(loadFullSaveFixture);
			const game = gameOf(original);
			game.farmhands = [
				{
					...structuredClone(game.player),
					UniqueMultiplayerID: 123456789n,
					name: "Calendar guest",
				},
			];
			const before = structuredClone(original);
			const session = yield* makeHistorySession(original);
			const after = yield* session.execute([
				{
					type: "calendar-date",
					change: { year: 2, season: CalendarSeason.Spring, day: 8 },
				},
			]);
			expect(original).toEqual(before);
			const result = gameOf(after.document);
			expect(getStatValue(result.player, "daysPlayed")).toBe(120);
			for (const player of [
				result.player,
				...(!Array.isArray(result.farmhands) ? [] : result.farmhands),
			]) {
				expect.assert(player != null, "Expected a populated fixture farmer");
				expect(player.yearForSaveGame).toBe(2);
				expect(player.dayOfMonthForSaveGame).toBe(8);
				expect(player.seasonForSaveGame).toBe(0);
			}
			expect(after.entries[0]?.intent.label).toContain("Spring 8");
			const allowed = [
				"/SaveGame/year",
				"/SaveGame/dayOfMonth",
				"/SaveGame/currentSeason",
				"/SaveGame/player/stats/Values",
				"/SaveGame/player/dayOfMonthForSaveGame",
				"/SaveGame/player/seasonForSaveGame",
				"/SaveGame/player/yearForSaveGame",
				"/SaveGame/farmhands",
			];
			expect(
				after.entries[0]?.forward.every((change) =>
					allowed.some(
						(path) =>
							change.path === path || change.path.startsWith(`${path}/`),
					),
				),
			).toBe(true);
			expect(result.locations).toEqual(game.locations);
			expect(result.player.items).toEqual(game.player.items);
			expect(parser.parse(exportDocument(after.document))).toEqual(
				after.document,
			);
			expect((yield* session.undo).document).toEqual(before);
			const redone = yield* session.redo;
			expect(redone.document).toEqual(after.document);
			expect(redone.domainState).toEqual(after.domainState);
		}),
);

it.effect(
	"rain provenance and ordinary choices survive weather undo/redo and a festival round trip",
	() =>
		Effect.gen(function* () {
			const original = yield* Effect.promise(loadFullSaveFixture);
			const farm = gameOf(original).locations.find(
				(location) => location?.name === "Farm",
			);
			const soils =
				farm?.terrainFeatures?.filter(
					(entry) =>
						entry.value.$type === "StardewValley.TerrainFeatures.HoeDirt",
				) ?? [];
			const [dry, wet] = soils;
			if (
				!dry ||
				!wet ||
				dry.value.$type !== "StardewValley.TerrainFeatures.HoeDirt" ||
				wet.value.$type !== "StardewValley.TerrainFeatures.HoeDirt"
			)
				throw new Error("Missing soil fixture");
			dry.value.state = 0;
			wet.value.state = 1;
			for (const name of ["Forest", "IslandWest"]) {
				const location = gameOf(original).locations.find(
					(candidateLocation) => candidateLocation?.name === name,
				);
				if (!location) throw new Error(`Missing ${name}`);
				location.terrainFeatures = [structuredClone(dry)];
			}
			const stateOf = (
				document: SaveDocument,
				target: typeof dry,
				locationName = "Farm",
			) =>
				gameOf(document)
					.locations.find((location) => location?.name === locationName)
					?.terrainFeatures?.find(
						(entry) =>
							entry.key.X === target.key.X && entry.key.Y === target.key.Y,
					)?.value.state;
			const session = yield* makeHistorySession(original);
			yield* session.execute([today("Sun")]);
			const rainy = yield* session.execute([today("Rain")]);
			expect(stateOf(rainy.document, dry)).toBe(1);
			expect(stateOf(rainy.document, dry, "Forest")).toBe(1);
			expect(stateOf(rainy.document, dry, "IslandWest")).toBe(0);
			expect(calendarOf(rainy.domainState).watering.length).toBeGreaterThan(0);
			expect(stateOf((yield* session.undo).document, dry)).toBe(0);
			expect((yield* session.redo).domainState).toEqual(rainy.domainState);
			const sunny = yield* session.execute([today("Sun")]);
			expect(stateOf(sunny.document, dry)).toBe(0);
			expect(stateOf(sunny.document, wet)).toBe(1);
			expect(stateOf(sunny.document, dry, "Forest")).toBe(0);
			expect(stateOf(sunny.document, dry, "IslandWest")).toBe(0);
			expect((yield* session.undo).domainState).toEqual(rainy.domainState);
			yield* session.execute([day(13)]);
			expect(calendarOf((yield* session.snapshot).domainState).today).toBe(
				"Festival",
			);
			const restored = yield* session.execute([day(14)]);
			expect(calendarOf(restored.domainState).today).toBe("Rain");
			expect(stateOf(restored.document, dry)).toBe(1);
			expect(parser.parse(exportDocument(restored.document))).toEqual(
				restored.document,
			);
		}),
);

it.effect(
	"a failed calendar group preserves the document, metadata, identities and redo branch",
	() =>
		Effect.gen(function* () {
			const session = yield* makeHistorySession(calendarFarmFixture());
			yield* session.execute([today("Sun")]);
			yield* session.undo;
			const before = yield* session.snapshot;
			expect(
				Exit.isFailure(
					yield* Effect.exit(session.execute([today("Sun"), day(100)])),
				),
			).toBe(true);
			expect(yield* session.snapshot).toEqual(before);
			expect(gameOf((yield* session.redo).document).isRaining).toBe(false);
		}),
);

it.effect(
	"unannotated target content changes is rejected and undo restores a usable calendar binding",
	() => {
		const adapter: Operations = {
			prepare: (state, action) =>
				coreOperations.prepare(state, action).pipe(
					Effect.map((prepared) => {
						if (action.type === "farm-name") {
							const farm = gameOf(prepared.document).locations.find(
								(location) => location?.name === "Farm",
							);
							const entry = farm?.terrainFeatures?.find(
								(candidateEntry) =>
									candidateEntry.value.$type ===
									"StardewValley.TerrainFeatures.HoeDirt",
							);
							if (!entry) throw new Error("Missing soil fixture");
							entry.value = {
								...entry.value,
								health: 999,
							};
						}
						return prepared;
					}),
				),
		};
		return Effect.gen(function* () {
			// The first weather change publishes bindings before the raw edit.
			const document = calendarSoilFixture();
			document.SaveGame.isRaining = true;
			const session = yield* makeHistorySession(document);
			yield* session.execute([today("Sun")]);
			yield* session.execute([{ type: "farm-name", value: "Changed target" }]);
			const before = yield* session.snapshot;
			expect(
				Exit.isFailure(yield* Effect.exit(session.execute([today("Rain")]))),
			).toBe(true);
			expect(yield* session.snapshot).toEqual(before);
			yield* session.undo;
			expect(
				gameOf((yield* session.execute([today("Rain")])).document).isRaining,
			).toBe(true);
		}).pipe(Effect.provideService(EditorOperations, adapter));
	},
);

it.effect(
	"mod weather names and original flags return after forced festival weather",
	() =>
		Effect.gen(function* () {
			// Pair the unknown weather name with saved rain flags before forcing a festival.
			const original = calendarFarmFixture();
			original.SaveGame.dayOfMonth = 6;
			original.SaveGame.isRaining = true;
			original.SaveGame.player.stats = {
				Values: [{ key: "daysPlayed", value: 6 }],
			};
			original.SaveGame.locationWeather = [
				{
					key: "Default",
					value: { Weather: "Mod.Meteors", weather: "Mod.Meteors" },
				},
			];
			const session = yield* makeHistorySession(original);
			yield* session.execute([day(13)]);
			const restored = yield* session.execute([day(14)]);
			expect(calendarOf(restored.domainState).today).toBe("Mod.Meteors");
			expect(gameOf(restored.document).isRaining).toBe(true);
			expect(valleyWeather(gameOf(restored.document))?.Weather).toBe(
				"Mod.Meteors",
			);
		}),
);

it.effect(
	"malformed calendar metadata and unsupported calendar documents fail before publication",
	() =>
		Effect.gen(function* () {
			const fixture = calendarFarmFixture();
			const session = yield* makeHistorySession(
				fixture,
				{},
				{ calendar: { version: 999 } },
			);
			const before = yield* session.snapshot;
			expect(
				Exit.isFailure(yield* Effect.exit(session.execute([day(8)]))),
			).toBe(true);
			expect(yield* session.snapshot).toEqual(before);
			const tiny = yield* makeHistorySession(documentFixture());
			const tinyBefore = yield* tiny.snapshot;
			expect(Exit.isFailure(yield* Effect.exit(tiny.execute([day(8)])))).toBe(
				true,
			);
			expect(yield* tiny.snapshot).toEqual(tinyBefore);
			const malformed = structuredClone(fixture);
			// Empty arrays are valid dictionaries in the plain model; use an object
			// to retain this regression test's deliberately malformed container.
			Object.assign(requireDefined(gameOf(malformed).player.stats), {
				Values: { unsupported: true },
			});
			const badStats = yield* makeHistorySession(malformed);
			const badStatsBefore = yield* badStats.snapshot;
			expect(
				Exit.isFailure(yield* Effect.exit(badStats.execute([day(8)]))),
			).toBe(true);
			expect(yield* badStats.snapshot).toEqual(badStatsBefore);
		}),
);

it.effect("calendar no-ops don't initialize hidden history or metadata", () =>
	Effect.gen(function* () {
		// Use ordinary rain beyond the first-week weather locks, so writing
		// the current weather exercises the same no-op as the public save.
		const document = calendarFarmFixture();
		document.SaveGame.dayOfMonth = 6;
		document.SaveGame.isRaining = true;
		document.SaveGame.player.stats = {
			Values: [{ key: "daysPlayed", value: 6 }],
		};
		const session = yield* makeHistorySession(document);
		const before = yield* session.snapshot;
		const after = yield* session.execute([today("Rain")]);
		expect(after).toEqual(before);
	}),
);

it.effect(
	"green rain is a forecast choice rather than an ordinary current-weather shortcut",
	() =>
		Effect.gen(function* () {
			// Seed the valley mirror explicitly so both forecast representations are tested.
			const document = calendarFarmFixture();
			document.SaveGame.locationWeather = [
				{
					key: "Default",
					value: { Weather: "Sun", WeatherForTomorrow: "Sun" },
				},
			];
			const session = yield* makeHistorySession(document);
			yield* session.execute([
				{
					type: "calendar-date",
					change: { year: 2, season: CalendarSeason.Summer, day: 8 },
				},
			]);
			const before = yield* session.snapshot;
			expect(
				Exit.isFailure(
					yield* Effect.exit(session.execute([today("GreenRain")])),
				),
			).toBe(true);
			expect(yield* session.snapshot).toEqual(before);
			const forecast = yield* session.execute([
				{ type: "calendar-weather", day: "tomorrow", value: "GreenRain" },
			]);
			expect(gameOf(forecast.document).weatherForTomorrow).toBe("GreenRain");
			expect(valleyWeather(gameOf(forecast.document))?.WeatherForTomorrow).toBe(
				"GreenRain",
			);
			expect((yield* session.undo).domainState).toEqual(before.domainState);
			expect((yield* session.redo).domainState).toEqual(forecast.domainState);
		}),
);

it.effect(
	"ambiguous bindings and orphaned watering marks fail before publication",
	() =>
		Effect.gen(function* () {
			const fixture = calendarSoilFixture();
			const initial = initializeCalendarDocument(gameOf(fixture));
			const [first, second] = initial.targets;
			if (!first || !second) throw new Error("Missing identity fixture");
			for (const invalid of [
				{
					...initial,
					targets: initial.targets.map((target) =>
						target === second ? { ...target, id: first.id } : target,
					),
				},
				{
					...initial,
					watering: [
						{ id: "missing", context: "Default", kind: "soil", before: 0 },
					],
				},
			]) {
				const session = yield* makeHistorySession(
					fixture,
					{},
					{ calendar: malformedFixture<DomainValue>(invalid) },
				);
				const before = yield* session.snapshot;
				expect(
					Exit.isFailure(yield* Effect.exit(session.execute([today("Sun")]))),
				).toBe(true);
				expect(yield* session.snapshot).toEqual(before);
			}
		}),
);

it.effect(
	"calendar and inventory operations share one transaction while preserving other domain state",
	() =>
		Effect.gen(function* () {
			const fixture = calendarFarmFixture();
			const initial: DomainState = { otherFeature: { retained: true } };
			const session = yield* makeHistorySession(fixture, {}, initial);
			const after = yield* session.execute(
				[
					{ type: "calendar-date", change: { year: 2, day: 8 } },
					{
						type: "money",
						farmerId: String(fixture.SaveGame.player.UniqueMultiplayerID),
						value: 1234,
					},
					{ type: "calendar-weather", day: "tomorrow", value: "Wind" },
				],
				"Prepare farm",
			);
			expect(after.entries).toHaveLength(1);
			expect(after.entries[0]?.actions).toHaveLength(3);
			expect(after.document.SaveGame.player.money).toBe(1234);
			expect(calendarOf(after.domainState).tomorrow).toBe("Wind");
			expect(after.domainState["otherFeature"]).toEqual(
				initial["otherFeature"],
			);
			const undone = yield* session.undo;
			expect(undone.document).toEqual(fixture);
			expect(undone.domainState).toEqual(initial);
			expect((yield* session.redo).domainState).toEqual(after.domainState);
		}),
);
