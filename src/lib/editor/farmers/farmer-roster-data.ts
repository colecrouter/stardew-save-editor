import type { Farmer, Location, SaveDocument } from "../session/domain.ts";
import { nonemptyText } from "../session/plain-data.ts";
import { isKnownLocation } from "../session/saved-types.ts";

const idOf = (farmer: Farmer) => farmer.UniqueMultiplayerID?.toString();
type Cabin = Extract<
	Location,
	{
		readonly $type: "StardewValley.Locations.Cabin";
	}
>;

// Use stable issue keys in the view while retaining diagnostic text for command consumers.
export const rosterReasons = {
	list: "The saved farmer list is unsupported.",
	identity:
		"Farmer identities must be present and unique before reassigning slots.",
	home: "Each farmer needs a supported saved home location.",
	cellars: "The saved cellar assignments are unsupported.",
	ambiguousCellars:
		"The saved cellar assignments are ambiguous or unsupported.",
	hostCellar: "The saved host cellar assignment is ambiguous.",
	duplicateHome: "Farmer slot homes are ambiguous.",
	locations: "The saved home locations are unsupported.",
	duplicateCabin: "A farmhand home matches more than one cabin.",
} as const;
export type RosterIssue = keyof typeof rosterReasons;

/** Engine-only checked roster. Empty-name cabin placeholders stay at their raw slots. */
export function inspectFarmerRoster(document: SaveDocument) {
	const game = document.SaveGame;
	const entries = game.farmhands;
	const candidates = [game.player, ...entries];
	const active = candidates.filter(
		(farmer): farmer is Farmer & { name: string } =>
			farmer != null && farmer.name !== undefined && farmer.name.trim() !== "",
	);
	// Nil farmhand slots and unnamed placeholders retain their serialized positions.
	const ids = candidates.map((farmer) =>
		farmer == null ? undefined : idOf(farmer),
	);
	let issue: RosterIssue | undefined;
	if (
		active[0] !== game.player ||
		candidates.some((farmer) => farmer == null || farmer.name === undefined)
	)
		issue = "list";
	else if (
		active.some(
			(farmer) =>
				nonemptyText(idOf(farmer)) === undefined ||
				ids.filter((id) => id === idOf(farmer)).length !== 1,
		)
	)
		issue = "identity";
	else if (
		active.some(
			(farmer) => !(farmer.homeLocation != null && farmer.homeLocation !== ""),
		)
	)
		issue = "home";
	const homeBySlot = active.map((farmer) => farmer.homeLocation ?? "");
	// The codec guarantees dictionary entry shapes and Int64 owner values. Positive
	// cellar identities and one-to-one ownership remain roster constraints.
	const rawCellars = game.cellarAssignments;
	const cellars = rawCellars ?? [];
	if (cellars.some((entry) => entry.key < 1)) issue ??= "cellars";
	const keys = new Set<number>(),
		owners = new Set<string>();
	for (const entry of cellars) {
		if (keys.has(entry.key) || owners.has(String(entry.value))) {
			issue ??= "ambiguousCellars";
			continue;
		}
		keys.add(entry.key);
		owners.add(String(entry.value));
	}
	// Cellar numbers are persistent location identities, not contiguous roster
	// positions. Keep each existing cellar paired with its owner's physical home.
	const hostId = idOf(game.player);
	if (
		cellars.some(
			(entry) =>
				(entry.key === 1 && String(entry.value) !== hostId) ||
				(String(entry.value) === hostId && entry.key !== 1),
		)
	)
		issue ??= "hostCellar";

	// Slot homes must remain a one-to-one assignment. Otherwise refreshing cabin
	// references would overwrite the same home twice and silently pick a winner.
	if (new Set(homeBySlot).size !== homeBySlot.length) issue ??= "duplicateHome";

	const cabins: Cabin[] = [];
	function visit(raw: Location | null | undefined) {
		if (raw == null) return;
		// Opaque locations or buildings may hide another matching cabin. They cannot
		// authorize reassignment because typed traversal cannot establish uniqueness.
		if (!isKnownLocation(raw)) {
			issue ??= "locations";
			return;
		}
		for (const building of raw.buildings ?? []) {
			if (building == null) continue;
			if (building.$type === "$unknown") {
				issue ??= "locations";
				continue;
			}
			const indoors = building.indoors;
			if (indoors?.$type === "StardewValley.Locations.Cabin")
				cabins.push(indoors);
			visit(indoors);
		}
	}
	for (const location of game.locations ?? []) visit(location);
	for (const home of homeBySlot.slice(1, active.length)) {
		if (
			cabins.filter((cabin) => cabin.uniqueName === home || cabin.name === home)
				.length > 1
		)
			issue ??= "duplicateCabin";
	}
	return {
		active,
		entries,
		homeBySlot,
		cellars,
		rawCellars,
		cabins,
		supported: issue === undefined,
		issue,
		reason: issue !== undefined ? rosterReasons[issue] : undefined,
		idOf,
	};
}

export interface FarmerRosterPlayerView {
	readonly farmerId: string;
	readonly position: number;
	readonly host: boolean;
	readonly name: string;
	readonly home: string;
	readonly farmName: string | undefined;
	readonly played?: string | undefined;
	readonly moneyEarned?: number | undefined;
}
export interface FarmerRosterView {
	readonly supported: boolean;
	readonly issue: RosterIssue | undefined;
	readonly reason?: string | undefined;
	readonly placeholders: number;
	readonly players: readonly FarmerRosterPlayerView[];
}
/** Reassignment UI sees slot/home semantics and display values, never raw farmer records. */
export function readFarmerRoster(document: SaveDocument): FarmerRosterView {
	const roster = inspectFarmerRoster(document);
	return {
		supported: roster.supported,
		reason: roster.reason,
		issue: roster.issue,
		placeholders: roster.entries.length + 1 - roster.active.length,
		players: roster.active.map((farmer, index) => {
			// Played time is a decoded UInt64. Divide before formatting so even long
			// play histories keep exact whole minutes without Number precision loss.
			const milliseconds = farmer.millisecondsPlayed;
			const minutes =
				milliseconds !== undefined && milliseconds >= 0n
					? milliseconds / 60000n
					: undefined;
			return {
				farmerId: roster.idOf(farmer) ?? "",
				position: index + 1,
				host: index === 0,
				name: farmer.name,
				home: roster.homeBySlot[index] ?? "",
				farmName: farmer.farmName,
				played:
					minutes === undefined
						? undefined
						: `${minutes / 60n}h ${minutes % 60n}m`,
				moneyEarned:
					farmer.totalMoneyEarned !== undefined &&
					Number.isFinite(farmer.totalMoneyEarned)
						? farmer.totalMoneyEarned
						: undefined,
			};
		}),
	};
}
