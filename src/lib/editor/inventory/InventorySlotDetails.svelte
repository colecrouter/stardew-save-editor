<script lang="ts">
	import type { Snippet } from "svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import BackpackItemEditor from "./BackpackItemEditor.svelte";
	import BackpackItemPicker from "./BackpackItemPicker.svelte";
	import type { createInventorySlotActions } from "./inventory-slot-actions.svelte.ts";
	import {
		type InventorySlot,
		isEquipmentSlot as isEquipment,
	} from "./inventory-slot.ts";
	import type { InventoryView } from "./inventory-views.ts";
	import { itemConstructionResource } from "./item-construction.svelte.ts";

	let {
		model,
		selected,
		selectedOwner,
		actions,
		error,
		fallback,
	}: {
		model: EditorModel;
		selected: InventorySlot | undefined;
		selectedOwner: InventoryView | undefined;
		actions: ReturnType<typeof createInventorySlotActions>;
		error: string;
		fallback: Snippet;
	} = $props();

	function canFocusPicker() {
		// A late catalog load may finish after focus has moved to another control.
		// Only hand off focus while the selected empty slot still owns it.
		return (
			document.activeElement?.getAttribute("data-inventory-entity") ===
			selected?.entityId
		);
	}
</script>

{#if selectedOwner && selected && !selected.empty}
	<!-- Reset editor fields for a new instance. The picker keeps its browse state across empty slots. -->
	{#key JSON.stringify([selectedOwner.ownerId, selected.entityId])}
		<BackpackItemEditor
			{model}
			ownerId={selectedOwner.ownerId}
			inventoryKind={selectedOwner.kind === "chest" ? "chest" : "backpack"}
			item={selected}
			locationLabel={isEquipment(selected)
				? selected.label
				: selectedOwner.kind === "chest"
					? `${selectedOwner.name} · Slot ${selected.slot + 1}`
					: undefined}
			onremove={isEquipment(selected) ? undefined : actions.remove}
			removing={actions.removing}
			disabled={actions.blocked}
		/>
	{/key}
{:else if selected && isEquipment(selected)}
	<section
		class="empty-detail"
		aria-label="Empty equipment slot"
	>
		<h2>{selected.label}</h2>
		<p>
			{selected.locked
				? "This slot is locked in this save."
				: "Drag a compatible item here from the backpack."}
		</p>
	</section>
{:else if selected?.empty}
	{#await itemConstructionResource.catalogPromise}
		<div class="empty-detail">
			<p role="status">Loading items…</p>
		</div>
	{:then catalog}
		<BackpackItemPicker
			entries={catalog.catalogChoices}
			slot={selected.slot}
			inventoryKind={selectedOwner?.kind === "chest" ? "chest" : "backpack"}
			{error}
			canFocusSearch={canFocusPicker}
			onadd={(id) =>
				actions.add(
					id,
					catalog.catalogChoices.find((item) => item.id === id)?.name,
				)}
			disabled={actions.blocked}
		/>
	{:catch}
		<div class="empty-detail">
			<StudyAlert
				tone="warning"
				live="polite"
				compact
			>
				<p>Could not load the item picker.</p>
			</StudyAlert>

			<p>If retrying fails, export any edits before reloading the editor.</p>

			<button
				type="button"
				class="study-button"
				onclick={() => itemConstructionResource.retryCatalog()}
			>
				Try again
			</button>
		</div>
	{/await}
{:else}
	{@render fallback()}
{/if}

<style>
	.empty-detail p {
		color: #694621;
	}
</style>
