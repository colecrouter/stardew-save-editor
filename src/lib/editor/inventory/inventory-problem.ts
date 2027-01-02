import { Data } from "effect";

import { MutationError } from "../session/mutation-error.ts";
import type { EquipmentSlot } from "./equipment.ts";
import type { ReviewOwner } from "./inventory-review.ts";

// Keep the diagnostic on the original Effect failure. Only the facts needed
// for user feedback cross the presentation boundary in this union.
export type InventoryProblem =
	| { kind: "transferSpace"; owner: ReviewOwner; needed: number; free: number }
	| { kind: "containerSpace"; occupied: number; capacity: number }
	| { kind: "quantity"; minimum: number; maximum: number }
	| { kind: "incompatible"; slot: EquipmentSlot }
	| {
			kind:
				| "resizeUnsupported"
				| "resizeOccupied"
				| "quality"
				| "settings"
				| "property"
				| "trinket"
				| "noRoll"
				| "pending"
				| "stale"
				| "backpackStale"
				| "unsupportedEdit"
				| "unsupportedProperty"
				| "unsupportedColor"
				| "trinketContext"
				| "locked"
				| "occupied"
				| "emptySource"
				| "missingSlot"
				| "changedSlot"
				| "transferSelection"
				| "transferDuplicate"
				| "transferOwner"
				| "transferMissing"
				| "containerType"
				| "binType"
				| "binWallet"
				| "organize"
				| "slotUnavailable"
				| "alreadyEmpty"
				| "unknownItem"
				| "catalog";
	  };

// Movement shares the editor's MutationError channel with other commands.
export class InventoryMutationError extends MutationError {
	constructor(
		message: string,
		readonly problem: InventoryProblem,
		cause?: unknown,
	) {
		super(message, cause);
	}
}

export class BackpackItemInvalid extends Data.TaggedError(
	"BackpackItemInvalid",
)<{
	readonly message: string;
	readonly problem?: InventoryProblem | undefined;
	readonly cause?: unknown;
}> {}

export class ItemPropertyInvalid extends Data.TaggedError(
	"ItemPropertyInvalid",
)<{
	readonly message: string;
	readonly problem?: InventoryProblem | undefined;
	readonly cause?: unknown;
}> {}

export class TrinketPropertyInvalid extends Data.TaggedError(
	"TrinketPropertyInvalid",
)<{ readonly message: string; readonly problem: InventoryProblem }> {}
// Unsupported owners remain visible even when their slots cannot be edited.
export type ChestRestriction =
	| "junimo"
	| "specialChest"
	| "globalChest"
	| "enricher";
export type InventoryRestriction =
	| ChestRestriction
	| "unsupportedBackpack"
	| "ambiguousFarmer"
	| "ambiguousChest";
