<script lang="ts">
	import BackpackItemVisual from "./BackpackItemVisual.svelte";
	import type { createInventoryDrag } from "./inventory-drag.svelte.ts";
	import {
		type InventorySlot,
		isEquipmentSlot as isEquipment,
	} from "./inventory-slot.ts";

	interface Props {
		item: InventorySlot;
		label: string;
		/** The panel's current slot, including the item that can start a batch. */
		active: boolean;
		/** A member of Storage's multiselect batch. */
		picked?: boolean;
		/** A filtered slot can receive a drop but cannot start a drag. */
		dimmed?: boolean;
		disabled: boolean;
		/** Use the panel's controller so a drag can cross between its grids. */
		drag: ReturnType<typeof createInventoryDrag>;
		onclick: (event: MouseEvent, item: InventorySlot) => void;
	}

	let {
		item,
		label,
		active,
		picked = false,
		dimmed = false,
		disabled,
		drag,
		onclick,
	}: Props = $props();
</script>

<button
	type="button"
	class={[
		"slot",
		{
			"equipment-slot": isEquipment(item),
			active,
			picked,
			dimmed,
			"drop-target": drag.targetId === item.entityId,
		},
	]}
	aria-pressed={active || picked}
	aria-label={label}
	data-inventory-entity={item.entityId}
	title={isEquipment(item) && item.locked
		? /* @wc-include */ `${label} (locked)`
		: label}
	{disabled}
	draggable={!item.empty && !disabled && !dimmed}
	onclick={(event) => {
		// Safari does not focus clicked buttons. Establish the slot as the
		// focus owner so the picker can hand off without stealing focus later.
		if (item.empty && !isEquipment(item))
			event.currentTarget.focus({ preventScroll: true });
		onclick(event, item);
	}}
	onpointerdown={(event) => {
		// Filtered items can still receive drops, but cannot start a drag.
		if (!dimmed) drag.pointerDown(event, item);
	}}
	onpointermove={drag.pointerMove}
	onpointerup={drag.pointerUp}
	onpointercancel={drag.pointerCancel}
	ondragstart={(event) => {
		if (dimmed) event.preventDefault();
		else drag.startNative(event, item);
	}}
	ondragover={(event) => drag.overNative(event, item)}
	ondragleave={() => drag.leaveNative(item)}
	ondrop={(event) => drag.dropNative(event, item)}
	ondragend={drag.endNative}
>
	{#if !isEquipment(item)}
		<span
			class="slot-number"
			aria-hidden="true"
		>
			{item.slot + 1}
		</span>
	{/if}
	{#if !item.empty}
		<BackpackItemVisual visual={item.visual} />
	{:else if isEquipment(item)}
		<span
			class="empty-equipment"
			aria-hidden="true"
		></span>
	{/if}
	{#if !isEquipment(item) && item.quantity !== undefined && item.quantity > 1}
		<span
			class="quantity"
			aria-hidden="true"
		>
			{item.quantity}
		</span>
	{/if}
</button>

<style>
	.slot {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		aspect-ratio: 1;
		min-height: 44px;
		min-width: 0;
		width: 100%;
		padding: 2px;
		border: 2px solid #b98b52;
		background: #f7d7a4;
		box-shadow:
			inset 1px 1px #fff0cc,
			inset -1px -1px #d1a56c;
		cursor: pointer;
	}
	.equipment-slot {
		width: 48px;
		height: 48px;
	}
	.empty-equipment {
		width: 18px;
		height: 18px;
		border: 1px dashed #b98b52;
	}
	.slot:hover {
		background: #fff0d3;
	}
	.slot.active {
		background: #fff3c5;
		border-color: #8a451f;
		box-shadow: inset 0 0 0 2px #e6a23e;
	}
	/* Bulk selection and search decorate the same slot control in Storage. */
	.slot.picked {
		background: #d9e4b1;
		outline: 2px solid #537130;
		outline-offset: -2px;
	}
	.slot.dimmed {
		opacity: 0.35;
	}
	.slot.drop-target {
		background: #cce5ef;
		outline: 2px solid #176fb4;
		outline-offset: 1px;
	}
	.slot:focus-visible {
		outline: 2px solid #311304;
		outline-offset: 3px;
	}
	.slot[draggable="true"] {
		cursor: grab;
		/* Keep touch drags on occupied slots local; the rest of the page and empty
		   slots retain native scrolling. Mouse dragging still uses HTML drag/drop. */
		touch-action: none;
		user-select: none;
	}
	.slot:disabled {
		cursor: wait;
	}
	.slot-number {
		position: absolute;
		top: 1px;
		left: 3px;
		font-size: 13px;
		color: #694621;
	}
	.quantity {
		position: absolute;
		bottom: 0;
		right: 2px;
		font-size: 17px;
		line-height: 1;
		font-variant-numeric: tabular-nums;
		/* Outline the count itself so it stays legible over sprites without
		   covering the item with a rectangular label background. */
		color: #fff2d3;
		text-shadow:
			-1px -1px #311304,
			1px -1px #311304,
			-1px 1px #311304,
			1px 1px #311304;
	}
	@media (max-width: 600px) {
		.equipment-slot {
			width: 44px;
			height: 44px;
		}
	}
</style>
