<script lang="ts">
	import { getResources } from "$lib/editor/resources.svelte.ts";

	import { emptySlotLabel } from "./i18n/index.ts";
	import type { createInventoryDrag } from "./inventory-drag.svelte.ts";
	import type { InventorySlotView } from "./inventory-views.ts";
	import InventorySlotButton from "./InventorySlotButton.svelte";
	import { displayItemName } from "./item-names.svelte.ts";

	const resources = getResources();

	interface Props {
		/** Numbered slots in display order, including empty slots that can receive a drop. */
		slots: readonly InventorySlotView[];
		/** Accessible name for the whole grid when it needs one. */
		label?: string;
		/** Distinguishes chest slots from backpack slots when both grids are present. */
		slotPrefix?: string;
		/** The panel's active slot, tracked by entity ID so it can follow an item. */
		activeId: string | undefined;
		/** Storage batch members, tracked independently of the active slot. */
		pickedIds?: readonly string[];
		/** Marks slots outside the current filter while keeping their positions visible. */
		isDimmed?: (item: InventorySlotView) => boolean;
		disabled: boolean;
		drag: ReturnType<typeof createInventoryDrag>;
		onclick: (event: MouseEvent, item: InventorySlotView) => void;
	}

	let {
		slots,
		label,
		slotPrefix,
		activeId,
		pickedIds = [],
		isDimmed = () => false,
		disabled,
		drag,
		onclick,
	}: Props = $props();
	const names = $derived(await resources.itemNames);
</script>

<div
	class="slots"
	role={label === undefined ? undefined : "group"}
	aria-label={label}
>
	<!-- Key by item instance so a reorder keeps the same button and focus.
	     Each screen supplies selection and shares the same drop targets. -->
	{#each slots as item (item.entityId)}
		<InventorySlotButton
			{item}
			label={`${slotPrefix ?? "Slot"} ${item.slot + 1}: ${item.empty ? emptySlotLabel() : displayItemName(item, names)}`}
			active={activeId === item.entityId}
			picked={pickedIds.includes(item.entityId)}
			dimmed={isDimmed(item)}
			{disabled}
			{drag}
			onclick={(event) => onclick(event, item)}
		/>
	{/each}
</div>

<style>
	.slots {
		display: grid;
		margin-top: var(--inventory-grid-margin-top, 0);
		padding: 4px;
		border: 2px solid #b98b52;
		background: #d9a35f;
		/* Cap at twelve columns, then wrap by available space rather than viewport.
		   Every target remains at least 44px, including framed phone grids. */
		grid-template-columns: repeat(
			auto-fill,
			minmax(max(44px, calc((100% - 22px) / 12)), 1fr)
		);
		gap: 2px;
	}
</style>
