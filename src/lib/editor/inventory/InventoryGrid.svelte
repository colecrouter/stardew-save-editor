<script lang="ts">
	import type { createInventoryDrag } from "./inventory-drag.svelte.ts";
	import type { InventorySlotView } from "./inventory-views.ts";
	import InventorySlotButton from "./InventorySlotButton.svelte";

	let {
		slots,
		label,
		slotPrefix = "Slot",
		activeId,
		pickedIds = [],
		isDimmed = () => false,
		disabled,
		drag,
		onclick,
	}: {
		slots: readonly InventorySlotView[];
		label?: string;
		slotPrefix?: string;
		activeId: string | undefined;
		pickedIds?: readonly string[];
		isDimmed?: (item: InventorySlotView) => boolean;
		disabled: boolean;
		drag: ReturnType<typeof createInventoryDrag>;
		onclick: (event: MouseEvent, item: InventorySlotView) => void;
	} = $props();
</script>

<div
	class="slots"
	role="group"
	aria-label={label}
>
	<!-- Key by item instance so a reorder keeps the same button and focus.
	     Each screen supplies selection and shares the same drop targets. -->
	{#each slots as item (item.entityId)}
		<InventorySlotButton
			{item}
			label={`${slotPrefix} ${item.slot + 1}: ${item.empty ? "Empty" : item.name}`}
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
