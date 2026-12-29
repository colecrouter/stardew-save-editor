import {
	bundleInteger,
	bundleRoom,
	isBlueprint,
	parseReward,
} from "../community/bundle-reward.ts";
import { describeDiagnostic } from "./diagnostic-report.ts";
import type { SaveDiagnostic, SaveReport } from "./save-diagnostics.ts";

/**
 * Checks a decoded save document for
 * some known problems that would stop the game from loading it, or crash it
 * once loaded. Passing only means none of these checks found anything; it
 * doesn't prove the game will load the save.
 *
 * `errors` are definite problems; `warnings` are unusual but loadable.
 */

export interface SaveValidation {
	/** No errors were found (there may still be warnings) */
	valid: boolean;
	errors: string[];
	warnings: string[];
}

const SUPPORTED_VERSIONS = ["1.6"];

// The game stores money, item quality and the date as `int`s, so it can't read
// anything outside this range
const INT32_MIN = -2_147_483_648;
const INT32_MAX = 2_147_483_647;
// Stats are `uint`s (Stats.Values)
const UINT32_MAX = 4_294_967_295;
// The game's Season enum, in order
const SEASONS = ["spring", "summer", "fall", "winter"] as const;
const DAYS_PER_SEASON = 28;
// Normal, silver, gold and iridium (there is no quality 3). The game still
// loads other values, it just shows them oddly
const STAR_QUALITIES = new Set([0, 1, 2, 4]);
// This Rarecrow, (BC)126, keeps the hat it's wearing in `quality` (hat ID + 1)
const HAT_RARECROW_ID = "126";
// Bundle 36 belongs to the Abandoned Joja Mart, area index 6 in the game's lookup.
const MISSING_BUNDLE = 36;
const ABANDONED_JOJA_MART_AREA = 6;
// Unknown room prefixes index a missing area (-1) in the game.
const bundleRooms = new Set<string>([
	"Crafts Room",
	"Pantry",
	"Fish Tank",
	"Boiler Room",
	"Bulletin Board",
	"Vault",
	"Abandoned Joja Mart",
]);

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

// The typed codec represents lists and dictionary entries as plain arrays.
const savedList = (value: unknown): readonly unknown[] =>
	Array.isArray(value) ? value : [];

// A whole number, as the game's XML reader would accept it
const toInteger = (value: unknown) => {
	if (typeof value === "number")
		return Number.isInteger(value) ? value : undefined;
	if (typeof value === "string" && /^\s*-?\d+\s*$/.test(value))
		return Number(value);
	return undefined;
};

// A whole number that fits in the game's `int`
const toInt32 = (value: unknown) => {
	const number = toInteger(value);
	return number !== undefined && number >= INT32_MIN && number <= INT32_MAX
		? number
		: undefined;
};

const isTrue = (value: unknown) => value === true || value === "true";

// XML scalar fields may arrive as parsed primitives. Structured values are not
// scalar text: coercing an array could turn ["spring"] into a valid season, or
// invoke a save object's custom coercion instead of validating its representation.
const scalarText = (value: unknown): string | undefined => {
	switch (typeof value) {
		case "string":
		case "number":
		case "boolean":
		case "bigint":
			return String(value);
		case "function":
		case "object":
		case "symbol":
		case "undefined":
		default:
			return undefined;
	}
};

// Diagnostics retain primitive spellings without trusting object coercion hooks.
// Describe malformed shapes explicitly so reporting a bad field cannot itself fail.
const describeValidationValue = (value: unknown): string => {
	const text = scalarText(value);
	if (text !== undefined) return text;
	if (value === null) return "null";
	if (value === undefined) return "undefined";
	if (value instanceof Error) return `${value.name}: ${value.message}`;
	if (typeof value === "object")
		return Array.isArray(value) ? "an array" : "an object";
	return `a ${typeof value}`;
};

// The season the game reads, if it can: a name in any case, or the season's
// number (Game1.currentSeason, through Utility.TryParseEnum)
const toSeason = (value: unknown) => {
	const text = (scalarText(value) ?? "").trim().toLowerCase();
	const index = toInteger(text);
	return index === undefined
		? SEASONS.find((season) => season === text)
		: SEASONS[index];
};

// Walk every object in the save, calling `visit` on each one that looks like an item
const forEachItem = (node: unknown, visit: (item: Json) => void) => {
	const stack: unknown[] = [node];
	while (stack.length !== 0) {
		const current = stack.pop();
		if (Array.isArray(current)) {
			for (const value of current) stack.push(value);
		} else if (isObject(current)) {
			if ("itemId" in current && "stack" in current) visit(current);
			for (const value of Object.values(current))
				if (typeof value === "object" && value !== null) stack.push(value);
		}
	}
};

// Preserve the string-based API for technical consumers. The editor and
// worker use the structured version below, without running these checks twice.
export const validateSave = (parsed: unknown): SaveValidation => {
	const report = inspectSave(parsed);
	return {
		valid: report.valid,
		errors: report.errors.map(describeDiagnostic),
		warnings: report.warnings.map(describeDiagnostic),
	};
};

export const inspectSave = (parsed: unknown): SaveReport => {
	const errors: SaveDiagnostic[] = [];
	const warnings: SaveDiagnostic[] = [];
	const result = () => ({ valid: errors.length === 0, errors, warnings });

	const game = isObject(parsed) ? parsed["SaveGame"] : undefined;
	if (!isObject(game)) {
		errors.push({ code: "missing-save" });
		return result();
	}

	const version = scalarText(game["gameVersion"]) ?? "";
	if (!SUPPORTED_VERSIONS.some((v) => version.startsWith(v)))
		errors.push({ code: "unsupported-version", version });

	// Check the decoded UInt64 as bigint so validation never loses precision.
	const rawId = game["uniqueIDForThisGame"];
	const id = typeof rawId === "bigint" ? rawId : toInteger(rawId);
	if (id === undefined || id < 0) errors.push({ code: "invalid-id" });

	// Date. The game can't load a season it can't read, or a day or year that
	// isn't an int. Other days and years, and snow outside winter, load, but
	// the game never makes them itself
	const season = toSeason(game["currentSeason"]);
	if (season === undefined)
		errors.push({
			code: "invalid-season",
			value:
				game["currentSeason"] == null
					? null
					: describeValidationValue(game["currentSeason"]),
		});
	// A missing day or year loads as 0
	const day = toInt32(game["dayOfMonth"] ?? 0);
	if (day === undefined)
		errors.push({
			code: "invalid-day",
			value: describeValidationValue(game["dayOfMonth"]),
		});
	else if (day < 1 || day > DAYS_PER_SEASON)
		warnings.push({ code: "day-range", day, max: DAYS_PER_SEASON });
	const year = toInt32(game["year"] ?? 0);
	if (year === undefined)
		errors.push({
			code: "invalid-year",
			value: describeValidationValue(game["year"]),
		});
	else if (year < 1) warnings.push({ code: "year-range", year });
	if (isTrue(game["isSnowing"]) && season !== undefined && season !== "winter")
		warnings.push({ code: "unexpected-snow", season });

	// Players
	const player = game["player"];
	if (!isObject(player)) {
		errors.push({ code: "missing-player" });
	} else {
		if (!((scalarText(player["name"]) ?? "").trim() !== ""))
			warnings.push({ code: "unnamed-player" });
		if (!((scalarText(player["farmName"]) ?? "").trim() !== ""))
			warnings.push({ code: "unnamed-farm" });

		// Legacy wedding migration indexes the host's friendship dictionary only
		// when both the countdown and spouse are set. Modern marriages skip it.
		const countdown = toInt32(game["countdownToWedding"]);
		const spouse = player["spouse"];
		if (
			countdown !== undefined &&
			countdown !== 0 &&
			typeof spouse === "string" &&
			spouse !== "" &&
			!savedList(player["friendshipData"]).some(
				(entry) => isObject(entry) && entry["key"] === spouse,
			)
		)
			errors.push({ code: "missing-spouse" });

		// SaveGame reads every farmhand's ID. An unnamed cabin occupant is a
		// real farmer, but a nil entry has no ID to read.
		const roster = savedList(game["farmhands"]);
		if (roster.includes(null)) errors.push({ code: "nil-farmer" });
		const farmhands = roster.filter(isObject);
		for (const [i, farmer] of [player, ...farmhands].entries()) {
			const savedName = (scalarText(farmer["name"]) ?? "").trim();
			if ("money" in farmer) {
				const money = toInt32(farmer["money"]);
				if (money === undefined)
					errors.push({
						code: "money-range",
						farmer: { name: savedName, index: i },
						value: describeValidationValue(farmer["money"]),
					});
				else if (money < 0)
					warnings.push({
						code: "negative-money",
						farmer: { name: savedName, index: i },
						amount: money,
					});
			}

			// A stat that doesn't fit in a `uint` can't be read back
			const stats = isObject(farmer["stats"])
				? savedList(farmer["stats"]["Values"]).filter(isObject)
				: [];
			for (const stat of stats) {
				const value = stat["value"];
				if (value === undefined) continue;
				const name = stat["key"];
				const number = toInteger(value);
				if (number === undefined || number < 0 || number > UINT32_MAX)
					errors.push({
						code: "stat-range",
						farmer: { name: savedName, index: i },
						stat: name == null ? null : describeValidationValue(name),
						value: describeValidationValue(value),
					});
			}
		}
	}

	// The loader reads every location's name, even after it finds the farm.
	const savedLocations = savedList(game["locations"]);
	if (savedLocations.includes(null)) errors.push({ code: "nil-location" });
	const locations = savedLocations.filter(isObject);
	if (locations.length === 0) {
		errors.push({ code: "no-locations" });
	} else {
		const names = new Set(locations.map((l) => l["name"]));
		for (const required of ["Farm", "FarmHouse"])
			if (!names.has(required))
				errors.push({ code: "missing-location", location: required });
	}

	// SetBundleData reads the numeric suffix and third value field before
	// loading locations. The Community Center also indexes IDs across rooms.
	const cc = locations.find((l) => l["name"] === "CommunityCenter");
	// Imported pending rewards can predate the editor's activation guards.
	// Warn about blueprints since only the running game knows every unlock.
	const rewards = savedList(cc?.["bundleRewards"]).filter(isObject);
	const pendingRewards = new Set(
		rewards
			.filter((entry) => isTrue(entry["value"]))
			.map((entry) => toInteger(entry["key"])),
	);
	const bundleIds = new Set<number>();
	const areas = savedList(cc?.["areasComplete"]);
	for (const bundle of savedList(game["bundleData"]).filter(isObject)) {
		const key = scalarText(bundle["key"]) ?? "";
		const [room, index] = key.split("/");
		const bundleId = bundleInteger(index);
		const value = bundle["value"];
		if (
			!bundleRooms.has(bundleRoom(room ?? "")) ||
			bundleId === undefined ||
			typeof value !== "string" ||
			value.split("/").length < 3
		)
			errors.push({ code: "invalid-bundle", key });
		else if (bundleIds.has(bundleId))
			errors.push({ code: "duplicate-bundle", id: bundleId });
		else {
			bundleIds.add(bundleId);
			if (!pendingRewards.has(bundleId)) continue;
			const text = value.split("/")[1];
			const reward = parseReward(text);
			if (isBlueprint(reward)) warnings.push({ code: "pending-recipe", key });
			// The vanilla Missing Bundle has no item. Its pending flag is safe
			// until the seventh area makes the missed-rewards chest read it.
			else if (
				room === "Abandoned Joja Mart" &&
				bundleId === MISSING_BUNDLE &&
				text === ""
			) {
				if (isTrue(areas[ABANDONED_JOJA_MART_AREA]))
					errors.push({ code: "empty-reward" });
			} else if (!reward) warnings.push({ code: "invalid-reward", key });
		}
	}

	// Community Center
	if (cc) {
		// The game normally saves six rooms. Also accept saves with a seventh entry.
		if (areas.length !== 6 && areas.length !== 7)
			errors.push({ code: "room-count", count: areas.length });

		// The chest indexes even collected rewards. Saved definitions merge
		// with game defaults, so missing matches are only potential crashes.
		if (bundleIds.size > 0) {
			for (const reward of rewards) {
				const idValue = toInt32(reward["key"]);
				if (idValue !== undefined && !bundleIds.has(idValue))
					warnings.push({ code: "missing-bundle", id: idValue });
			}
		}
	}

	// Items, wherever they are (inventories, chests, machines...)
	let unreadableQuality = 0;
	let unusualQuality = 0;
	let badStack = 0;
	forEachItem(game, (item) => {
		if (item["quality"] !== undefined) {
			const quality = toInt32(item["quality"]);
			const isHatRarecrow =
				isTrue(item["bigCraftable"]) &&
				String(item["itemId"]) === HAT_RARECROW_ID;
			if (quality === undefined) unreadableQuality++;
			else if (!STAR_QUALITIES.has(quality) && !isHatRarecrow) unusualQuality++;
		}
		if ((toInteger(item["stack"]) ?? 0) < 1) badStack++;
	});
	if (unreadableQuality > 0)
		errors.push({ code: "invalid-quality", count: unreadableQuality });
	if (unusualQuality > 0)
		warnings.push({ code: "unusual-quality", count: unusualQuality });
	if (badStack > 0) warnings.push({ code: "empty-stack", count: badStack });

	return result();
};

/** A short summary of a list of problems: the first one, and how many more */
export const describeProblems = ([first = "", ...rest]: string[]) =>
	rest.length !== 0 ? `${first} (and ${rest.length} more)` : first;
