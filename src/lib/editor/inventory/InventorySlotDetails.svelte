<script lang="ts">
	import type { Snippet } from "svelte";

	import { getResources } from "$lib/editor/resources.svelte.ts";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import BackpackItemEditor from "./BackpackItemEditor.svelte";
	import BackpackItemPicker from "./BackpackItemPicker.svelte";
	import { equipmentLabel } from "./i18n/index.ts";
	import type { createInventorySlotActions } from "./inventory-slot-actions.svelte.ts";
	import {
		type InventorySlot,
		isEquipmentSlot as isEquipment,
	} from "./inventory-slot.ts";
	import type { InventoryView } from "./inventory-views.ts";
	import { itemConstructionResource } from "./item-construction.svelte.ts";
	import { displayItemName } from "./item-names.svelte.ts";

	const resources = getResources();

	interface Props {
		model: EditorModel;
		/** An occupied slot opens the editor, and an empty numbered slot opens the picker. */
		selected: InventorySlot | undefined;
		/** Supplies the owner ID for item edits and the context for the slot label. */
		selectedOwner: InventoryView | undefined;
		/** The panel's shared add and remove commands, with their pending state. */
		actions: ReturnType<typeof createInventorySlotActions>;
		/** Feedback to show in the picker. The panel handles feedback elsewhere. */
		error: string;
		/** Panel guidance to show when there is no slot to inspect. */
		fallback: Snippet;
	}

	let { model, selected, selectedOwner, actions, error, fallback }: Props =
		$props();

	function canFocusPicker() {
		// A late catalog load may finish after focus has moved to another control.
		// Only hand off focus while the selected empty slot still owns it.
		return (
			document.activeElement?.getAttribute("data-inventory-entity") ===
			selected?.entityId
		);
	}
	const names = $derived(await resources.itemNames);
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
				? equipmentLabel(selected.key)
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
		<h2>{equipmentLabel(selected.key)}</h2>
		<p>
			{selected.locked
				? "This slot is locked in this save."
				: "Drag a compatible item here from the backpack."}
		</p>
	</section>
{:else if selected?.empty}
	<ResourceView request={itemConstructionResource.catalogPromise}>
		{#snippet loading()}
			<div class="empty-detail">
				<p role="status">Loading items…</p>
			</div>
		{/snippet}
		{#snippet ready(catalog)}
			<BackpackItemPicker
				entries={catalog.catalogChoices}
				slotIndex={selected.slot}
				inventoryKind={selectedOwner?.kind === "chest" ? "chest" : "backpack"}
				{error}
				canFocusSearch={canFocusPicker}
				onadd={(id) => {
					const entry = catalog.catalogChoices.find((item) => item.id === id);
					return actions.add(id, entry && displayItemName(entry, names));
				}}
				disabled={actions.blocked}
			/>
		{/snippet}
		{#snippet rejected()}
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
		{/snippet}
	</ResourceView>
{:else}
	{@render fallback()}
{/if}

<style>
	.empty-detail p {
		color: #694621;
	}
</style>
