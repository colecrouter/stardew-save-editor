import { describe, expect, it, vi } from "vitest";

import {
	describeProblems,
	validateSave,
} from "$lib/editor/files/save-validation.ts";
import type { Farmer, SaveDocument } from "$lib/editor/session/domain.ts";

import { communityCenterFixture } from "../helpers/fixtures/community-center.ts";
import { malformedFixture } from "../helpers/fixtures/document.ts";
import { parser } from "../integration/helpers/codec.ts";
import publicSaveXml from "../TestSave?raw";

// Read the same arrays and dictionary entries the editor receives from the codec.
const locationNamed = (parsed: SaveDocument, name: string) => {
	const location = parsed.SaveGame.locations?.find((l) => l?.name === name);
	// These cases edit vanilla locations. Opaque mod locations are read-only.
	if (!location || location.$type === "$unknown")
		throw new Error(`No known ${name} location`);
	return location;
};

// Location discriminators expose the fields each game location actually saves.
const communityCenter = (parsed: SaveDocument) => {
	const location = locationNamed(parsed, "CommunityCenter");
	if (location.$type !== "StardewValley.Locations.CommunityCenter")
		throw new Error("Expected Community Center data");
	return location;
};

const firstItemWithQuality = (parsed: SaveDocument) => {
	const item = parsed.SaveGame.player.items.find(
		(i) =>
			i != null &&
			i.$type !== "$unknown" &&
			"quality" in i &&
			typeof i.quality === "number",
	);
	// Validation cases edit a known item so opaque records stay read-only.
	if (!item || item.$type === "$unknown")
		throw new Error("No known item with a quality");
	return item;
};

const daysPlayedStat = (player: Farmer) => {
	const stat = player.stats?.Values?.find((s) => s.key === "daysPlayed");
	if (!stat) throw new Error("No daysPlayed stat");
	return stat;
};

const UNUSUAL_QUALITY =
	"1 item has an unusual quality (not normal, silver, gold or iridium)";

describe("malformed scalar validation", () => {
	// Keep the smallest otherwise valid save so these cases exercise malformed
	// field handling without tying them to a costly public-save import.
	const save = () => ({
		SaveGame: {
			gameVersion: "1.6.15",
			uniqueIDForThisGame: 1,
			currentSeason: "spring",
			dayOfMonth: 1,
			year: 1,
			player: { name: "Test", farmName: "Farm", money: 100 },
			locations: [{ name: "Farm" }, { name: "FarmHouse" }],
		},
	});

	it.each(["currentSeason", "gameVersion"])(
		"rejects a structured %s instead of treating an array as scalar text",
		(field) => {
			const parsed = save();
			Object.assign(parsed.SaveGame, {
				[field]: [field === "currentSeason" ? "spring" : "1.6.15"],
			});
			expect(validateSave(parsed).valid).toBe(false);
		},
	);

	it("reports malformed fields without invoking their coercion hooks", () => {
		const parsed = save();
		const coerce = vi.fn<() => never>(() => {
			throw new Error("must not coerce saved objects");
		});
		const malformed = { toString: coerce };
		Object.assign(parsed.SaveGame, {
			currentSeason: malformed,
			year: malformed,
		});
		Object.assign(parsed.SaveGame.player, { money: malformed });
		const result = validateSave(parsed);
		expect(result.valid).toBe(false);
		expect(result.errors).toEqual([
			"The season (an object) isn't spring, summer, fall or winter",
			"The year (an object) isn't a number the game can read",
			"Test's money (an object) is out of range",
		]);
		expect(coerce).not.toHaveBeenCalled();
	});

	it("warns for structured names while retaining primitive XML name spellings", () => {
		const parsed = save();
		Object.assign(parsed.SaveGame.player, { name: {}, farmName: [] });
		expect(validateSave(parsed).warnings).toEqual([
			"The main player has no name",
			"The farm has no name",
		]);
		Object.assign(parsed.SaveGame.player, { name: 123, farmName: 456 });
		expect(validateSave(parsed)).toEqual({
			valid: true,
			errors: [],
			warnings: [],
		});
	});
});

describe("validateSave", () => {
	// Seed the fields mutated by the rule cases independently of public-save acceptance.
	const loadParsed = () => {
		const document = communityCenterFixture();
		const game = document.SaveGame;
		game.player.name = "Test";
		game.player.items = [
			{ $type: "StardewValley.Object", itemId: "24", stack: 1, quality: 0 },
		];
		const farm = locationNamed(document, "Farm");
		if (farm.$type !== "StardewValley.Farm")
			throw new Error("Expected Farm data");
		farm.objects = [
			{
				key: { X: 1, Y: 1 },
				value: {
					$type: "StardewValley.Object",
					itemId: "388",
					stack: 1,
					quality: 0,
				},
			},
		];
		game.bundleData?.push({
			key: "Abandoned Joja Mart/36",
			value: "Missing/O 74 1/388 1 0/0",
		});
		communityCenter(document).bundleRewards?.push({ key: 36, value: false });
		return document;
	};

	it("passes the test save", () => {
		expect(validateSave(parser.parse(publicSaveXml))).toEqual({
			valid: true,
			errors: [],
			warnings: [],
		});
	});

	it.each([0n, 9_007_199_254_740_993n])(
		"accepts the exact UInt64 game ID %s",
		(id) => {
			const parsed = loadParsed();
			Object.assign(parsed.SaveGame, { uniqueIDForThisGame: id });
			expect(validateSave(parsed).valid).toBe(true);
		},
	);
	it("rejects a negative bigint game ID", () => {
		const parsed = loadParsed();
		Object.assign(parsed.SaveGame, { uniqueIDForThisGame: -1n });
		expect(validateSave(parsed).errors).toContain(
			"Missing or invalid unique ID (uniqueIDForThisGame)",
		);
	});

	it("rejects something that isn't a save", () => {
		const result = validateSave({ notASave: true });
		expect(result.valid).toBe(false);
		expect(result.errors[0]).toContain("Not a Stardew Valley save");
	});

	it.each([
		[
			"an unsupported game version",
			(p: SaveDocument) => {
				p.SaveGame.gameVersion = "1.5.6";
			},
			'Unsupported game version "1.5.6"',
		],
		[
			"a missing unique ID",
			(p: SaveDocument) => {
				Reflect.deleteProperty(p.SaveGame, "uniqueIDForThisGame");
			},
			"unique ID",
		],
		[
			"money the game can't read",
			(p: SaveDocument) => {
				p.SaveGame.player.money = 2 ** 31;
			},
			"Test's money (2147483648) is out of range",
		],
		[
			"a missing Farm",
			(p: SaveDocument) => {
				locationNamed(p, "Farm").name = "Elsewhere";
			},
			"Missing the Farm location",
		],
		[
			"a wrong number of Community Center rooms",
			(p: SaveDocument) => {
				communityCenter(p).areasComplete?.push(false, false);
			},
			"8 rooms recorded",
		],
		[
			"an item quality the game can't read",
			(p: SaveDocument) => {
				firstItemWithQuality(p).quality = malformedFixture<number>("high");
			},
			"1 item has a quality the game can't read",
		],
		[
			"a season the game can't read",
			(p: SaveDocument) => {
				p.SaveGame.currentSeason =
					malformedFixture<
						NonNullable<SaveDocument["SaveGame"]["currentSeason"]>
					>("autumn");
			},
			"The season (autumn) isn't spring, summer, fall or winter",
		],
		[
			"a missing season",
			(p: SaveDocument) => {
				Reflect.deleteProperty(p.SaveGame, "currentSeason");
			},
			"The season (missing) isn't spring, summer, fall or winter",
		],
		[
			"a day of the month the game can't read",
			(p: SaveDocument) => {
				p.SaveGame.dayOfMonth = malformedFixture<number>("first");
			},
			"The day of the month (first) isn't a number the game can read",
		],
		[
			"a year too big for the game's int",
			(p: SaveDocument) => {
				p.SaveGame.year = 2 ** 31;
			},
			"The year (2147483648) isn't a number the game can read",
		],
		[
			"a farmhand's stat the game can't read",
			(p: SaveDocument) => {
				// An unclaimed cabin's farmhand, whose stats are still read
				const farmhand = { ...structuredClone(p.SaveGame.player), name: "" };
				daysPlayedStat(farmhand).value = -1;
				p.SaveGame.farmhands = [farmhand];
			},
			"Farmhand 1's daysPlayed stat (-1) is out of range",
		],
	])("rejects %s", (_, breakIt, message) => {
		const parsed = loadParsed();
		breakIt(parsed);
		const result = validateSave(parsed);
		expect(result.valid).toBe(false);
		expect(result.errors.join("\n")).toContain(message);
	});

	it.each([
		[
			"a farm with no name",
			(p: SaveDocument) => {
				p.SaveGame.player.farmName = "";
			},
			"The farm has no name",
		],
		[
			"a main player with no name",
			(p: SaveDocument) => {
				p.SaveGame.player.name = "";
			},
			"The main player has no name",
		],
		[
			"negative money",
			(p: SaveDocument) => {
				p.SaveGame.player.money = -5;
			},
			"Test's money (-5) is negative",
		],
		[
			"an unusual item quality",
			(p: SaveDocument) => {
				firstItemWithQuality(p).quality = 3;
			},
			UNUSUAL_QUALITY,
		],
		[
			"an unusual quality on an ordinary item with ID 126 (Strange Doll)",
			(p: SaveDocument) => {
				Object.assign(firstItemWithQuality(p), { itemId: 126, quality: 5 });
			},
			UNUSUAL_QUALITY,
		],
		[
			"day 29, a date the game never makes",
			(p: SaveDocument) => {
				p.SaveGame.dayOfMonth = 29;
			},
			"The day of the month (29) isn't 1 to 28",
		],
		[
			"day 0, a date the game never makes",
			(p: SaveDocument) => {
				p.SaveGame.dayOfMonth = 0;
			},
			"The day of the month (0) isn't 1 to 28",
		],
		[
			"a missing day of the month, which loads as day 0",
			(p: SaveDocument) => {
				Reflect.deleteProperty(p.SaveGame, "dayOfMonth");
			},
			"The day of the month (0) isn't 1 to 28",
		],
		[
			"year 0, a date the game never makes",
			(p: SaveDocument) => {
				p.SaveGame.year = 0;
			},
			"The year (0) is less than 1",
		],
		[
			"snow outside winter",
			(p: SaveDocument) => {
				p.SaveGame.isSnowing = true;
			},
			"It's snowing in spring, and only snows in winter",
		],
	])("only warns about %s", (_, breakIt, message) => {
		const parsed = loadParsed();
		breakIt(parsed);
		const result = validateSave(parsed);
		expect(result.valid).toBe(true);
		expect(result.warnings).toContain(message);
	});

	it("accepts a Rarecrow wearing a hat, which keeps the hat in its quality", () => {
		const parsed = loadParsed();
		const farm = locationNamed(parsed, "Farm");
		if (farm.$type !== "StardewValley.Farm")
			throw new Error("Expected Farm data");
		const placed = farm.objects?.[0]?.value;
		if (!placed) throw new Error("Nothing placed on the Farm");
		// (BC)126 wearing hat 4
		Object.assign(placed, {
			name: "Rarecrow",
			itemId: 126,
			bigCraftable: true,
			quality: 5,
		});
		expect(validateSave(parsed)).toEqual({
			valid: true,
			errors: [],
			warnings: [],
		});
	});

	it.each([-102, 1.5, 2 ** 32, ""])(
		"rejects a stat of %j, which the game can't read back",
		(value) => {
			const parsed = loadParsed();
			daysPlayedStat(parsed.SaveGame.player).value =
				malformedFixture<number>(value);
			const result = validateSave(parsed);
			expect(result.valid).toBe(false);
			expect(result.errors).toEqual([
				`Test's daysPlayed stat (${value}) is out of range`,
			]);
		},
	);

	it("accepts the biggest stat the game can hold", () => {
		const parsed = loadParsed();
		daysPlayedStat(parsed.SaveGame.player).value = 2 ** 32 - 1;
		expect(validateSave(parsed)).toEqual({
			valid: true,
			errors: [],
			warnings: [],
		});
	});

	it.each(["Summer", " FALL ", 2, "3"])(
		"reads the season %j by name in any case, or by number",
		(season) => {
			const parsed = loadParsed();
			Object.assign(parsed.SaveGame, { currentSeason: season });
			expect(validateSave(parsed)).toEqual({
				valid: true,
				errors: [],
				warnings: [],
			});
		},
	);

	it("accepts snow in winter", () => {
		const parsed = loadParsed();
		Object.assign(parsed.SaveGame, {
			currentSeason: "winter",
			isSnowing: true,
		});
		expect(validateSave(parsed)).toEqual({
			valid: true,
			errors: [],
			warnings: [],
		});
	});

	it.each([
		{ seventhArea: undefined, rewardItem: "", valid: true },
		{ seventhArea: false, rewardItem: "", valid: true },
		{ seventhArea: true, rewardItem: "", valid: false },
		{ seventhArea: true, rewardItem: "O 74 1", valid: true },
	])(
		"validates a pending Missing Bundle reward with area 6 set to $seventhArea and item '$rewardItem'",
		({ seventhArea, rewardItem, valid }) => {
			const parsed = loadParsed();
			const center = communityCenter(parsed);
			// Use the pending flag the game saves when the Missing Bundle is complete.
			// Only the completed seventh area makes the chest try to parse the item.
			center.areasComplete = [true, true, true, true, true, true];
			if (seventhArea !== undefined) center.areasComplete.push(seventhArea);
			const reward = center.bundleRewards?.find((entry) => entry.key === 36);
			const definition = parsed.SaveGame.bundleData?.find(
				(entry) => entry.key === "Abandoned Joja Mart/36",
			);
			if (!reward || definition?.value == null)
				throw new Error("Expected Missing Bundle data");
			reward.value = true;
			// Keep the fixture's bundle fields and vary only the item the chest reads.
			const fields = definition.value.split("/");
			fields[1] = rewardItem;
			definition.value = fields.join("/");

			const result = validateSave(parsed);
			expect(result.valid).toBe(valid);
			expect(result.errors).toEqual(
				valid
					? []
					: [
							"The Community Center's missed-rewards chest tries to claim an empty Missing Bundle reward",
						],
			);
		},
	);

	it("accepts a restored Abandoned Joja Mart (7 rooms)", () => {
		const parsed = loadParsed();
		communityCenter(parsed).areasComplete?.push(true);
		expect(validateSave(parsed).valid).toBe(true);
	});

	it.each(["farmhands", "locations"] as const)(
		"rejects nil entries in %s",
		(field) => {
			const parsed = loadParsed();
			parsed.SaveGame[field]?.push(null);
			expect(validateSave(parsed).errors[0]).toContain("nil");
		},
	);

	it("checks the spouse friendship only during legacy wedding migration", () => {
		const parsed = loadParsed();
		parsed.SaveGame.player.spouse = "Leah";
		parsed.SaveGame.player.friendshipData = [];
		expect(validateSave(parsed).valid).toBe(true);
		parsed.SaveGame.countdownToWedding = 2;
		expect(validateSave(parsed).errors[0]).toContain("spouse friendship");
		parsed.SaveGame.player.friendshipData.push({ key: "Leah", value: {} });
		expect(validateSave(parsed).valid).toBe(true);
	});

	it.each([
		["Unknown/99", "Crops/O 74 1/24 1 0"],
		["Pantry/99", null],
		["Pantry/99", "Missing fields"],
		["Pantry/invalid", "Crops/O 74 1/24 1 0"],
		["Pantry/2147483648", "Crops/O 74 1/24 1 0"],
		// The Crafts Room already owns 13 under another dictionary key.
		["Pantry/13", "Crops/O 74 1/24 1 0"],
	] as const)(
		"rejects unreadable or conflicting bundle %s (%s)",
		(key, value) => {
			const parsed = loadParsed();
			parsed.SaveGame.bundleData?.push({ key, value });
			expect(validateSave(parsed).errors[0]).toContain("bundle definition");
		},
	);

	it.each(["BBL 84 1", "O 495  30"])(
		"flags an imported pending reward %s",
		(reward) => {
			const parsed = loadParsed();
			const entry = parsed.SaveGame.bundleData?.find(
				(row) => row.key === "Crafts Room/13",
			);
			const flag = communityCenter(parsed).bundleRewards?.find(
				(row) => row.key === 13,
			);
			if (!entry || !flag) throw new Error("Missing Spring Foraging data");
			entry.value = `Spring Foraging/${reward}/16 1 0/0`;
			flag.value = true;
			expect(validateSave(parsed).warnings).toContainEqual(
				expect.stringContaining(entry.key),
			);
			flag.value = false;
			expect(validateSave(parsed).warnings).toEqual([]);
		},
	);

	it("checks even collected reward IDs when the save supplies its own definitions", () => {
		const parsed = loadParsed();
		communityCenter(parsed).bundleRewards?.push({ key: 999, value: false });
		const result = validateSave(parsed);
		expect(result.valid).toBe(true);
		expect(result.warnings).toContainEqual(
			expect.stringContaining("Reward 999"),
		);
		// Without saved definitions only the game knows the effective bundle IDs.
		parsed.SaveGame.bundleData = [];
		expect(validateSave(parsed).warnings).toEqual([]);
	});

	it("accepts unclaimed cabins, whose farmhands have no name", () => {
		const parsed = loadParsed();
		const unclaimed = { ...structuredClone(parsed.SaveGame.player), name: "" };
		parsed.SaveGame.farmhands = [unclaimed];
		expect(validateSave(parsed)).toEqual({
			valid: true,
			errors: [],
			warnings: [],
		});
	});

	it("summarises problems as the first one and a count of the rest", () => {
		expect(describeProblems(["a"])).toBe("a");
		expect(describeProblems(["a", "b", "c"])).toBe("a (and 2 more)");
	});
});
