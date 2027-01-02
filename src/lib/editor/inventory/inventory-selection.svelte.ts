import { tick } from "svelte";

import {
	allInventorySlots as allSlots,
	type InventorySlot,
} from "./inventory-slot.ts";
import type { InventoryView } from "./inventory-views.ts";

interface SelectionInput {
	readonly owners: () => readonly InventoryView[];
	readonly initialOwner?: () => InventoryView | undefined;
	readonly root: () => HTMLElement | undefined;
	// Reset local feedback and highlights without canceling a held pointer.
	readonly onChoose: () => void;
}

/** Track the inspected instance and its replacements across commands and Undo.
 * Capture the version before awaiting a command so later explicit selection wins.
 */
export function createInventorySelection(input: SelectionInput) {
	const owners = $derived(input.owners());
	let selectedEntity = $state<string>();
	let selectionFamily = $state<string[]>([]);
	let selectionVersion = 0;
	// Explicit selection starts a new lineage. Only our own add/remove replacements
	// extend it, so Undo can restore that instance without selecting an unrelated item.
	function choose(entityId: string | undefined) {
		selectionVersion++;
		input.onChoose();
		selectedEntity = entityId;
		selectionFamily = entityId != null && entityId !== "" ? [entityId] : [];
	}
	// Selection belongs to an item instance, not whichever grid happens to be open.
	// Look across the panel’s owners so a move or Undo can resolve the same item.
	const selectedOwner = $derived(
		selectedEntity === undefined
			? input.initialOwner?.()
			: owners.find((owner) =>
					allSlots(owner).some(
						(item) =>
							item.entityId === selectedEntity ||
							selectionFamily.includes(item.entityId),
					),
				),
	);
	const selected = $derived(
		!selectedOwner
			? undefined
			: selectedEntity === undefined
				? (allSlots(selectedOwner).find((item) => !item.empty) ??
					selectedOwner.slots[0])
				: (allSlots(selectedOwner).find(
						(item) => item.entityId === selectedEntity,
					) ??
					allSlots(selectedOwner).find((item) =>
						selectionFamily.includes(item.entityId),
					)),
	);
	function ownerOf(item: InventorySlot) {
		return owners.find((owner) =>
			allSlots(owner).some((entry) => entry.entityId === item.entityId),
		);
	}
	$effect(() => {
		// Pin the initial instance too; later reorders must not retarget an implicit
		// first-slot selection. Equipment and backpack records share this identity path.
		if (selectedEntity === undefined && selected) {
			selectedEntity = selected.entityId;
			selectionFamily = [selected.entityId];
		}
	});
	async function focusSelected(
		version = selectionVersion,
		canFocus = () => true,
	) {
		await tick();
		const inventory = input.root();
		if (
			version !== selectionVersion ||
			inventory?.closest("[hidden]") ||
			!canFocus()
		)
			return;
		// Match the resolved instance even when Storage has several pressed slots.
		const entityId = selected?.entityId;
		if (entityId !== undefined)
			inventory
				?.querySelector<HTMLButtonElement>(
					`[data-inventory-entity="${CSS.escape(entityId)}"]`,
				)
				?.focus();
	}
	return {
		get entityId() {
			return selectedEntity;
		},
		get version() {
			return selectionVersion;
		},
		get selectedOwner() {
			return selectedOwner;
		},
		get selected() {
			return selected;
		},
		choose,
		ownerOf,
		isCurrent: (version: number) => version === selectionVersion,
		focus: focusSelected,
		// Only an accepted replacement extends this explicit selection's Undo lineage.
		followReplacement(entityId: string, version: number) {
			if (version !== selectionVersion) return false;
			selectionFamily = [...selectionFamily, entityId];
			selectedEntity = entityId;
			return true;
		},
		// Movement keeps instance identity and preserves earlier replacement lineage.
		followMove(entityId: string, version: number) {
			if (version !== selectionVersion) return false;
			selectedEntity = entityId;
			selectionFamily = [...new Set([...selectionFamily, entityId])];
			return true;
		},
	};
}

interface BackpackSelectionInput extends SelectionInput {
	readonly backpack: () => InventoryView | undefined;
	readonly chests: () => readonly InventoryView[];
	readonly matchingChestIds: (term: string) => ReadonlySet<string>;
	readonly farmerId: () => string | undefined;
	readonly dragging: () => boolean;
	readonly revealFarmer: (ownerId: string) => void;
}

/** Inventory has one visible farmer and chest. Reveal their grids as items move. */
export function createBackpackSelection(input: BackpackSelectionInput) {
	const backpack = $derived(input.backpack());
	const chests = $derived(input.chests());
	let chestQuery = $state("");
	let chestId = $state<string>();
	// Keep matches independent of the live display labels.
	const term = $derived(chestQuery.trim().toLocaleLowerCase());
	const matches = $derived(
		term !== "" ? input.matchingChestIds(term) : undefined,
	);
	const matchingChests = $derived(
		matches ? chests.filter((owner) => matches.has(owner.ownerId)) : chests,
	);
	const chest = $derived(
		matchingChests.find((owner) => owner.ownerId === chestId) ??
			matchingChests[0],
	);

	const selection = createInventorySelection({
		...input,
		initialOwner: () => (backpack?.supported === true ? backpack : chest),
	});
	const { choose } = selection;
	const selectedOwner = $derived(selection.selectedOwner);
	function selectChest(owner: InventoryView | undefined) {
		chestId = owner?.ownerId;
		choose(
			owner?.slots.find((item) => !item.empty)?.entityId ??
				owner?.slots[0]?.entityId,
		);
	}
	let previousFarmerId = input.farmerId();
	$effect(() => {
		const current = input.farmerId();
		if (current !== previousFarmerId) {
			previousFarmerId = current;
			// External page selection changes the farmer grid, while transferred
			// instances already at that owner retain their inspector selection.
			if (
				selectedOwner &&
				selectedOwner.kind !== "chest" &&
				selectedOwner.ownerId !== current
			)
				choose(undefined);
		}
	});
	$effect(() => {
		// Transfers and Undo reveal the current owner while preserving the other grid.
		// Explicit owner/search changes start a new selection and cannot be undone here.
		if (
			!input.dragging() &&
			selectedOwner &&
			selection.entityId !== undefined
		) {
			if (
				selectedOwner.kind !== "chest" &&
				selectedOwner.ownerId !== input.farmerId()
			)
				input.revealFarmer(selectedOwner.ownerId);
			if (
				selectedOwner.kind === "chest" &&
				chest?.ownerId !== selectedOwner.ownerId
			) {
				chestQuery = "";
				chestId = selectedOwner.ownerId;
			}
		}
	});

	return {
		selection,
		get query() {
			return chestQuery;
		},
		get matchingChests() {
			return matchingChests;
		},
		get chest() {
			return chest;
		},
		search(value: string) {
			// Explicit search starts fresh selection and resets the visible chest.
			chestQuery = value;
			chestId = undefined;
			choose(undefined);
		},
		selectChest: (ownerId: string | undefined) =>
			selectChest(chests.find((owner) => owner.ownerId === ownerId)),
	};
}
