import { isBlueprint, parseReward } from "../community/bundle-reward.ts";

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
const SEASONS = ["spring", "summer", "fall", "winter"];
const DAYS_PER_SEASON = 28;
// Normal, silver, gold and iridium (there is no quality 3). The game still
// loads other values, it just shows them oddly
const STAR_QUALITIES = new Set([0, 1, 2, 4]);
// This Rarecrow, (BC)126, keeps the hat it's wearing in `quality` (hat ID + 1)
const HAT_RARECROW_ID = "126";
// Bundle 36 belongs to the Abandoned Joja Mart, area index 6 in the game's lookup.
const MISSING_BUNDLE = 36;
const ABANDONED_JOJA_MART_AREA = 6;
const MISSING_BUNDLE_KEY = "Abandoned Joja Mart/36";

// CommunityCenter.getAreaNumberFromName accepts these historical aliases
// alongside the current room names. Other prefixes index a missing area (-1).
const bundleRooms = new Set<string>([
	"Crafts Room",
	"Pantry",
	"Fish Tank",
	"Boiler Room",
	"Bulletin Board",
	"Vault",
	"Abandoned Joja Mart",
	"CraftsRoom",
	"FishTank",
	"BoilerRoom",
	"BulletinBoard",
	"Bulletin",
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

const itemsHave = (count: number) =>
	`${count} item${count === 1 ? " has" : "s have"}`;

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

export const validateSave = (parsed: unknown): SaveValidation => {
	const errors: string[] = [];
	const warnings: string[] = [];
	const result = () => ({ valid: errors.length === 0, errors, warnings });

	const game = isObject(parsed) ? parsed["SaveGame"] : undefined;
	if (!isObject(game)) {
		errors.push("Not a Stardew Valley save (no <SaveGame> data)");
		return result();
	}

	const version = scalarText(game["gameVersion"]) ?? "";
	if (!SUPPORTED_VERSIONS.some((v) => version.startsWith(v)))
		errors.push(
			`Unsupported game version "${version.length > 0 ? version : "missing"}"`,
		);

	// Check the decoded UInt64 as bigint so validation never loses precision.
	const rawId = game["uniqueIDForThisGame"];
	const id = typeof rawId === "bigint" ? rawId : toInteger(rawId);
	if (id === undefined || id < 0)
		errors.push("Missing or invalid unique ID (uniqueIDForThisGame)");

	// Date. The game can't load a season it can't read, or a day or year that
	// isn't an int. Other days and years, and snow outside winter, load, but
	// the game never makes them itself
	const season = toSeason(game["currentSeason"]);
	if (season === undefined)
		errors.push(
			`The season (${describeValidationValue(game["currentSeason"] ?? "missing")}) isn't spring, summer, fall or winter`,
		);
	// A missing day or year loads as 0
	const day = toInt32(game["dayOfMonth"] ?? 0);
	if (day === undefined)
		errors.push(
			`The day of the month (${describeValidationValue(game["dayOfMonth"])}) isn't a number the game can read`,
		);
	else if (day < 1 || day > DAYS_PER_SEASON)
		warnings.push(
			`The day of the month (${day}) isn't 1 to ${DAYS_PER_SEASON}`,
		);
	const year = toInt32(game["year"] ?? 0);
	if (year === undefined)
		errors.push(
			`The year (${describeValidationValue(game["year"])}) isn't a number the game can read`,
		);
	else if (year < 1) warnings.push(`The year (${year}) is less than 1`);
	if (isTrue(game["isSnowing"]) && season !== undefined && season !== "winter")
		warnings.push(`It's snowing in ${season}, and only snows in winter`);

	// Players
	const player = game["player"];
	if (!isObject(player)) {
		errors.push("Missing the main player");
	} else {
		if (!((scalarText(player["name"]) ?? "").trim() !== ""))
			warnings.push("The main player has no name");
		if (!((scalarText(player["farmName"]) ?? "").trim() !== ""))
			warnings.push("The farm has no name");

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
			errors.push(
				"The wedding countdown points to a missing spouse friendship",
			);

		// SaveGame reads every farmhand's ID. An unnamed cabin occupant is a
		// real farmer, but a nil entry has no ID to read.
		const roster = savedList(game["farmhands"]);
		if (roster.includes(null))
			errors.push("The farmhand list contains a nil farmer");
		const farmhands = roster.filter(isObject);
		for (const [i, farmer] of [player, ...farmhands].entries()) {
			const savedName = (scalarText(farmer["name"]) ?? "").trim();
			const label =
				savedName.length > 0
					? savedName
					: i === 0
						? "The main player"
						: `Farmhand ${i}`;
			if ("money" in farmer) {
				const money = toInt32(farmer["money"]);
				if (money === undefined)
					errors.push(
						`${label}'s money (${describeValidationValue(farmer["money"])}) is out of range`,
					);
				else if (money < 0)
					warnings.push(`${label}'s money (${money}) is negative`);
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
					errors.push(
						`${label}'s ${describeValidationValue(name ?? "unnamed")} stat (${describeValidationValue(value)}) is out of range`,
					);
			}
		}
	}

	// The loader reads every location's name, even after it finds the farm.
	const savedLocations = savedList(game["locations"]);
	if (savedLocations.includes(null))
		errors.push("The location list contains a nil location");
	const locations = savedLocations.filter(isObject);
	if (locations.length === 0) {
		errors.push("The save has no locations");
	} else {
		const names = new Set(locations.map((l) => l["name"]));
		for (const required of ["Farm", "FarmHouse"])
			if (!names.has(required)) errors.push(`Missing the ${required} location`);
	}

	// SetBundleData reads the numeric suffix and third value field before
	// loading locations. The Community Center also indexes IDs across rooms.
	const cc = locations.find((l) => l["name"] === "CommunityCenter");
	// Imported pending rewards can predate the editor's activation guards.
	// Warn about blueprints since only the running game knows every unlock.
	const pendingRewards = new Set(
		savedList(cc?.["bundleRewards"])
			.filter(isObject)
			.filter((entry) => isTrue(entry["value"]))
			.map((entry) => toInteger(entry["key"])),
	);
	const bundleIds = new Set<number>();
	for (const bundle of savedList(game["bundleData"]).filter(isObject)) {
		const key = scalarText(bundle["key"]) ?? "";
		const [room, index] = key.split("/");
		const suffix = index?.trim() ?? "";
		const bundleId = /^[+-]?\d+$/.test(suffix)
			? toInt32(Number(suffix))
			: undefined;
		const value = bundle["value"];
		if (
			!bundleRooms.has(room ?? "") ||
			bundleId === undefined ||
			typeof value !== "string" ||
			value.split("/").length < 3
		)
			errors.push(`The game cannot read bundle definition "${key}"`);
		else if (bundleIds.has(bundleId))
			errors.push(`Multiple bundle definitions use ID ${bundleId}`);
		else {
			bundleIds.add(bundleId);
			if (!pendingRewards.has(bundleId)) continue;
			const text = value.split("/")[1];
			const reward = parseReward(text);
			if (isBlueprint(reward))
				warnings.push(
					`Bundle "${key}" has a pending recipe reward that can crash the game if already learned. Mark it collected in the Community Center.`,
				);
			else if (!reward && (key !== MISSING_BUNDLE_KEY || text !== ""))
				warnings.push(
					`Bundle "${key}" has an unreadable pending reward that may crash the game.`,
				);
		}
	}

	// Community Center
	if (cc) {
		// The game normally saves six rooms. Also accept saves with a seventh entry.
		const areas = savedList(cc["areasComplete"]);
		if (areas.length !== 6 && areas.length !== 7)
			errors.push(
				`The Community Center has ${areas.length} rooms recorded; the game expects 6 or 7`,
			);

		// Normal donations set the pending flag even for the Missing Bundle. The
		// missed-rewards chest only tries to claim it if area 6 exists and is complete.
		if (isTrue(areas[ABANDONED_JOJA_MART_AREA])) {
			const pending = pendingRewards.has(MISSING_BUNDLE);
			// The chest parses the second slash-delimited field as an item. The
			// vanilla Missing Bundle leaves it empty, while a mod can supply an item.
			const hasEmptyReward = savedList(game["bundleData"])
				.filter(isObject)
				.some(
					(bundle) =>
						bundle["key"] === MISSING_BUNDLE_KEY &&
						typeof bundle["value"] === "string" &&
						bundle["value"].split("/")[1] === "",
				);
			if (pending && hasEmptyReward)
				errors.push(
					"The Community Center's missed-rewards chest tries to claim an empty Missing Bundle reward",
				);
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
		errors.push(
			`${itemsHave(unreadableQuality)} a quality the game can't read`,
		);
	if (unusualQuality > 0)
		warnings.push(
			`${itemsHave(unusualQuality)} an unusual quality (not normal, silver, gold or iridium)`,
		);
	if (badStack > 0)
		warnings.push(`${itemsHave(badStack)} a stack of less than 1`);

	return result();
};

/** A short summary of a list of problems: the first one, and how many more */
export const describeProblems = ([first = "", ...rest]: string[]) =>
	rest.length !== 0 ? `${first} (and ${rest.length} more)` : first;
