import { emptySlot } from "../farmers/saved-farmers.ts";
import type { HistoryState } from "../session/history.ts";
import {
	immutableView,
	type ImmutableView,
} from "../session/immutable-view.ts";
import { discoverPlacedChests } from "../storage/chest-storage.ts";
import {
	type StorageAddress,
	storageLocationKey,
} from "../storage/storage-address.ts";
import {
	storageCapabilities,
	type StorageCapabilities,
} from "../storage/storage-policy.ts";
import {
	type EquipmentIdentities,
	equipmentLabels,
	equipmentSlots,
	type EquipmentSlotView,
	readEquipmentSlot,
	trinketAvailable,
} from "./equipment.ts";
import { inventoryContainers } from "./inventory-containers.ts";
import {
	backpackFarmers,
	getInventoryItemCapabilities,
	hasBackpackFarmerId,
	objectMetadataAllowsEdits,
} from "./inventory-operations.ts";
import type { InventoryRestriction } from "./inventory-problem.ts";
import { isSavedItem, type SavedItem } from "./inventory-values.ts";
import type { ItemMetadata } from "./item-metadata.ts";
import {
	type ItemPresentation,
	readItemPresentation,
} from "./item-presentation.ts";
import { readItemPropertyContext } from "./item-properties.ts";
import { CategoriesWithQuality } from "./item-quality.ts";
import { resolveItemMetadata } from "./resolve-item-metadata.ts";
import type { TrinketRollContext } from "./TrinketStats.ts";

// Keep presentation/catalog imports out of the mutation/history runtime graph.
// Projectors interpret save data for the application, while the engine remains
// usable by native Node consumers without browser asset aliases.
// Unknown classes retain XML scalar text. Interpret only safe integer text for
// these read-only labels; editing eligibility still requires a known typed item.
function itemCounts(raw: SavedItem | undefined) {
	const count = (key: string) => {
		const value = raw?.[key];
		if (typeof value === "number" && Number.isFinite(value)) return value;
		if (
			raw?.$type === "$unknown" &&
			typeof value === "string" &&
			/^[+-]?\d+$/.test(value)
		) {
			const parsed = Number(value);
			if (Number.isSafeInteger(parsed)) return parsed;
		}
		return undefined;
	};
	const quantity = count("stack"),
		quality = count("quality");
	return {
		...(quantity === undefined ? {} : { quantity }),
		...(quality === undefined ? {} : { quality }),
	};
}

/** A detached numbered inventory slot, identified independently of its current position. */
export interface InventorySlotView extends ItemPresentation {
	readonly entityId: string;
	readonly slot: number;
	readonly name: string;
	readonly itemId: string;
	readonly empty: boolean;
	readonly quantity?: number | undefined;
	readonly quality?: number | undefined;
	readonly canStack: boolean;
	readonly canQuality: boolean;
}
/** Farmer backpacks and placed chests share slots; unsupported owners remain visible without handles. */
export interface InventoryView {
	/** Opaque session owner key: a scalar farmer ID or a namespaced placed-chest path. */
	readonly ownerId: string;
	readonly name: string;
	/** Chest IDs share the request owner namespace; they never denote a farmer. */
	readonly kind?: "chest" | undefined;
	readonly location?: string | undefined;
	readonly address?: StorageAddress;
	readonly capacity?: number | undefined;
	readonly storage?: StorageCapabilities | undefined;
	readonly supported: boolean;
	readonly reason?: InventoryRestriction | undefined;
	readonly slots: readonly InventorySlotView[];
	readonly equipment: readonly EquipmentSlotView[];
}
/** Combine metadata-backed editing policy with UI-owned presentation fields. */
function projectInventoryItem(
	item: SavedItem | undefined,
	catalog: ItemMetadata | undefined,
	context?: TrinketRollContext,
) {
	const metadata = resolveItemMetadata(item, catalog);
	return {
		...readItemPresentation(item, catalog, context, metadata),
		...getInventoryItemCapabilities(
			item,
			objectMetadataAllowsEdits(item, metadata),
			[...CategoriesWithQuality].some(
				(category) => category === item?.category,
			),
		),
	};
}

/** Project supported backpack and equipment slots from the saved arrays.
 * Pass the catalog for item art, descriptions, and family-specific controls.
 * When omitted, item presentation and eligibility fall back to saved fields.
 */
export function readBackpacks(
	state: Pick<HistoryState, "document" | "identities"> & {
		equipmentIdentities?: EquipmentIdentities;
	},
	catalog?: ItemMetadata,
): InventoryView[] {
	const all = backpackFarmers(state.document);
	const containers = new Map(
		inventoryContainers(state.document).map((owner) => [owner.id, owner]),
	);
	return all.map((farmer) => {
		const ownerId = hasBackpackFarmerId(farmer)
			? String(farmer.UniqueMultiplayerID)
			: "";
		const unique =
			hasBackpackFarmerId(farmer) &&
			all.filter(
				(other) =>
					hasBackpackFarmerId(other) &&
					String(other.UniqueMultiplayerID) === ownerId,
			).length === 1;
		const { items } = farmer;
		const ids = Object.hasOwn(state.identities, ownerId)
			? state.identities[ownerId]
			: undefined;
		const supported =
			unique &&
			containers.get(ownerId)?.kind === "farmer" &&
			items !== undefined &&
			ids?.length === items.length;
		// Projection interprets saved values into presentation data; it never retains
		// item records or opaque mod data in the UI-facing view.
		const context = readItemPropertyContext(state.document, farmer);
		return {
			ownerId,
			equipment: equipmentSlots.flatMap((key) => {
				const entityId = state.equipmentIdentities?.[ownerId]?.[key];
				if (!(entityId != null && entityId !== "")) return [];
				const value = readEquipmentSlot(farmer, key);
				const raw = isSavedItem(value) ? value : undefined;
				return [
					{
						entityId,
						key,
						label: equipmentLabels[key],
						empty: emptySlot(value),
						locked: key === "trinketItem" && !trinketAvailable(farmer),
						itemId:
							typeof raw?.itemId === "string" || typeof raw?.itemId === "number"
								? String(raw.itemId)
								: "",
						...readItemPresentation(raw, catalog, context),
						canStack: false,
						canQuality: false,
						...itemCounts(raw),
					},
				];
			}),
			name:
				farmer.name != null && farmer.name !== ""
					? farmer.name
					: "Unnamed farmer",
			supported,
			...(!supported
				? {
						reason: unique ? "unsupportedBackpack" : "ambiguousFarmer",
					}
				: {}),
			slots:
				supported && items !== undefined
					? items.map((item, slot) => {
							const raw = isSavedItem(item) ? item : undefined;
							const empty = emptySlot(item);

							return {
								entityId: ids[slot] ?? "",
								slot,
								empty,
								// Opaque identifiers may contain non-callable conversion members.
								// Only serialized scalar IDs are displayable; preserve others raw.
								itemId:
									typeof raw?.itemId === "string" ||
									typeof raw?.itemId === "number"
										? String(raw.itemId)
										: "",
								...itemCounts(raw),
								...projectInventoryItem(raw, catalog, context),
								...(empty ? { name: "Empty slot" } : {}),
							};
						})
					: [],
		};
	});
}

// Eligibility is resolved globally before any cache lookup: another farmer
// can collide with an unchanged chest's ID without changing its saved record.
function chestProjectionInputs(
	state: Pick<HistoryState, "document" | "identities">,
) {
	const containers = new Map(
		inventoryContainers(state.document).map((owner) => [owner.id, owner]),
	);
	return discoverPlacedChests(state.document).map((chest) => {
		const owner = containers.get(chest.id);
		const ids = Object.hasOwn(state.identities, chest.id)
			? state.identities[chest.id]
			: undefined;
		const supported =
			chest.supported &&
			owner?.kind === "chest" &&
			ids?.length === chest.slots.length;
		return {
			chest,
			ids,
			supported,
			reason: supported
				? undefined
				: (chest.reason ?? ("ambiguousChest" as const)),
		};
	});
}

type ChestInput = ReturnType<typeof chestProjectionInputs>[number];
function projectChestView(
	{ chest, ids, supported, reason }: ChestInput,
	catalog: ItemMetadata | undefined,
): InventoryView {
	// Chests have no farmer RNG/property context. Project only supported item
	// controls; raw storage and mod data remain solely in the saved document.
	return {
		ownerId: chest.id,
		name: chest.label,
		kind: "chest",
		location: chest.location,
		address: chest.address,
		capacity: chest.capacity,
		storage: storageCapabilities(chest.container, chest.source),
		supported,
		equipment: [],
		...(!supported ? { reason } : {}),
		slots:
			supported && ids
				? chest.slots.map((item, slot) => {
						const raw = isSavedItem(item) ? item : undefined;
						const empty = emptySlot(item);
						return {
							entityId: ids[slot] ?? "",
							slot,
							empty,
							itemId:
								typeof raw?.itemId === "string" ||
								typeof raw?.itemId === "number"
									? String(raw.itemId)
									: "",
							...projectInventoryItem(raw, catalog),
							...(empty ? { name: "Empty slot" } : {}),
							...itemCounts(raw),
						};
					})
				: [],
	};
}

/** Project placed storage separately from farmer navigation into fresh detached
 * views, retaining the mutable reader contract for independent engine snapshots.
 * An omitted catalog uses the same saved-field fallback as `readBackpacks`.
 */
export function readChests(
	state: Pick<HistoryState, "document" | "identities">,
	catalog?: ItemMetadata,
): InventoryView[] {
	return chestProjectionInputs(state).map((input) =>
		projectChestView(input, catalog),
	);
}

/** One current generation of immutable chest views. The lookup uses weak source
 * keys and retains presentation values only, never saved records or identity arrays.
 * This capability belongs to the model; components receive only its views. */
export interface ChestProjection {
	readonly catalog: ItemMetadata | undefined;
	readonly views: ImmutableView<InventoryView[]>;
	readonly lookup: (
		source: object,
		ownerId: string,
	) => ImmutableView<InventoryView> | undefined;
}

// Keep this closure factory separate from projection. Its environment receives
// only this generation's weak index, not the builder's state or previous cache.
function chestProjectionGeneration(
	views: ImmutableView<InventoryView[]>,
	index: WeakMap<object, Map<string, ImmutableView<InventoryView>>>,
	catalog: ItemMetadata | undefined,
): ChestProjection {
	return {
		catalog,
		views,
		lookup: (source, ownerId) => index.get(source)?.get(ownerId),
	};
}

/** Project immutable committed inputs, reusing unchanged current chest views.
 * Build a new generation without mutating the published cache; the model installs
 * it only after successful publication. Never pass a mutable snapshot for reuse.
 * A newly available or replaced catalog invalidates cached slot presentation.
 */
export function projectChests(
	state: Pick<HistoryState, "document" | "identities">,
	previous?: ChestProjection,
	catalog?: ItemMetadata,
): ChestProjection {
	const index = new WeakMap<
		object,
		Map<string, ImmutableView<InventoryView>>
	>();
	const candidates = chestProjectionInputs(state).map((input) => {
		const { chest, ids, supported, reason } = input;
		// Slot art and edit policy also depend on this catalog version.
		const cached =
			previous?.catalog === catalog
				? previous?.lookup(chest.container, chest.id)
				: undefined;
		// Labels and eligibility also depend on ancestors and other owners. Slot
		// IDs are already presentation values, so compare them without retaining
		// an authoritative identity array as a cache dependency.
		const reusable =
			cached &&
			cached.name === chest.label &&
			cached.location === chest.location &&
			cached.address?.name === chest.address.name &&
			cached.address.tile === chest.address.tile &&
			storageLocationKey(cached.address) ===
				storageLocationKey(chest.address) &&
			cached.capacity === chest.capacity &&
			cached.supported === supported &&
			cached.reason === reason &&
			(!supported ||
				(ids &&
					cached.slots.length === ids.length &&
					cached.slots.every(
						(slot, position) => slot.entityId === (ids[position] ?? ""),
					)));
		const view =
			reusable === true
				? cached
				: immutableView(projectChestView(input, catalog));
		// A shared raw chest can appear at multiple placed paths. Give every
		// current owner its own entry, with fresh buckets even on a cache hit.
		let bucket = index.get(chest.container);
		if (!bucket) {
			bucket = new Map();
			index.set(chest.container, bucket);
		}
		bucket.set(chest.id, view);
		return view;
	});
	// Preserve array identity when a global dependency changed without changing
	// any chest view. Dropping the previous index still evicts removed entries.
	const views =
		previous &&
		previous.views.length === candidates.length &&
		candidates.every((view, position) => view === previous.views[position])
			? previous.views
			: immutableView(candidates);
	return chestProjectionGeneration(views, index, catalog);
}
