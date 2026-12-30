import { Data, Effect, Result } from "effect";

import { writeOptionalField } from "../../shared/optional-field.ts";
import { InventoryEdits } from "../inventory/inventory-operations.ts";
import { isHostFarmer, type SaveDocument } from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { inspectFarmerRoster, rosterReasons } from "./farmer-roster-data.ts";

// Keep existing diagnostic messages for callers outside the localized roster.
export const swapReasons = {
	...rosterReasons,
	selection: "Choose two current farmers.",
	missing: "A selected farmer is no longer available.",
	host: "The roster needs a host.",
	assignment: "A saved home assignment is unavailable.",
	invalidHost: "The selected farmer cannot become the host.",
} as const;
export class FarmerRosterInvalid extends Data.TaggedError(
	"FarmerRosterInvalid",
)<{ readonly message: string; readonly issue?: keyof typeof swapReasons }> {}
const invalid = (issue: keyof typeof swapReasons) =>
	Result.fail(new FarmerRosterInvalid({ issue, message: swapReasons[issue] }));

/** Swap named farmer records while homes, cabins and cellars remain assigned to slots.
 * Callers supply a private draft; a later rejection must discard the whole snapshot. */
export function applyFarmerSwap(
	document: SaveDocument,
	sourceId: string,
	targetId: string,
): Result.Result<void, FarmerRosterInvalid> {
	const roster = inspectFarmerRoster(document);
	if (roster.issue !== undefined) return invalid(roster.issue);
	if (typeof sourceId !== "string" || typeof targetId !== "string")
		return invalid("selection");
	const source = roster.active.findIndex(
			(farmer) => roster.idOf(farmer) === sourceId,
		),
		target = roster.active.findIndex(
			(farmer) => roster.idOf(farmer) === targetId,
		);
	if (source < 0 || target < 0) return invalid("missing");
	if (source === target) return Result.succeed(undefined);
	const ordered = [...roster.active],
		a = ordered[source],
		b = ordered[target];
	if (!a || !b) return invalid("missing");
	ordered[source] = b;
	ordered[target] = a;
	// Preserve unnamed cabin placeholders at their original serialized indices.
	// Only active farmhand slots receive the new named-farmer ordering.
	let next = 1;
	const hands = roster.entries.map((farmer) =>
		(farmer?.name?.trim() ?? "") !== "" ? (ordered[next++] ?? farmer) : farmer,
	);
	const host = ordered[0];
	if (!host) return invalid("host");
	for (const [index, farmer] of ordered.entries()) {
		const home = roster.homeBySlot[index];
		if (!(home != null && home !== "")) return invalid("assignment");
		Object.assign(farmer, { homeLocation: home });
		if (index === 0) continue;
		const cabin = roster.cabins.find(
			(raw) => raw["uniqueName"] === home || raw["name"] === home,
		);
		// An absent farmer ID clears the optional serialized reference rather than
		// leaving an own undefined property on the cabin record.
		if (cabin)
			writeOptionalField(
				cabin,
				"farmhandReference",
				farmer.UniqueMultiplayerID,
			);
	}
	// Promotion must retain the same playable host envelope enforced on import.
	// Named cabin records may still lack money or inventory data.
	if (!isHostFarmer(host)) return invalid("invalidHost");
	document.SaveGame.player = host;
	document.SaveGame.farmhands = hands;
	// Transfer existing cellar/home pairs with the physical slots. Sparse cellar
	// IDs remain intact; indexing them as roster positions would duplicate owners.
	if (roster.rawCellars) {
		const assignments = [...roster.cellars];
		const nextOwners = new Map(
			roster.active.map((farmer, index) => [
				roster.idOf(farmer),
				ordered[index]?.UniqueMultiplayerID,
			]),
		);
		for (const entry of assignments) {
			const nextOwner = nextOwners.get(String(entry.value));
			if (nextOwner !== undefined) entry.value = nextOwner;
		}
		if (!assignments.some((entry) => entry.key === 1))
			assignments.push({
				key: 1,
				value: host.UniqueMultiplayerID,
			});
		assignments.sort((left, right) => left.key - right.key);
		document.SaveGame.cellarAssignments = assignments;
	}

	return Result.succeed(undefined);
}
/** Inventory authority replays this exact checked transition in transaction order. */
export function replayFarmerSwap(
	document: SaveDocument,
	sourceId: string,
	targetId: string,
): void {
	Result.getOrThrow(applyFarmerSwap(document, sourceId, targetId));
}
/** The inventory-owned capability authorizes only this bounded reassignment, not arbitrary raw writes. */
export const swapFarmers = Effect.fn("Farmers.swap")(function* (
	sourceId: string,
	targetId: string,
) {
	const inventory = yield* InventoryEdits;
	yield* recordAnnotatedOperation(
		inventory.swapFarmers(sourceId, targetId),
	).pipe(
		withReviewMetadata({
			description: { kind: "farmer-edit" },
			label: "Reassign farmer slots",
			tags: [
				"farmers",
				"farmers:reassign",
				`farmer:${sourceId}`,
				`farmer:${targetId}`,
			],
		}),
	);
});
