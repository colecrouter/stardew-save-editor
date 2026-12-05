import { sprinklerEnricher } from "../chest-storage.ts";
import { hasIndependentCopyState } from "./copy-state.ts";
import type { FarmMoveMember } from "./group-move.ts";
import { fenceChoices } from "./object-placement.ts";
import {
	isMovableChest,
	isSharedFarmChest,
	moveObjectGeometry,
	type readFarmOccupancy,
	type SavedObject,
	sharedChestEndpointProblem,
} from "./placement.ts";
import type { TransferPolicy } from "./transfer-policies.ts";

type Farm = Parameters<typeof readFarmOccupancy>[0];
export type PlacedObject = NonNullable<Farm["objects"]>[number];
export type ObjectTransferPolicy = TransferPolicy<
	PlacedObject,
	ReadonlyMap<string, number>
>;

export function isFarmTapper(value: SavedObject) {
	return (
		value.$type === "StardewValley.Object" &&
		value.bigCraftable === true &&
		(value.itemId === "105" || value.itemId === "264")
	);
}

function isFarmSprinkler(value: SavedObject) {
	return (
		(value.$type === "StardewValley.Object" ||
			value.$type === "StardewValley.Objects.ColoredObject") &&
		value.bigCraftable !== true &&
		(value.itemId === "599" || value.itemId === "621" || value.itemId === "645")
	);
}

function isFarmJukebox(value: SavedObject) {
	return (
		value.$type === "StardewValley.Objects.MiniJukebox" &&
		value.itemId === "209"
	);
}

// These subclasses keep their input, output, or display state on the record.
function isStandaloneObjectSubclass(value: SavedObject) {
	// Confirm both class and ID. Some classes can carry modded definitions
	// with location requirements that this editor does not know about.
	return (
		(value.$type === "StardewValley.Objects.WoodChipper" &&
			value.itemId === "211") ||
		(value.$type === "StardewValley.Objects.Sign" &&
			(value.itemId === "37" ||
				value.itemId === "38" ||
				value.itemId === "39")) ||
		(value.$type === "StardewValley.Objects.Phone" && value.itemId === "214") ||
		(value.$type === "StardewValley.Objects.Workbench" &&
			value.itemId === "208") ||
		(value.$type === "StardewValley.Objects.IndoorPot" &&
			value.itemId === "62" &&
			value.hoeDirt?.crop == null &&
			value.bush == null &&
			value.heldObject == null)
	);
}

/** Accept placed records whose existing state travels with their tile anchor. */
function isMovableFarmObject(value: SavedObject) {
	if (value.$type === "$unknown" || (value.modData?.length ?? 0) > 0)
		return false;

	// Ordinary objects and machines carry their contents and processing state
	// in the record. Tappers instead rely on the tree at the source tile.
	if (
		value.$type === "StardewValley.Object" ||
		value.$type === "StardewValley.Objects.ColoredObject"
	)
		return !(
			value.bigCraftable === true &&
			(value.itemId === "105" || value.itemId === "264")
		);
	if (value.$type === "StardewValley.Torch") return true;
	if (isStandaloneObjectSubclass(value)) return hasIndependentCopyState(value);
	if (value.$type === "StardewValley.Fence") {
		// A fence can carry a vanilla torch at its own tile. Other attachments
		// may have separate placement rules.
		return (
			(value.itemId === "325" ||
				fenceChoices.some(({ id }) => id === value.itemId)) &&
			(value.heldObject == null ||
				(value.heldObject.$type === "StardewValley.Torch" &&
					(value.heldObject.modData?.length ?? 0) === 0))
		);
	}
	return false;
}

// Vanilla stand-alone production machines whose processing state is saved with
// the object. Same-farm copies of weather and proximity machines keep their
// current batch, and the game evaluates future batches at the new location.
const copyableMachines = new Set([
	"9",
	"10",
	"231",
	"MushroomLog",
	"90",
	"114",
	"17",
	"13",
	"265",
	"12",
	"15",
	"16",
	"20",
	"24",
	"19",
	"158",
	"21",
	"25",
	"182",
	"154",
	"117",
	"246",
	"128",
	"BaitMaker",
	"Dehydrator",
	"HeavyFurnace",
	"Anvil",
	"FishSmoker",
	"DeluxeWormBin",
]);

// These vanilla decorations have no location-owned production or counters.
const copyableDecor = new Set([
	"8",
	"31",
	"34",
	"36",
	"47",
	"48",
	"83",
	"84",
	"94",
	"110",
	"113",
	"126",
	"136",
	"137",
	"138",
	"139",
	"140",
	"167",
	"184",
	"188",
	"192",
	"196",
	"200",
	"204",
	"TextSign",
]);

function isCopyableFarmObject(value: SavedObject) {
	// The vanilla Enricher chest belongs to this sprinkler. Copy its contents
	// with the attachment while continuing to reject shared or custom state.
	if (
		!isMovableFarmObject(value) ||
		!hasIndependentCopyState(value, sprinklerEnricher(value))
	)
		return false;
	if (
		value.$type === "StardewValley.Torch" ||
		value.$type === "StardewValley.Fence" ||
		isStandaloneObjectSubclass(value) ||
		isFarmSprinkler(value)
	)
		return true;
	if (
		value.$type !== "StardewValley.Object" &&
		value.$type !== "StardewValley.Objects.ColoredObject"
	)
		return false;
	if (value.bigCraftable !== true) return value.itemId === "746";
	return (
		value.itemId !== undefined &&
		(copyableDecor.has(value.itemId) || copyableMachines.has(value.itemId))
	);
}

type ObjectSupport = Pick<
	FarmMoveMember,
	"copyable" | "sharedStorage" | "sprinkler" | "companion"
> & {
	moveable: boolean;
};

/** All placed objects share a dictionary slot and a geometry writer. */
function placedObjectPolicy(
	selectors: readonly string[],
	support: (value: SavedObject, treeIndex: number | undefined) => ObjectSupport,
	apply: ObjectTransferPolicy["apply"] = writePlacedObject,
): ObjectTransferPolicy {
	return {
		selectors,
		describe({ key, value }, index, tappedTrees) {
			if (key.X === undefined || key.Y === undefined) return undefined;
			const { moveable, ...capabilities } = support(
				value,
				tappedTrees?.get(`${key.X},${key.Y}`),
			);
			return {
				...capabilities,
				kind: "object",
				index,
				name:
					value.$type === "$unknown"
						? "Unknown object"
						: (value.name ?? "Object"),
				x: key.X,
				y: key.Y,
				width: 1,
				height: 1,
				moveReason: moveable
					? undefined
					: "This object needs its current location or has unsupported saved data.",
			};
		},
		apply,
	};
}

/** Copies append to keep source paths stable for storage identities. */
const writePlacedObject: ObjectTransferPolicy["apply"] = (
	entry,
	target,
	operation,
	farm,
) => {
	if (operation === "farm-group-copy") {
		const copy = structuredClone(entry);
		moveObjectGeometry(copy, target);
		farm.objects?.push(copy);
	} else moveObjectGeometry(entry, target);
};

export const ordinaryObjectTransfer = placedObjectPolicy(
	[],
	(value, treeIndex) => {
		// A vanilla tapper can only travel with the tree at its source tile.
		const companion =
			isFarmTapper(value) && treeIndex !== undefined
				? { kind: "tree" as const, index: treeIndex }
				: undefined;
		const attached = companion !== undefined && hasIndependentCopyState(value);
		return {
			moveable: attached || isMovableFarmObject(value),
			copyable: attached || isCopyableFarmObject(value),
			...(companion ? { companion } : {}),
			...(isFarmSprinkler(value) ? { sprinkler: true } : {}),
		};
	},
);

export const chestTransfer = placedObjectPolicy(
	["StardewValley.Objects.Chest"],
	(value) => {
		// A local copy owns its cloned slots. A shared copy adds an endpoint
		// without cloning the team inventory, which lives outside this record.
		const local = isMovableChest(value);
		const shared = isSharedFarmChest(value);
		return {
			moveable: local || shared,
			copyable: shared
				? sharedChestEndpointProblem(value) === undefined
				: local && hasIndependentCopyState(value),
			...(shared ? { sharedStorage: true } : {}),
		};
	},
);

export const jukeboxTransfer = placedObjectPolicy(
	["StardewValley.Objects.MiniJukebox"],
	(value) => {
		const supported = isFarmJukebox(value) && hasIndependentCopyState(value);
		return { moveable: supported, copyable: supported };
	},
	(entry, target, operation, farm) => {
		// Register each new endpoint before appending so older saves without a
		// count can recover it from the objects already at this location.
		if (operation === "farm-group-copy")
			farm.miniJukeboxCount =
				(farm.miniJukeboxCount ??
					(farm.objects ?? []).filter(({ value }) => isFarmJukebox(value))
						.length) + 1;
		writePlacedObject(entry, target, operation, farm);
	},
);
