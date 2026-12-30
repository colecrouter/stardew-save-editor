import {
	formatDate,
	type GameDate,
	MAX_YEAR,
	SEASONS,
	totalDays,
} from "../calendar/calendar.ts";
import {
	type Farmer,
	farmers,
	type Location,
	type SaveDocument,
} from "../session/domain.ts";
import { isAbsentSavedValue } from "../session/plain-data.ts";
import { isKnownLocation, type KnownLocation } from "../session/saved-types.ts";

/** Saved eligibility facts, adapted from PR #241's baby-question presentation.
 * Game references: NPC.canGetPregnant, Utility.playersCanGetPregnantHere and
 * Child.dayUpdate. Runtime sleeping/location, invisibility and random overnight
 * event selection are deliberately not inferred from a save-file projection. */
export interface PregnancyRequirement {
	readonly id:
		| "nursery"
		| "crib"
		| "room"
		| "marriage"
		| "roommates"
		| "hearts"
		| "duration"
		| "expecting";
	readonly met: boolean | undefined;
	readonly marriedDays?: number | undefined;
}
export interface PregnancyView {
	readonly farmerId: string;
	readonly targetKey?: string | undefined;
	readonly spouse?: string | undefined;
	readonly kind: "none" | "villager" | "player";
	readonly supported: boolean;
	readonly due?: GameDate | undefined;
	readonly problem?: "marriage" | "farmer" | "date" | undefined;
	readonly reason?: string | undefined;
	readonly expecting: boolean;
	readonly daysUntilBirth?: number | undefined;
	readonly dueDate?: string | undefined;
	readonly eligible: boolean;
	readonly requirements: readonly PregnancyRequirement[];
}
// Decoded numeric fields may be absent; gameplay facts still require whole values.
const whole = (raw: number | undefined): raw is number =>
	raw !== undefined && Number.isSafeInteger(raw);
// All saved player identities are decoded Int64s; only absence needs handling.
const identity = (raw: bigint | undefined) => raw?.toString();

/** Reject malformed dates rather than silently normalizing a saved pregnancy. */
export function pregnancyDate(
	year: number | undefined,
	season: string | undefined,
	day: number | undefined,
): GameDate | undefined {
	const checkedSeason = SEASONS.find((candidate) => candidate === season);
	return whole(year) &&
		year >= 1 &&
		year <= MAX_YEAR &&
		checkedSeason !== undefined &&
		whole(day) &&
		day >= 1 &&
		day <= 28
		? { year, season: checkedSeason, day }
		: undefined;
}
export function todayForPregnancy(
	document: SaveDocument,
): GameDate | undefined {
	const game = document.SaveGame;
	return pregnancyDate(game.year, game.currentSeason, game.dayOfMonth);
}

interface HomeFacts {
	readonly level?: number | undefined;
	readonly crib?: number | undefined;
	readonly children?: number | undefined;
	readonly toddlers?: number | undefined;
}
function homeFacts(document: SaveDocument, owner: Farmer): HomeFacts {
	const locations: KnownLocation[] = [];
	let complete = true;
	// Decoded locations and interiors share the generated union. Opaque subclasses
	// have no trusted home fields and cannot establish eligibility.
	function visit(raw: Location | null | undefined) {
		if (raw == null) return;
		if (!isKnownLocation(raw)) {
			complete = false;
			return;
		}
		locations.push(raw);
		for (const building of raw.buildings ?? []) {
			if (building == null) continue;
			if (building.$type === "$unknown") {
				complete = false;
				continue;
			}
			visit(building.indoors);
		}
	}
	// Cabins live inside placed buildings, while the host house is a top-level
	// location. Search both without choosing a winner when identities collide.
	for (const location of document.SaveGame.locations ?? []) visit(location);
	const homeName = owner.homeLocation;
	const homes = locations.filter(
		(location) =>
			location.name === homeName || location.uniqueName === homeName,
	);
	const home =
		homeName != null && homeName !== "" && homes.length === 1
			? homes[0]
			: undefined;
	const level = whole(owner.houseUpgradeLevel)
		? owner.houseUpgradeLevel
		: undefined;
	// An opaque branch may hide another home with the same identity. Do not
	// choose a known home until the search can establish uniqueness.
	if (!complete || !home) return { level };
	// Only generated house variants define crib semantics. Other locations cannot
	// supply nursery facts, even if an extension happens to use the same field name.
	if (
		home.$type !== "StardewValley.Locations.FarmHouse" &&
		home.$type !== "StardewValley.Locations.Cabin"
	)
		return { level };
	const residents = home.characters ?? [];
	// Null residents and opaque subclasses leave the child count uncertain; they
	// must not make a potentially occupied nursery appear available.
	if (residents.some((npc) => npc === null || npc.$type === "$unknown"))
		return { level };
	const children = residents.filter(
		(npc) => npc !== null && npc.$type === "StardewValley.Characters.Child",
	);
	const ages = children.map((child) =>
		whole(child.daysOld) ? child.daysOld : undefined,
	);
	return {
		level,
		crib: whole(home.cribStyle) ? home.cribStyle : undefined,
		children: children.length,
		toddlers: ages.some((age) => age === undefined)
			? undefined
			: ages.filter((age) => age !== undefined && age >= 55).length,
	};
}
function homeRequirements(homes: HomeFacts[]): PregnancyRequirement[] {
	// Requirements narrow the same candidate homes successively. A crib in one
	// house and spare room in another cannot together make a player couple eligible.
	const nursery = homes.filter(
		(home) => home.level !== undefined && home.level >= 2,
	);
	const cribs = nursery.filter(
		(home) => home.crib !== undefined && home.crib > 0,
	);
	const room = cribs.filter(
		(home) =>
			home.children !== undefined &&
			home.children < 2 &&
			home.toddlers === home.children,
	);
	const known = homes.every(
		(home) =>
			home.level !== undefined &&
			home.crib !== undefined &&
			home.children !== undefined &&
			home.toddlers !== undefined,
	);
	return [
		{
			id: "nursery",
			met: nursery.length > 0 ? true : known ? false : undefined,
		},
		{
			id: "crib",
			met: cribs.length > 0 ? true : known ? false : undefined,
		},
		{
			id: "room",
			met: room.length > 0 ? true : known ? false : undefined,
		},
	];
}

/** Engine-only target resolution. The mutable saved record stays behind the
 * projection boundary; queued writes must resolve and compare this key again. */
export function inspectPregnancy(document: SaveDocument, farmerId: string) {
	const all = farmers(document);
	const matches = all.filter(
		(owner) => identity(owner.UniqueMultiplayerID) === farmerId,
	);
	const owner = matches.length === 1 ? matches[0] : undefined;
	const today = todayForPregnancy(document);
	const empty: PregnancyView = {
		farmerId,
		kind: "none",
		supported: false,
		expecting: false,
		eligible: false,
		requirements: [],
		problem: owner ? "marriage" : "farmer",
		reason: owner
			? "No unambiguous saved marriage is available."
			: "Choose a farmer with a unique saved identifier.",
	};
	if (!owner) return { view: empty };
	const dictionary = owner.friendshipData;
	const friendships = dictionary ?? [];
	// Friendship dictionaries are decoded; marriage state and duplicate identities
	// remain domain checks rather than object-shape checks.
	const spouses = friendships.flatMap((entry) =>
		entry.value.Status === "Married"
			? [{ name: entry.key, saved: entry.value }]
			: [],
	);
	const game = document.SaveGame;
	const pairs = game.farmerFriendships ?? [];
	const playerSpouses = pairs.flatMap((entry) => {
		if (entry.value.Status !== "Married") return [];
		const pair = entry.key;
		const first = identity(pair.Farmer1),
			second = identity(pair.Farmer2);
		const partner =
			first === farmerId ? second : second === farmerId ? first : undefined;
		return partner != null && partner !== "" && partner !== farmerId
			? [{ partner, saved: entry.value }]
			: [];
	});
	if (spouses.length + playerSpouses.length !== 1) return { view: empty };
	const npc = spouses[0],
		pair = playerSpouses[0];
	// A dictionary with the same villager key twice is ambiguous even when only
	// one duplicate claims marriage. Never use its status to pick a writable winner.
	if (npc && friendships.filter((entry) => entry.key === npc.name).length !== 1)
		return { view: empty };
	// Player-pair dictionary keys are unordered identities. Duplicates with a
	// different status are still ambiguous and cannot authorize a pregnancy write.
	if (
		pair &&
		pairs.filter((entry) => {
			const key = entry.key;
			const first = identity(key.Farmer1),
				second = identity(key.Farmer2);
			return (
				(first === farmerId && second === pair.partner) ||
				(second === farmerId && first === pair.partner)
			);
		}).length !== 1
	)
		return { view: empty };
	const partners = pair
		? all.filter(
				(candidate) => identity(candidate.UniqueMultiplayerID) === pair.partner,
			)
		: [];
	const partner = partners.length === 1 ? partners[0] : undefined;
	const saved = npc?.saved ?? pair?.saved;
	if (!saved || (pair && !partner)) return { view: empty };
	const kind: PregnancyView["kind"] = npc ? "villager" : "player";
	const spouse =
		npc?.name ?? (typeof partner?.name === "string" ? partner.name : undefined);
	const targetKey = JSON.stringify([kind, npc?.name ?? pair?.partner]);
	const rawDate = saved.NextBirthingDate;
	const absent = isAbsentSavedValue(rawDate);
	// A null date means no pregnancy; a present date must have usable coordinates.
	const due = !absent
		? pregnancyDate(rawDate.Year, rawDate.Season, rawDate.DayOfMonth)
		: undefined;
	const supported = today !== undefined && (absent || due !== undefined);
	const requirements: PregnancyRequirement[] = [
		{
			id: "marriage",
			met: true,
		},
		...homeRequirements([
			homeFacts(document, owner),
			...(partner ? [homeFacts(document, partner)] : []),
		]),
	];
	if (npc) {
		const wedding =
			saved.WeddingDate != null
				? pregnancyDate(
						saved.WeddingDate.Year,
						saved.WeddingDate.Season,
						saved.WeddingDate.DayOfMonth,
					)
				: undefined;
		const marriedDays =
			today && wedding ? totalDays(today) - totalDays(wedding) : undefined;
		requirements.splice(
			1,
			0,
			{
				id: "roommates",
				met:
					saved.RoommateMarriage === undefined
						? undefined
						: !saved.RoommateMarriage &&
							owner.divorceTonight !== true &&
							npc.name !== "Krobus",
			},
			{
				id: "hearts",
				met: whole(saved.Points) ? saved.Points >= 2500 : undefined,
			},
			{
				id: "duration",
				met: marriedDays === undefined ? undefined : marriedDays >= 7,
				marriedDays,
			},
		);
	}
	requirements.push({
		id: "expecting",
		met: absent,
	});
	const view: PregnancyView = {
		farmerId,
		targetKey,
		spouse,
		kind,
		supported,
		expecting: !absent,
		daysUntilBirth:
			due && today ? totalDays(due) - totalDays(today) : undefined,
		due,
		problem: supported ? undefined : "date",
		// Keep the diagnostic date stable for existing consumers.
		dueDate: due ? formatDate(due) : undefined,
		eligible: requirements.every((requirement) => requirement.met === true),
		requirements,
		reason: supported
			? undefined
			: "The saved date or pregnancy due date is unsupported.",
	};
	return { view, saved, today };
}

/** Publish only intuitive eligibility and due-date facts, never saved references. */
export const readPregnancy = (
	document: SaveDocument,
	farmerId: string,
): PregnancyView => inspectPregnancy(document, farmerId).view;
