<script lang="ts">
	import { Result } from "effect";
	import { useAtomValue } from "effect-atom-svelte";
	import { onDestroy } from "svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import { createFarmerSelectionField } from "../farmers/farmer-selection.ts";
	import FarmerSelector from "../fields/FarmerSelector.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import { createStorageDomain } from "../storage/storage-domain.ts";
	import { storageTypes } from "../storage/storageTypes.ts";
	import { createInventoryDrag } from "./inventory-drag.svelte.ts";
	import {
		emptySlotLabel,
		equipmentLabel,
		inventoryFeedback,
		restrictionLabel,
	} from "./i18n/index.ts";
	import { createBackpackSelection } from "./inventory-selection.svelte.ts";
	import { createInventorySlotActions } from "./inventory-slot-actions.svelte.ts";
	import { isEquipmentSlot as isEquipment } from "./inventory-slot.ts";
	import InventoryGrid from "./InventoryGrid.svelte";
	import InventorySlotButton from "./InventorySlotButton.svelte";
	import InventorySlotDetails from "./InventorySlotDetails.svelte";
	import { itemDescriptionKey } from "./item-description-key.ts";
	import { displayItemName, itemNames } from "./item-names.ts";
	import ItemMetadataStatus from "./ItemMetadataStatus.svelte";

	let { model }: { model: EditorModel } = $props();
	const view = useAtomValue(() => model.atomBindings.view);
	const selectedFarmer = useAtomValue(
		() => model.atomBindings.selectedFarmerId,
	);
	const backpacks = $derived(view.current?.backpacks ?? []);
	const farmerField = $derived(
		createFarmerSelectionField(
			view.current?.farmerChoices ?? [],
			selectedFarmer.current,
			model,
		),
	);
	const backpack = $derived(
		backpacks.find((owner) => owner.ownerId === selectedFarmer.current),
	);
	// Localize only built-in containers. Preserve saved location identifiers,
	// custom chest names and coordinates. Search and selection use this same view.
	const chests = $derived(
		(view.current?.chests ?? []).map((owner) => {
			if (owner.location === undefined || owner.tile === undefined)
				return owner;
			if (owner.storage?.source === "fridge")
				return { ...owner, name: `${owner.location} - Fridge` };
			const type = storageTypes.find(
				(entry) => entry.itemId === owner.storage?.typeId,
			);
			if (
				!type ||
				owner.name !== `${owner.location} - ${type.name}${owner.tile}`
			)
				return owner;
			const name = displayItemName(
				{
					name: type.name,
					descriptionKey: itemDescriptionKey({
						_type: /* @wc-ignore */ "BigCraftable",
						_key: type.itemId,
						name: type.name,
					}),
				},
				$itemNames,
			);
			return { ...owner, name: `${owner.location} - ${name}${owner.tile}` };
		}),
	);
	const owners = $derived([...backpacks, ...chests]);
	let operationError = $state.raw<{ readonly message: string }>();
	const storage = $derived(createStorageDomain(model));
	let organizing = $state(false);
	async function organize(ownerId: string) {
		if (organizing) return;
		// Capture the container before the user can browse elsewhere.
		const name = owners.find((owner) => owner.ownerId === ownerId)?.name;
		organizing = true;
		operationError = undefined;
		try {
			const result = await storage.organize(ownerId);
			if (result && Result.isFailure(result)) operationError = result.failure;
			else if (result)
				model.showNotice(
					name ? `Organized ${name}.` : "Organized inventory.",
					"success",
				);
		} finally {
			organizing = false;
		}
	}
	let inventory = $state<HTMLDivElement>();
	let inspector = $state<HTMLDivElement>();
	let possessions = $state<HTMLDivElement>();
	const dragToken = $props.id();
	const inspectorId = `${dragToken}-details`;
	// Effects/events connect these peers after initialization. Cross-controller
	// callbacks stay lazy so neither factory needs its peer during construction.
	const navigation = createBackpackSelection({
		owners: () => owners,
		backpack: () => backpack,
		chests: () => chests,
		farmerId: () => selectedFarmer.current,
		dragging: () => drag.source !== undefined,
		root: () => inventory,
		revealFarmer: (id) => {
			void model.commands.selectFarmer(id);
		},
		onChoose: () => {
			// A newly selected slot starts at the beginning of its own detail pane.
			// Leave the possessions pane and outer page exactly where they were.
			if (inspector) inspector.scrollTop = 0;
			drag.clearHighlight();
			operationError = undefined;
		},
	});
	const { selection } = navigation;
	const drag = createInventoryDrag({
		token: dragToken,
		owners: () => owners,
		visibleOwners: () => [backpack, navigation.chest],
		root: () => inventory,
		scrollRoot: () => possessions,
		movePending: () => organizing || moving,
		selectedEntity: () => selection.entityId,
		ownerOf: selection.ownerOf,
		choose: selection.choose,
		move: (item, source) => {
			void actions.move(item, source);
		},
	});
	onDestroy(drag.dispose);
	const matchingChests = $derived(navigation.matchingChests);
	const chest = $derived(navigation.chest);
	const selectedOwner = $derived(selection.selectedOwner);
	const selected = $derived(selection.selected);
	const browsing = $derived(selected?.empty && !isEquipment(selected));

	const actions = createInventorySlotActions(
		() => model,
		selection,
		(failure) => {
			operationError = failure;
		},
		() => organizing,
		() => drag.clearHighlight(),
	);
	const moving = $derived(actions.moving);
	// Keep clothing and footwear together before accessories in the grid.
	const equipmentOrder = [
		"hat",
		"shirtItem",
		"pantsItem",
		"boots",
		"leftRing",
		"rightRing",
		"trinketItem",
	];
	const equipment = $derived(
		[...(backpack?.equipment ?? [])].sort(
			(a, b) => equipmentOrder.indexOf(a.key) - equipmentOrder.indexOf(b.key),
		),
	);
</script>

<div class="inventory-workbench">
	<div class="inventory-heading">
		<div>
			<h1>Inventory</h1>

			<a
				class="detail-link"
				href={`#${inspectorId}`}
			>
				Selected item
			</a>
		</div>
		<FarmerSelector
			field={{
				...farmerField,
				label: "Farmer",
				...(farmerField.reason
					? {
							reason:
								"Farmers with missing or ambiguous identities cannot be selected.",
						}
					: {}),
			}}
		/>
	</div>
	{#if (!backpack || !backpack.supported) && chests.length === 0}
		<p role="status">
			{backpack?.reason
				? restrictionLabel(backpack.reason)
				: "No supported backpack is available."} Other save settings remain available.
		</p>
	{:else}
		<!-- The same workbench geometry serves occupied, empty and equipped slots.
	     Only the detail content changes; the grids remain stable drag targets. -->
		<div
			class="inventory-layout"
			bind:this={inventory}
		>
			<div
				class="possessions"
				bind:this={possessions}
			>
				<ItemMetadataStatus {model} />
				{#if backpack?.supported}
					<section
						aria-label={`${backpack.name}'s equipment`}
						class="equipment"
					>
						<h2>Equipment</h2>
						<div class="equipment-slots">
							{#each equipment as item (item.entityId)}
								<div class="equipment-entry">
									<span class="equipment-label">
										{equipmentLabel(item.key)}
									</span>
									<InventorySlotButton
										{item}
										label={`${equipmentLabel(item.key)}: ${item.empty ? emptySlotLabel() : displayItemName(item, $itemNames)}`}
										active={selected?.entityId === item.entityId}
										disabled={organizing || moving}
										{drag}
										onclick={drag.click}
									/>
								</div>
							{/each}
						</div>
					</section>
					<section
						aria-label={`${backpack.name}'s backpack`}
						class="backpack"
					>
						<div class="backpack-heading">
							<h2>Backpack</h2>
							<span>{backpack.slots.length} slots</span>
							<button
								class="study-button"
								type="button"
								disabled={organizing || moving}
								onclick={() => void organize(backpack.ownerId)}
							>
								Organize backpack
							</button>
						</div>
						<InventoryGrid
							slots={backpack.slots}
							activeId={selected?.entityId}
							disabled={organizing || moving}
							{drag}
							onclick={drag.click}
						/>
					</section>
				{:else}
					<p role="status">
						{backpack?.reason
							? restrictionLabel(backpack.reason)
							: "No supported backpack is available."} Chest inventories remain available
						below.
					</p>
				{/if}

				<section
					class="chest"
					aria-label="Chest inventory"
				>
					<div class="backpack-heading">
						<h2>Chests</h2>
						{#if chest}
							<span>{chest.slots.length} slots</span>
							<button
								class="study-button"
								type="button"
								disabled={!chest.supported || organizing || moving}
								onclick={() => void organize(chest.ownerId)}
							>
								Organize chest
							</button>
						{/if}
					</div>
					{#if chests.length}
						<div class="chest-controls">
							<label>
								<span>Find a chest</span>
								<input
									type="search"
									placeholder="Name or location"
									bind:value={
										() => navigation.query, (value) => navigation.search(value)
									}
								/>
							</label>
							{#if matchingChests.length}
								<label>
									<span>Chest</span>
									<select
										bind:value={
											() => chest?.ownerId,
											(value) => navigation.selectChest(value)
										}
									>
										{#each matchingChests as owner (owner.ownerId)}
											<option
												value={owner.ownerId}
												data-sentry-mask=""
											>
												{owner.name}
											</option>
										{/each}
									</select>
								</label>
							{/if}
						</div>
						{#if chest}
							<p class="chest-location">{chest.location}</p>
							{#if chest.supported}
								<InventoryGrid
									slots={chest.slots}
									label={chest.name}
									slotPrefix="Chest slot"
									activeId={selected?.entityId}
									disabled={organizing || moving}
									{drag}
									onclick={drag.click}
								/>
							{:else}
								<StudyAlert
									tone="warning"
									live="polite"
									compact
								>
									<p>{chest.reason && restrictionLabel(chest.reason)}</p>
								</StudyAlert>
							{/if}
						{:else}
							<p role="status">
								No chests match. Try another name or location.
							</p>
						{/if}
					{:else}
						<p class="chest-location">
							No placed chests were found in this save.
						</p>
					{/if}
				</section>
			</div>
			<div
				class="inspector"
				bind:this={inspector}
				id={inspectorId}
				role="group"
				aria-label="Selected slot details"
				tabindex="-1"
			>
				<div class="inspector-heading">Selected slot</div>
				<InventorySlotDetails
					{model}
					{selected}
					{selectedOwner}
					{actions}
					error={inventoryFeedback(operationError)}
				>
					{#snippet fallback()}
						<p role="status">
							The selected item is no longer available. Select another slot.
						</p>
					{/snippet}
				</InventorySlotDetails>
				{#if operationError && !browsing}
					<StudyAlert
						tone="danger"
						live="polite"
						compact
					>
						<p>{inventoryFeedback(operationError)}</p>
					</StudyAlert>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.inventory-workbench {
		min-width: 0;
	}
	/* Only side-by-side layouts share a fixed viewport budget. A taller picker,
       property editor or backpack changes its own pane, never the peer targets. */
	@media (min-width: 1151px) {
		.inventory-workbench {
			height: 100%;
			min-height: 0;
			display: flex;
			flex-direction: column;
		}
		.inventory-heading {
			flex: none;
		}
		.inventory-workbench .inventory-layout {
			flex: 1;
			min-height: 0;
			align-items: stretch;
		}
		.possessions,
		.inventory-layout > .inspector {
			min-height: 0;
			height: 100%;
			overflow: auto;
			scrollbar-gutter: stable;
			scrollbar-color: #a57542 #fff0d0;
		}
		/* Leave room for slot focus rings and drag outlines inside the viewport. */
		.possessions {
			padding: 4px 8px 4px 4px;
		}
		@supports not (scrollbar-gutter: stable) {
			.possessions,
			.inventory-layout > .inspector {
				overflow-y: scroll;
			}
		}
		.possessions::-webkit-scrollbar,
		.inventory-layout > .inspector::-webkit-scrollbar {
			width: 12px;
			height: 12px;
		}
		.possessions::-webkit-scrollbar-track,
		.inventory-layout > .inspector::-webkit-scrollbar-track {
			background: #fff0d0;
		}
		.possessions::-webkit-scrollbar-thumb,
		.inventory-layout > .inspector::-webkit-scrollbar-thumb {
			background: #a57542;
			border: 3px solid #fff0d0;
			border-radius: 6px;
		}
	}
	.detail-link {
		display: none;
		color: #694621;
		font-size: 17px;
		text-underline-offset: 3px;
	}
	.inventory-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 20px;
	}
	h1 {
		margin: 0;
	}
	h2 {
		font-size: 24px;
		margin: 0 0 12px;
	}
	select,
	input[type="search"] {
		font: inherit;
		min-height: 40px;
		max-width: 220px;
		color: #311304;
		background: #fff2d3;
		border: 2px solid #b98b52;
		padding: 4px 8px;
	}
	.chest {
		margin-top: 28px;
		padding-top: 24px;
		border-top: 1px solid #be8d4d;
	}
	.chest-controls {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
		gap: 12px;
	}
	.chest-controls label {
		display: grid;
		gap: 6px;
		min-width: 0;
		font-size: 17px;
	}
	.chest-controls select,
	.chest-controls input {
		width: 100%;
		max-width: none;
		min-width: 0;
	}
	.chest-location {
		color: #694621;
		font-size: 17px;
		margin: 12px 0;
	}
	.chest-controls :is(input, select):focus-visible {
		outline: 2px solid #311304;
		outline-offset: 2px;
	}
	.inventory-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(300px, 360px);
		gap: 24px;
		align-items: start;
	}
	.possessions {
		min-width: 0;
	}
	.equipment {
		margin-bottom: 24px;
	}
	.equipment-slots {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 8px;
	}
	.equipment-entry {
		display: grid;
		justify-items: center;
		gap: 6px;
		min-width: 0;
	}
	.equipment-label {
		font-size: 17px;
		color: #694621;
		text-align: center;
		min-height: 2.5em;
		display: grid;
		align-items: end;
	}
	.backpack-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
	}
	.backpack-heading span {
		font-size: 17px;
		color: #694621;
	}
	.inspector {
		/* A named detail area gives both the editor and catalog a permanent home.
		   Inline containment also lets the catalog adapt to its actual rail width. */
		container-type: inline-size;
		border: 2px solid #b98b52;
		background: #fff0d0;
		padding: 16px;
		min-width: 0;
		min-height: 560px;
	}
	.inspector-heading {
		font-size: 17px;
		color: #694621;
		padding-bottom: 12px;
		margin-bottom: 16px;
		border-bottom: 1px solid #be8d4d;
	}
	@media (width > 900px) and (pointer: fine) {
		/* Bring the backpack and chest grids higher in the workbench
		   while preserving the slot targets and room for item sprites. */
		.inventory-heading {
			gap: 12px;
			margin-bottom: 12px;
		}
		/* Match the fields around the grid to the shared desktop controls.
		   The item slots keep their own dimensions for the sprites. */
		select,
		input[type="search"] {
			min-height: 32px;
			padding-block: 3px;
		}
		.inventory-layout {
			gap: 18px;
		}
		.equipment {
			margin-bottom: 14px;
		}
		.chest {
			margin-top: 20px;
			padding-top: 16px;
		}
		.inspector {
			padding: 12px;
		}
		.inspector-heading {
			padding-bottom: 8px;
			margin-bottom: 12px;
		}
	}
	@media (max-width: 1150px) {
		/* Let the inspector shortcut share the title row whenever it fits. */
		.inventory-heading > div:first-child {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 4px 12px;
		}
		/* Narrow layouts retain the grids in place; reveal details deliberately
		   rather than moving keyboard focus to an offscreen search field. */
		.detail-link {
			display: inline-block;
			padding-block: 8px;
		}
		.inventory-layout {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 600px) {
		.chest-controls {
			grid-template-columns: minmax(0, 1fr);
		}
		.inventory-heading {
			margin-bottom: 8px;
			align-items: center;
		}
		h1 {
			font-size: 28px;
		}
		h2 {
			font-size: 22px;
			margin-bottom: 10px;
		}
		select {
			max-width: 140px;
			min-height: 36px;
		}
		.equipment {
			margin-bottom: 20px;
		}
		.equipment-slots {
			grid-template-columns: repeat(4, minmax(0, 1fr));
			gap: 10px 8px;
		}
		.equipment-label {
			font-size: 16px;
		}
		.inventory-layout {
			gap: 20px;
		}
	}
</style>
