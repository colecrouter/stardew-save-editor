import { Result } from "effect";

import type {
	Item,
	OperationChange,
	ResolvedMutation,
	SaveDocument,
} from "../session/domain.ts";
import { MutationError } from "../session/mutation-error.ts";
import { nonemptyText } from "../session/plain-data.ts";
import {
	storageCapabilities,
	storageTypes,
} from "../storage/storage-policy.ts";
import {
	canEquipItem,
	type EquipmentIdentities,
	equipmentLabels,
	equipmentSlots,
	type InventoryLocation,
	readEquipmentSlot,
	trinketAvailable,
	writeEquipmentSlot,
} from "./equipment.ts";
import {
	type InventoryContainer,
	inventoryContainers,
} from "./inventory-containers.ts";
import { compareInventoryItems, isInventoryTool } from "./inventory-order.ts";
import {
	InventoryMutationError,
	type InventoryProblem,
} from "./inventory-problem.ts";
import { type InventoryReview, reviewOwner } from "./inventory-review.ts";
import {
	type InventorySlot,
	type InventoryValue,
	isInventorySlot,
	isKnownItem,
	isSavedItem,
} from "./inventory-values.ts";
import { itemDescriptionKey } from "./item-description-key.ts";

/** Session-only item lifetimes travel with records; this state is never exported to XML. */
export interface InventoryIdentityState {
	identities: Record<string, string[]>;
	equipmentIdentities: EquipmentIdentities;
	nextIdentity: number;
}
export type InventoryMutation = Extract<
	ResolvedMutation,
	{
		type:
			| "equipment-swap"
			| "item-place"
			| "item-remove"
			| "item-move"
			| "item-swap"
			| "item-stack"
			| "reorder"
			| "inventory-organize"
			| "inventory-transfer"
			| "chest-type";
	}
>;
export function isInventoryMutation(
	action: ResolvedMutation,
): action is InventoryMutation {
	return [
		"equipment-swap",
		"item-place",
		"item-remove",
		"item-move",
		"item-swap",
		"item-stack",
		"reorder",
		"inventory-organize",
		"inventory-transfer",
		"chest-type",
	].includes(action.type);
}
const empty = (value: InventoryValue) => value == null;
const invalid = (message: string, problem?: InventoryProblem) =>
	Result.fail(
		problem
			? new InventoryMutationError(message, problem)
			: new MutationError(message),
	);
/** Metadata and paired handles staged on the caller's detached draft; publication is still pending. */
type PreparedInventoryTransition = {
	description?: InventoryReview;
	label: string;
	review: OperationChange["review"];
	inventory?: InventoryIdentityState | undefined;
};
type Pair = { value: InventoryValue; id?: string | undefined };

/** Plan one record/handle transition together. History publishes this result, not
 * a second interpretation of the action. Pure comparison callers omit handles.
 * The caller supplies a detached draft and discards it on failure: this helper
 * may stage writes before a later check fails and must never receive published state. */
export function applyInventoryMutation(
	document: SaveDocument,
	action: InventoryMutation,
	inventory?: InventoryIdentityState,
): Result.Result<PreparedInventoryTransition, MutationError> {
	const owners = inventoryContainers(document);
	const owner = owners.find((candidate) => candidate.id === action.ownerId);
	if (!owner) return invalid("Inventory owner must resolve exactly once");
	// A JSON-shaped engine graph may alias one raw chest at several owner paths.
	// Structural edits cannot independently permute their separate lifetime maps;
	// reject those affected owners rather than corrupting paired identities.
	const distinct = (container: InventoryContainer) => {
		if (container.kind !== "chest") return true;
		const raw = container.storage?.container;
		return (
			raw !== undefined &&
			owners.filter((candidate) => candidate.storage?.container === raw)
				.length === 1
		);
	};
	if (!distinct(owner))
		return invalid("This storage is aliased at multiple saved paths");
	if ("toOwnerId" in action) {
		const destination = owners.find(
			(candidate) => candidate.id === action.toOwnerId,
		);
		if (destination && !distinct(destination))
			return invalid(
				"The destination storage is aliased at multiple saved paths",
			);
	}

	const opened = new Map<
		string,
		{ owner: InventoryContainer; pairs: Pair[] }
	>();
	let working = inventory;
	const pairsFor = (container: InventoryContainer) => {
		const existing = opened.get(container.id);
		if (existing) return existing.pairs;
		const pairs = container.slots.map((value, index) => ({
			value,
			id: inventory?.identities[container.id]?.[index],
		}));
		opened.set(container.id, { owner: container, pairs });
		return pairs;
	};
	const validLocation = (
		container: InventoryContainer,
		location: InventoryLocation,
	) =>
		typeof location === "number"
			? Number.isInteger(location) &&
				location >= 0 &&
				location < container.slots.length
			: Boolean(container.farmer) && equipmentSlots.includes(location);
	const pairAt = (
		container: InventoryContainer,
		location: InventoryLocation,
	): Pair =>
		typeof location === "number"
			? (pairsFor(container)[location] ?? { value: undefined })
			: {
					value: readEquipmentSlot(container.farmer, location),
					id: inventory?.equipmentIdentities[container.id]?.[location],
				};
	const identitiesAvailable = (pair: Pair) =>
		!inventory || pair.id !== undefined;
	const fresh = () => {
		if (!working) return undefined;
		working = { ...working, nextIdentity: working.nextIdentity + 1 };
		return `item:${working.nextIdentity}`;
	};
	const equipmentWrites = new Map<
		string,
		Partial<Record<(typeof equipmentSlots)[number], Pair>>
	>();
	const put = (
		container: InventoryContainer,
		location: InventoryLocation,
		pair: Pair,
	) => {
		// Missing equipment moves into a numbered slot as null. Retain its
		// identity nevertheless: the empty location is a session-owned lifetime too.
		const value = pair.value === undefined ? null : pair.value;
		if (typeof location === "number")
			pairsFor(container)[location] = { ...pair, value };
		else
			equipmentWrites.set(container.id, {
				...equipmentWrites.get(container.id),
				[location]: { ...pair, value },
			});
	};
	const finish = (
		label: string,
		review: OperationChange["review"],
		description: InventoryReview,
	): Result.Result<PreparedInventoryTransition, MutationError> => {
		// Resolve every numbered destination before writing either endpoint. Typed
		// equipment bundles cannot be serialized as Item slots or silently dropped.
		const pending: {
			container: InventoryContainer;
			pairs: Pair[];
			slots: InventorySlot[];
		}[] = [];
		for (const { owner: container, pairs } of opened.values()) {
			// Keep the chosen positions and their handles together for either owner.
			// Only an explicit action such as Organize changes the order of other slots.
			const slots = pairs.map((pair) => pair.value ?? null);
			if (!slots.every(isInventorySlot))
				return invalid("Unsupported inventory slot representation");
			// Enrichers accept only fertilizer in their single real slot.
			if (
				container.storage?.container.specialChestType === "Enricher" &&
				slots.some(
					(item) =>
						item !== null &&
						(item.$type !== "StardewValley.Object" || item.category !== -19),
				)
			)
				return invalid("An Enricher only accepts fertilizer");
			pending.push({ container, pairs, slots });
		}
		for (const { container, pairs, slots } of pending) {
			container.write(slots);
			if (working) {
				// Trailing nils normally return as virtual slots. A chest imported
				// over capacity can lose excess empty slots after trimming.
				const count =
					container.kind === "chest"
						? inventoryContainers(document).find(
								(candidate) => candidate.id === container.id,
							)?.slots.length
						: pairs.length;
				if (count === undefined)
					return invalid("Chest changed during inventory operation");
				const ids = pairs.slice(0, count).map((pair) => pair.id);
				if (ids.some((id) => id === undefined))
					return invalid("Inventory identities are unavailable");
				working = {
					...working,
					identities: {
						...working.identities,
						[container.id]: ids.filter((id): id is string => id !== undefined),
					},
				};
			}
		}
		for (const [id, writes] of equipmentWrites) {
			const container = owners.find((candidate) => candidate.id === id);
			if (!container?.farmer)
				return invalid("Chests do not have equipment slots");
			for (const key of equipmentSlots) {
				const pair = writes[key];
				if (!pair) continue;
				writeEquipmentSlot(container.farmer, key, pair.value);
				if (working && pair.id !== undefined) {
					const previous = working.equipmentIdentities[id];
					if (!previous) return invalid("Equipment identities are unavailable");
					working = {
						...working,
						equipmentIdentities: {
							...working.equipmentIdentities,
							[id]: { ...previous, [key]: pair.id },
						},
					};
				}
			}
		}
		return Result.succeed({
			label,
			review,
			description,
			...(working ? { inventory: working } : {}),
		});
	};
	if (action.type === "inventory-organize") {
		const pairs = pairsFor(owner);
		if (
			pairs.some(
				(pair) =>
					!identitiesAvailable(pair) ||
					(!empty(pair.value) && !isSavedItem(pair.value)),
			)
		)
			return invalid("This inventory cannot be organized safely", {
				kind: "organize",
			});
		// Organizing an empty owner changes no order. Do not serialize its virtual
		// display slots: that would normalize imported empties and discard Redo.
		if (pairs.every((pair) => empty(pair.value)))
			return Result.succeed({
				label: `Organize ${owner.name}`,
				review: "standalone",
				...(working ? { inventory: working } : {}),
			});

		// Organize is a stable permutation only: each complete item/empty record
		// travels with its own handle. Stack merging remains an independent feature.
		const tools = pairs.filter(
			(pair) =>
				isSavedItem(pair.value) &&
				!empty(pair.value) &&
				isInventoryTool(pair.value),
		);
		const rest = pairs.filter(
			(pair) => !empty(pair.value) && !tools.includes(pair),
		);
		rest.sort((a, b) =>
			isSavedItem(a.value) && isSavedItem(b.value)
				? compareInventoryItems(a.value, b.value)
				: 0,
		);
		opened.set(owner.id, {
			owner,
			pairs: [...tools, ...rest, ...pairs.filter((pair) => empty(pair.value))],
		});
		return finish(`Organize ${owner.name}`, "standalone", {
			kind: action.type,
			owner: reviewOwner(owner),
		});
	}
	if (action.type === "inventory-transfer") {
		if (
			!inventory ||
			!Array.isArray(action.sources) ||
			!(action.sources.length > 0)
		)
			return invalid("Choose the items to transfer", {
				kind: "transferSelection",
			});
		const seen = new Set<string>();
		const moving: {
			container: InventoryContainer;
			slot: number;
			pair: Pair;
		}[] = [];
		for (const source of action.sources) {
			if (
				typeof source.ownerId !== "string" ||
				typeof source.entityId !== "string" ||
				seen.has(source.entityId)
			)
				return invalid("Selected item handles must be unique", {
					kind: "transferDuplicate",
				});
			seen.add(source.entityId);
			const container = owners.find(
				(candidate) => candidate.id === source.ownerId,
			);
			const slot =
				inventory.identities[source.ownerId]?.indexOf(source.entityId) ?? -1;
			if (!container || slot < 0 || !distinct(container))
				return invalid("A selected item no longer belongs to its inventory", {
					kind: "transferOwner",
				});
			const pair = pairAt(container, slot);
			if (empty(pair.value) || !isSavedItem(pair.value))
				return invalid("A selected item is no longer available", {
					kind: "transferMissing",
				});
			if (container.id !== owner.id) moving.push({ container, slot, pair });
		}
		if (!(moving.length > 0))
			return Result.succeed({
				label: "Items already belong to this inventory",
				review: "compact",
				inventory,
			});
		const free = pairsFor(owner).flatMap((pair, index) =>
			empty(pair.value) ? [index] : [],
		);
		if (moving.length > free.length)
			return invalid(
				`${moving.length} items need room; ${owner.name} has ${free.length} free slots`,
				{
					kind: "transferSpace",
					owner: reviewOwner(owner),
					needed: moving.length,
					free: free.length,
				},
			);
		// Validate the complete batch before staging swaps. Empty markers move back
		// to the source too, preserving any supported imported representation.
		for (const [index, source] of moving.entries()) {
			const target = free[index];
			if (target === undefined)
				throw new Error("Validated transfer has no destination");
			const displaced = pairAt(owner, target);
			put(owner, target, source.pair);
			put(source.container, source.slot, displaced);
		}
		return finish(
			`Transfer ${moving.length} items to ${owner.name}`,
			"standalone",
			{ kind: action.type, owner: reviewOwner(owner), count: moving.length },
		);
	}
	if (action.type === "chest-type") {
		const chest = owner.storage;
		const target = storageTypes.find(
			(candidate) => candidate.itemId === action.itemId,
		);
		const capability =
			chest && storageCapabilities(chest.container, chest.source);
		if (
			!chest ||
			!target ||
			!capability ||
			(!(capability.typeId != null && capability.typeId !== "") &&
				!capability.miniShippingBin)
		)
			return invalid("This container's type cannot be changed", {
				kind: "containerType",
			});
		if (
			capability.miniShippingBin &&
			(target.itemId !== "130" ||
				nonemptyText(capability.expansionReason) !== undefined)
		)
			return invalid(
				capability.expansionReason ??
					"Mini-Shipping Bins can only expand to a Chest",
				{
					kind:
						capability.expansionReason !== undefined ? "binWallet" : "binType",
				},
			);
		const pairs = pairsFor(owner),
			occupied = pairs.filter((pair) => !empty(pair.value)),
			empties = pairs.filter((pair) => empty(pair.value));
		if (occupied.length > target.capacity)
			return invalid(
				`${occupied.length} items do not fit in ${target.capacity} slots`,
				{
					kind: "containerSpace",
					occupied: occupied.length,
					capacity: target.capacity,
				},
			);
		if (inventory && pairs.some((pair) => !identitiesAvailable(pair)))
			return invalid("Inventory identities are unavailable");
		// Match map-based chest replacement. Keep exact slots when they fit
		// and pack only when shrinking would leave an item outside the grid.
		const needsPacking = pairs
			.slice(target.capacity)
			.some((pair) => !empty(pair.value));
		const arranged = (needsPacking ? [...occupied, ...empties] : pairs).slice(
			0,
			target.capacity,
		);
		// Growth allocates new empty handles. Undo restores the original layout.
		while (arranged.length < target.capacity)
			arranged.push({ value: undefined, id: fresh() });
		Object.assign(chest.container, {
			itemId: target.itemId,
			name: target.name,
			parentSheetIndex: target.spriteIndex,
			specialChestType: target.special,
			currentLidFrame: target.spriteIndex + 1,
		});
		opened.set(owner.id, { owner, pairs: arranged });
		return finish(`Change container to ${target.name}`, "standalone", {
			kind: action.type,
			name: target.name,
			descriptionKey: itemDescriptionKey({
				_type: "BigCraftable",
				_key: target.itemId,
				name: target.name,
			}),
		});
	}

	if (action.type === "reorder") {
		if (!owner.farmer) return invalid("Only farmer backpacks can be reordered");
		const pairs = pairsFor(owner);
		if (
			action.order.length !== pairs.length ||
			new Set(action.order).size !== pairs.length ||
			action.order.some(
				(index) =>
					!Number.isInteger(index) || index < 0 || index >= pairs.length,
			)
		)
			return invalid("Order must be a permutation of all slots");
		if (inventory && pairs.some((pair) => !identitiesAvailable(pair)))
			return invalid("Inventory identities are unavailable");
		opened.set(owner.id, {
			owner,
			pairs: action.order.map((index) => pairs[index] ?? { value: undefined }),
		});
		return finish(`Reorder ${owner.name}'s backpack`, "compact", {
			kind: action.type,
			owner: reviewOwner(owner),
		});
	}
	if (!validLocation(owner, action.slot))
		return invalid("Slot is outside the inventory");
	const source = pairAt(owner, action.slot);
	if (!identitiesAvailable(source))
		return invalid("Inventory identities are unavailable");
	if (action.type === "item-stack") {
		const item = source.value;
		if (
			!owner.farmer ||
			!isKnownItem(item) ||
			String(item.itemId) !== action.itemId ||
			typeof item.stack !== "number" ||
			item.$type !== "StardewValley.Object" ||
			item.bigCraftable === true
		)
			return invalid(
				"Selected slot no longer holds a supported stackable object",
			);
		if (
			!Number.isInteger(action.value) ||
			action.value < 1 ||
			action.value > 999
		)
			return invalid("Stack must be a whole number from 1 to 999");
		item.stack = action.value;
		return finish(
			`Set ${owner.name}'s slot ${action.slot + 1} stack`,
			"standalone",
			{
				kind: action.type,
				position: { owner: reviewOwner(owner), slot: action.slot },
			},
		);
	}
	if (action.type === "item-place") {
		if (!empty(source.value)) return invalid("Destination slot is occupied");
		if (!isSavedItem(action.item))
			return invalid("An item must be a nonempty save record");
		put(owner, action.slot, {
			value: structuredClone(action.item),
			id: fresh(),
		});
		return finish(
			`Add item to ${owner.name} (slot ${action.slot + 1})`,
			"standalone",
			{
				kind: action.type,
				position: { owner: reviewOwner(owner), slot: action.slot },
			},
		);
	}
	if (empty(source.value)) return invalid("Source slot is empty");
	if (action.type === "item-remove") {
		put(owner, action.slot, { value: null, id: fresh() });
		return finish(
			`Remove item from ${owner.name} (slot ${action.slot + 1})`,
			"standalone",
			{
				kind: action.type,
				position: { owner: reviewOwner(owner), slot: action.slot },
			},
		);
	}
	const destinationOwner =
		action.toOwnerId === owner.id
			? owner
			: owners.find((candidate) => candidate.id === action.toOwnerId);
	if (!destinationOwner)
		return invalid("Destination inventory owner must resolve exactly once");
	if (!validLocation(destinationOwner, action.toSlot))
		return invalid("Slot is outside the inventory");
	const destination = pairAt(destinationOwner, action.toSlot);
	if (!identitiesAvailable(destination))
		return invalid("Inventory identities are unavailable");
	// A self-drop must not trim imported chest empties or materialize absent equipment.
	if (owner.id === destinationOwner.id && action.slot === action.toSlot)
		return Result.succeed({
			label: "Move item",
			review: "compact",
			...(inventory ? { inventory } : {}),
		});
	if (action.type === "item-move" && !empty(destination.value))
		return invalid("Destination slot is occupied");
	if (action.type === "equipment-swap") {
		for (const [container, key, pair] of [
			[destinationOwner, action.toSlot, source],
			[owner, action.slot, destination],
		] as const) {
			if (typeof key === "number") continue;
			if (!canEquipItem(pair.value, key))
				return invalid(
					`This item cannot go in the ${equipmentLabels[key].toLowerCase()} slot.`,
					{ kind: "incompatible", slot: key },
				);
			if (
				key === "trinketItem" &&
				!empty(pair.value) &&
				!trinketAvailable(container.farmer)
			)
				return invalid("The trinket slot is locked for this farmer.", {
					kind: "locked",
				});
		}
	}
	put(owner, action.slot, destination);
	put(destinationOwner, action.toSlot, source);
	const locationLabel = (location: InventoryLocation) =>
		typeof location === "number"
			? `slot ${location + 1}`
			: equipmentLabels[location].toLowerCase();
	return finish(
		action.type === "equipment-swap"
			? `${empty(destination.value) ? "Move" : "Swap"} item from ${owner.name}’s ${locationLabel(action.slot)} to ${destinationOwner.name}’s ${locationLabel(action.toSlot)}`
			: `${empty(destination.value) ? "Move" : "Swap"} item from ${owner.name} (slot ${action.slot + 1}) to ${destinationOwner.name} (slot ${action.toSlot + 1})`,
		owner.id === destinationOwner.id && action.type !== "equipment-swap"
			? "compact"
			: "standalone",
		{
			kind: empty(destination.value) ? "move" : "swap",
			from: { owner: reviewOwner(owner), slot: action.slot },
			to: { owner: reviewOwner(destinationOwner), slot: action.toSlot },
		},
	);
}

/** Authorize a trusted replacement and its new lifetime as one staging step. */
export function replaceInventorySlot(
	owner: InventoryContainer,
	slot: number,
	value: Item,
	inventory: InventoryIdentityState,
): Result.Result<InventoryIdentityState, MutationError> {
	const previous = inventory.identities[owner.id];
	if (!previous || previous[slot] === undefined)
		return invalid("Reward slot is no longer available");
	const ids = [...previous];
	const nextIdentity = inventory.nextIdentity + 1;
	ids[slot] = `item:${nextIdentity}`;
	owner.slots[slot] = value;
	return Result.succeed({
		...inventory,
		nextIdentity,
		identities: { ...inventory.identities, [owner.id]: ids },
	});
}
/** A validated capacity edit preserves retained slots and allocates new empty lifetimes.
 * The capability caller has already rejected truncating occupied or opaque slots. */
export function resizeInventorySlots(
	owner: InventoryContainer,
	size: number,
	inventory: InventoryIdentityState,
): Result.Result<InventoryIdentityState, MutationError> {
	if (!owner.farmer) return invalid("Only farmer backpacks can be resized");
	const previous = inventory.identities[owner.id];
	if (!previous || previous.length !== owner.slots.length)
		return invalid("Backpack identities no longer match its slots");
	const ids = previous.slice(0, size);
	let nextIdentity = inventory.nextIdentity;
	owner.slots.length = Math.min(size, owner.slots.length);
	while (owner.slots.length < size) owner.slots.push(null);
	while (ids.length < size) ids.push(`item:${++nextIdentity}`);
	// Stardew stores capacity separately from the array; both describe this accepted edit.
	Object.assign(owner.farmer, { maxItems: size });
	return Result.succeed({
		...inventory,
		nextIdentity,
		identities: { ...inventory.identities, [owner.id]: ids },
	});
}
