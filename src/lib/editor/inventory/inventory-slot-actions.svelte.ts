import { Result } from "effect";

import { getResources } from "$lib/editor/resources.svelte.ts";

import type { EditorModel } from "../session/editor-model.ts";
import { inventoryFeedback, slotNotice } from "./i18n/index.ts";
import type { InventoryDragSource } from "./inventory-drag.svelte.ts";
import type { createInventorySelection } from "./inventory-selection.svelte.ts";
import {
	type InventorySlot,
	isEquipmentSlot as isEquipment,
} from "./inventory-slot.ts";
import { displayItemName } from "./item-names.svelte.ts";

type SlotChange =
	| { kind: "add"; catalogId: string; name: string | undefined }
	| { kind: "remove" };

/** Apply slot commands and follow their committed selection and focus in every panel. */
export function createInventorySlotActions(
	model: () => EditorModel,
	selection: ReturnType<typeof createInventorySelection>,
	setError: (
		failure: { readonly message: string } | undefined,
		action: SlotChange["kind"] | "move",
	) => void,
	blocked: () => boolean,
	clearDropTarget: () => void,
) {
	const resources = getResources();
	let removing = $state(false);
	let moving = $state(false);

	function ownsFocus(invokingControl: Element | null) {
		// A disabled or replaced slot can temporarily return focus to the body.
		// Leave focus alone if the user has started using another control.
		return (
			document.activeElement === invokingControl ||
			document.activeElement === document.body
		);
	}
	async function move(item: InventorySlot, source: InventoryDragSource) {
		const destination = selection.ownerOf(item);
		if (!destination || moving || blocked()) {
			clearDropTarget();
			return;
		}
		const version = selection.version;
		const invokingControl = document.activeElement;
		moving = true;
		setError(undefined, "move");
		try {
			// The queue checks the captured endpoint identities and their roles,
			// including equipment rules for both sides of an exchange.
			const editor = model();
			const result = await editor.commands.moveInventoryItem({
				type: "backpack-move",
				ownerId: source.ownerId,
				entityId: source.entityId,
				toOwnerId: destination.ownerId,
				toEntityId: item.entityId,
				fromLocation: source.location,
				toLocation: isEquipment(item) ? item.key : "backpack",
			});
			if (!result) return;
			if (Result.isFailure(result)) {
				if (selection.isCurrent(version)) setError(result.failure, "move");
				else editor.showNotice(inventoryFeedback(result.failure), "error");
				return;
			}
			if (!selection.followMove(result.success.entityId, version)) return;
		} finally {
			moving = false;
			clearDropTarget();
		}
		// Re-enable the destination before focusing its newly rendered button.
		await selection.focus(version, () => ownsFocus(invokingControl));
	}
	async function changeSlot(change: SlotChange) {
		// Capture the target and selection before queuing a document write.
		const { selectedOwner, selected } = selection;
		if (
			moving ||
			blocked() ||
			!selectedOwner ||
			!selected ||
			isEquipment(selected)
		)
			return false;
		const ownerId = selectedOwner.ownerId;
		const target = selected;
		const version = selection.version;
		const invokingControl = document.activeElement;
		setError(undefined, change.kind);
		const editor = model();
		const result = await editor.commands.changeInventorySlot(
			change.kind === "add"
				? {
						type: "backpack-add",
						ownerId: ownerId,
						entityId: target.entityId,
						catalogId: change.catalogId,
					}
				: {
						type: "backpack-remove",
						ownerId: ownerId,
						entityId: target.entityId,
					},
		);
		if (!result) return false;
		if (Result.isFailure(result)) {
			if (selection.isCurrent(version)) setError(result.failure, change.kind);
			else editor.showNotice(inventoryFeedback(result.failure), "error");
			return false;
		}
		// Announce the captured item before focus follows its committed replacement.
		const name =
			change.kind === "add"
				? change.name
				: displayItemName(target, await resources.itemNames);
		editor.showNotice(slotNotice(change.kind, name), "success");
		// The exact committed replacement pair keeps selection stable even if a later
		// queued Undo runs before this callback completes. Later user selection wins.
		if (
			selection.followReplacement(result.success.entityId, version) &&
			change.kind === "add"
		)
			await selection.focus(version, () => ownsFocus(invokingControl));
		return true;
	}
	async function removeSelected() {
		if (removing) return;
		removing = true;
		try {
			await changeSlot({ kind: "remove" });
		} finally {
			removing = false;
		}
	}
	return {
		move,
		get blocked() {
			return moving || blocked();
		},
		get moving() {
			return moving;
		},
		get removing() {
			return removing;
		},
		add: (catalogId: string, name: string | undefined) =>
			changeSlot({ kind: "add", catalogId, name }),
		remove: removeSelected,
	};
}
