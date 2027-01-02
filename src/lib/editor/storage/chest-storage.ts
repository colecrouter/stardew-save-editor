import type { T_StardewValley_Objects_Chest as Chest } from "../../../../generated/save-format/save.ts";
import type { ChestRestriction } from "../inventory/inventory-problem.ts";
import type { InventorySlot } from "../inventory/inventory-values.ts";
import type { SavedObject } from "../locations/placement.ts";
import type { Location, SaveDocument } from "../session/domain.ts";
import { nonemptyText } from "../session/plain-data.ts";
import { isKnownLocation } from "../session/saved-types.ts";
import type { StorageAddress } from "./storage-address.ts";

/** A reachable local storage inventory; raw references belong only to the supplied document. */
export interface PlacedChest {
	id: string;
	/** Source semantics govern conversion eligibility, even when raw chest flags match. */
	source: "chest" | "fridge" | "machine" | "building";
	name: string;
	label: string;
	// Presentation uses the structured address. The plain label and location
	// remain available for command diagnostics and inventory snapshots.
	address: StorageAddress;
	location: string;
	capacity: number;
	container: Chest;
	supported: boolean;
	reason?: ChestRestriction;
	slots: InventorySlot[];
	serializedLength: number;
}

/** A vanilla sprinkler owns an Enricher and its one-slot local chest. */
export function sprinklerEnricher(value: SavedObject) {
	if (
		(value.$type !== "StardewValley.Object" &&
			value.$type !== "StardewValley.Objects.ColoredObject") ||
		value.bigCraftable === true ||
		!["599", "621", "645"].includes(value.itemId ?? "")
	)
		return undefined;
	const attachment = value.heldObject;
	const chest =
		attachment?.$type === "StardewValley.Object" &&
		attachment.itemId === "913" &&
		attachment.bigCraftable !== true
			? attachment.heldObject
			: undefined;
	return chest?.$type === "StardewValley.Objects.Chest" &&
		chest.specialChestType === "Enricher" &&
		nonemptyText(chest.globalInventoryId) === undefined
		? chest
		: undefined;
}

export const objectStorageSuffixes = [
	"",
	".heldObject",
	".heldObject.heldObject",
] as const;

/** Keep discovery and tile inspection on the same saved owner path. */
export function objectStorage(value: SavedObject) {
	if (value.$type === "StardewValley.Objects.Chest")
		return {
			container: value,
			suffix: objectStorageSuffixes[0],
			source: "chest" as const,
		};
	return heldObjectStorage(value);
}

function heldObjectStorage(value: SavedObject) {
	if (
		value.$type !== "$unknown" &&
		value.heldObject?.$type === "StardewValley.Objects.Chest"
	)
		return {
			container: value.heldObject,
			suffix: objectStorageSuffixes[1],
			source: "machine" as const,
		};
	const container = sprinklerEnricher(value);
	if (container)
		return {
			container,
			suffix: objectStorageSuffixes[2],
			source: "machine" as const,
			name: "Enricher",
		};
	return undefined;
}

function describe(
	container: Chest,
	id: string,
	parts: StorageAddress["parts"],
	tile: string,
	source: PlacedChest["source"],
	labelName?: string,
): PlacedChest {
	const name =
		container.specialChestType === "Enricher"
			? "Enricher"
			: (nonemptyText(container.name) ?? "Chest");
	const special = container.specialChestType;
	const capacity =
		special === "BigChest" ||
		container.itemId === "BigChest" ||
		container.itemId === "BigStoneChest" ||
		name === "Big Chest" ||
		name === "Big Stone Chest"
			? 70
			: special === "MiniShippingBin"
				? 9
				: special === "Enricher"
					? 1
					: 36;
	let reason: ChestRestriction | undefined;
	// Shared inventories are stored elsewhere in the save; their local item list
	// is not a valid transfer target. Unknown special modes are equally conservative.
	if (special === "JunimoChest") reason = "junimo";
	else if (
		special !== undefined &&
		special !== "" &&
		special !== "None" &&
		special !== "BigChest" &&
		special !== "MiniShippingBin" &&
		!(
			special === "Enricher" &&
			source === "machine" &&
			labelName === "Enricher"
		)
	)
		reason = "specialChest";
	// A nonempty ID addresses shared storage rather than this local inventory.
	if (container.globalInventoryId != null && container.globalInventoryId !== "")
		reason = "globalChest";

	// The codec already supplies nullable Item slots at every cardinality.
	const entries = container.items ?? [];
	if (
		special === "Enricher" &&
		entries.filter((item) => item != null).length > 1
	)
		reason = "enricher";
	const supported = reason === undefined;
	const slotCount =
		special === "Enricher" ? capacity : Math.max(capacity, entries.length);
	const location = parts
		.map((part) =>
			"custom" in part
				? part.custom
				: "id" in part
					? part.id
					: "Unknown location",
		)
		.join(" / ");
	const address = { parts, name: labelName ?? name, tile };
	return {
		id,
		name,
		label: `${location} - ${address.name}${tile}`,
		address,
		source,
		location,
		capacity: slotCount,
		container,
		supported,
		...(reason !== undefined ? { reason } : {}),
		serializedLength: entries.length,
		// Virtual nils give every empty display target an identity without writing
		// capacity-sized arrays into a chest just because it was inspected.
		slots: supported
			? Array.from(
					{ length: slotCount },
					(_, index) =>
						(special === "Enricher"
							? entries.find((item) => item != null)
							: entries[index]) ?? null,
				)
			: [],
	};
}

/** Build the Storage owner key from its path in the save. */
export function chestOwnerId(path: string): string {
	return `chest:${path}`;
}

/** Locate a placed object in the same save path namespace as Storage. */
export function placedObjectPath(locationPath: string, index: number): string {
	return `${locationPath}.objects.${index}`;
}

/** Discover decoded local storage roots without proxy allocation.
 * Existing object chest IDs are unchanged. Additional roots use distinct suffixes;
 * arbitrary nested bags and shared/global inventories are not guessed as local storage. */
export function discoverPlacedChests(
	document: SaveDocument,
	ownerId?: string,
): PlacedChest[] {
	const game = document.SaveGame;
	const locations = game.locations;
	const result: PlacedChest[] = [];
	const add = (
		container: Chest | null | undefined,
		path: string,
		parts: StorageAddress["parts"],
		source: PlacedChest["source"],
		tile = "",
		labelName?: string,
	) => {
		if (container == null) return;
		const id = chestOwnerId(path);
		// Targeted resolution still visits identity roots but reads item lists only
		// for the selected owner, keeping item property edits bounded.
		if (ownerId === undefined || ownerId === id)
			result.push(describe(container, id, parts, tile, source, labelName));
	};
	const visit = (
		knownLocation: Location | null | undefined,
		path: string,
		parent: StorageAddress["parts"] = [],
	) => {
		if (!isKnownLocation(knownLocation)) return;
		const custom = nonemptyText(knownLocation.uniqueName);
		const id = nonemptyText(knownLocation.name);
		const parts: StorageAddress["parts"] = [
			...parent,
			custom !== undefined
				? { custom }
				: id !== undefined
					? { id }
					: { missing: "location" },
		];
		// Only generated house contracts define a fridge. Similarly named extension
		// data on other locations is retained without granting storage authority.
		if (
			knownLocation.$type === "StardewValley.Locations.FarmHouse" ||
			knownLocation.$type === "StardewValley.Locations.Cabin" ||
			knownLocation.$type === "StardewValley.Locations.IslandFarmHouse"
		)
			add(
				knownLocation.fridge,
				`${path}.fridge`,
				parts,
				"fridge",
				"",
				"Fridge",
			);
		const objects = knownLocation.objects ?? [];
		objects.forEach((entry, index) => {
			const raw = entry.value;
			const { X: x, Y: y } = entry.key;
			const tile = x !== undefined && y !== undefined ? ` (${x}, ${y})` : "";
			const objectPath = placedObjectPath(path, index);
			// The inspector picks the primary chest. Storage also keeps a
			// held chest's distinct owner path when both inventories exist.
			const roots = [objectStorage(raw)];
			if (raw.$type === "StardewValley.Objects.Chest")
				roots.push(heldObjectStorage(raw));
			for (const storage of roots) {
				if (!storage) continue;
				add(
					storage.container,
					objectPath + storage.suffix,
					parts,
					storage.source,
					tile,
					"name" in storage
						? storage.name
						: storage.source === "machine" && raw.$type !== "$unknown"
							? (nonemptyText(raw.name) ?? "Machine")
							: undefined,
				);
			}
		});
		const buildings = knownLocation.buildings ?? [];
		for (const [index, building] of (buildings ?? []).entries()) {
			if (!building || building.$type === "$unknown") continue;
			const label =
				nonemptyText(building.buildingType) ?? `Building ${index + 1}`;
			// Building types belong to a different catalog from location IDs.
			const buildingParts = [...parts, { custom: label }];
			const buildingPath = `${path}.buildings.${index}`;
			const chests = building.buildingChests ?? [];
			for (const [chestIndex, chest] of chests.entries())
				add(
					chest,
					`${buildingPath}.buildingChests.${chestIndex}`,
					buildingParts,
					"building",
					"",
					nonemptyText(chest?.name) ?? `Chest ${chestIndex + 1}`,
				);
			visit(building.indoors, `${buildingPath}.indoors`, buildingParts);
		}
	};
	(locations ?? []).forEach((location, index) => {
		visit(location, `locations.${index}`);
	});
	return result;
}

/** Replace a supported chest's saved slots after an explicit structural edit. */
export function writeChestSlots(
	chest: PlacedChest,
	slots: readonly InventorySlot[],
): void {
	if (!chest.supported) throw new Error("Unsupported chest inventory");
	// Capacity supplies the unused tail when the chest is reopened. Keep
	// leading and interior nils so occupied items retain their chosen positions.
	const lastOccupied = slots.findLastIndex((value) => value !== null);
	chest.container.items = slots.slice(0, lastOccupied + 1);
}
