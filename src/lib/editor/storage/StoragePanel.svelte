<script lang="ts">
	import { Result } from "effect";
	import { useAtomValue } from "effect-atom-svelte";
	import { onDestroy } from "svelte";

	import { getResources } from "$lib/editor/resources.svelte.ts";

	import StudyIcon from "../../ui/art/StudyIcon.svelte";
	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import StudyCheckbox from "../../ui/kit/StudyCheckbox.svelte";
	import StudyField from "../../ui/kit/StudyField.svelte";
	import {
		inventoryFeedback,
		qualityLabel,
		restrictionLabel,
	} from "../inventory/i18n/index.ts";
	import {
		createInventoryDrag,
		type InventoryDragSource,
	} from "../inventory/inventory-drag.svelte.ts";
	import { inventoryQualities } from "../inventory/inventory-policy.ts";
	import { createInventorySelection } from "../inventory/inventory-selection.svelte.ts";
	import { createInventorySlotActions } from "../inventory/inventory-slot-actions.svelte.ts";
	import type { InventorySlot } from "../inventory/inventory-slot.ts";
	import type { InventorySlotView } from "../inventory/inventory-views.ts";
	import InventoryGrid from "../inventory/InventoryGrid.svelte";
	import InventorySlotDetails from "../inventory/InventorySlotDetails.svelte";
	import { displayItemName } from "../inventory/item-names.svelte.ts";
	import ItemMetadataStatus from "../inventory/ItemMetadataStatus.svelte";
	import QualityBadge from "../inventory/QualityBadge.svelte";
	import type { CommandResult } from "../session/command-result.ts";
	import type { EditorModel } from "../session/editor-model.ts";
	import {
		locationCaption,
		locationName,
		storageOwner,
		storageTypeName,
	} from "./i18n/labels.svelte.ts";
	import { storageLocationKey } from "./storage-address.ts";
	import { createStorageDomain, searchStorage } from "./storage-domain.ts";
	import { storageTypes } from "./storage-policy.ts";

	const resources = getResources();

	const itemNamesRequest = $derived(resources.itemNames);
	const itemNames = $derived(await itemNamesRequest);
	const locationNames = $derived(await resources.locationNames);

	interface Props {
		model: EditorModel;
		onlyOwnerId?: string;
	}
	let { model, onlyOwnerId }: Props = $props();
	const view = useAtomValue(() => model.atomBindings.view);
	const domain = $derived(createStorageDomain(model));
	// Scope both the controls and drag targets to the same owner when opened
	// from the map. Writes still use Storage's normal commands and history.
	const owners = $derived(
		(view.current?.chests ?? [])
			.filter(
				(owner) => onlyOwnerId === undefined || owner.ownerId === onlyOwnerId,
			)
			.map((owner) => storageOwner(owner, itemNames, locationNames)),
	);
	let search = $state("");
	let location = $state("");
	let pickedIds = $state<string[]>([]);
	let selectMany = $state(false);
	let busy = $state(false);
	// Preserve typed rejections so a locale switch updates visible feedback.
	let error = $state.raw<{ readonly message: string }>();
	let addError = $state.raw<{ readonly message: string }>();
	let root = $state<HTMLDivElement>();
	let inspector = $state<HTMLElement>();
	const token = $props.id();
	const inspectorId = `${token}-details`;
	const containersId = `${token}-containers`;
	// A query keeps the catalog it was entered against. Language switches
	// relabel the results without changing which items a bulk action targets.
	let searchRequest = $state.raw<typeof itemNamesRequest>();
	const searchNames = $derived(await (searchRequest ?? itemNamesRequest));
	const matches = $derived(
		searchStorage(owners, search, (item) => [
			displayItemName(item, searchNames),
		]),
	);
	const matchIds = $derived(new Set(matches.map((row) => row.item.entityId)));
	// Key the filter by the saved path, independently of the display language.
	const locations = $derived(
		new Map(
			owners.map((owner) => [
				storageLocationKey(owner.address),
				owner.location ?? locationName(undefined, locationNames),
			]),
		),
	);
	// A save update can remove the selected location name. Show all locations
	// immediately and clear the obsolete choice so Undo cannot reapply it.
	const activeLocation = $derived(locations.has(location) ? location : "");
	const shown = $derived(
		owners.filter((owner) =>
			!search.trim()
				? !activeLocation ||
					storageLocationKey(owner.address) === activeLocation
				: matches.some((row) => row.owner.ownerId === owner.ownerId),
		),
	);
	const visibleItems = $derived(
		shown.flatMap((owner) =>
			owner.slots
				.filter(
					(item) =>
						!item.empty && (!search.trim() || matchIds.has(item.entityId)),
				)
				.map((item) => ({ owner, item })),
		),
	);
	const pickedItems = $derived(
		visibleItems.filter((row) => pickedIds.includes(row.item.entityId)),
	);
	const qualityItems = $derived(
		(pickedItems.length ? pickedItems : visibleItems).filter(
			(row) => row.item.canQuality,
		),
	);
	// Storage starts with no inspected item. Search and batch selection stay
	// local. The shared selection tracks the focused slot across replacements and
	// Undo. The picked IDs independently define membership in a batch.
	const selection = createInventorySelection({
		owners: () => owners,
		root: () => root,
		onChoose: () => {
			// Start newly selected details at the top of their own scroll pane.
			if (inspector) inspector.scrollTop = 0;
			error = undefined;
			addError = undefined;
			drag.clearHighlight();
		},
	});
	const focused = $derived(selection.selected);
	// Search can hide a container after its last matching item is removed.
	// Keep the instance selected internally so Undo can reveal it again.
	const visibleFocus = $derived(
		focused &&
			shown.some((owner) => owner.ownerId === selection.selectedOwner?.ownerId)
			? focused
			: undefined,
	);
	// Batch mode owns the inspector space. Send add failures to the picker
	// while it is visible and to the panel if the user has switched modes.
	const inspected = $derived(
		!selectMany && pickedItems.length === 0 ? visibleFocus : undefined,
	);
	// The item that can seed a new batch remains highlighted when batch mode
	// hides its inspector. Only items matching the filter can join a batch.
	const batchSeed = $derived(
		visibleFocus &&
			!visibleFocus.empty &&
			(!search.trim() || matchIds.has(visibleFocus.entityId))
			? visibleFocus.entityId
			: undefined,
	);
	const actions = createInventorySlotActions(
		() => model,
		selection,
		(failure, action) => {
			const pickerVisible = action === "add" && inspected?.empty === true;
			error = pickerVisible ? undefined : failure;
			addError = pickerVisible ? failure : undefined;
		},
		() => busy,
		() => drag.clearHighlight(),
	);
	const controlsBusy = $derived(busy || actions.moving);
	function choose(entityId: string) {
		selection.choose(entityId);
		// Dragging a picked item retains the batch. Other slots start fresh.
		if (!pickedIds.includes(entityId)) pickedIds = [];
	}
	const drag = createInventoryDrag({
		token,
		owners: () => owners,
		visibleOwners: () => shown,
		root: () => root,
		movePending: () => controlsBusy,
		selectedEntity: () => selection.entityId,
		ownerOf: selection.ownerOf,
		choose,
		move: (item, source) => void move(item, source),
	});
	onDestroy(drag.dispose);
	let previousSearch = "";
	let previousLocation = "";
	$effect(() => {
		// A location removed by a save update is different from a user narrowing
		// the filter. Preserve focus in that case, as with other save changes.
		const filterChanged =
			search !== previousSearch ||
			(location === activeLocation && activeLocation !== previousLocation);
		previousSearch = search;
		previousLocation = activeLocation;
		if (location !== activeLocation) location = activeLocation;

		const eligible = new Set(visibleItems.map((row) => row.item.entityId));
		// Undo can remove the selected record entirely before the batch is pruned.
		const current = focused?.entityId ?? selection.entityId;
		const remaining = pickedIds.filter((id) => eligible.has(id));
		if (remaining.length !== pickedIds.length) {
			// A discarded batch member must never seed a later batch.
			if (
				current !== undefined &&
				pickedIds.includes(current) &&
				!eligible.has(current)
			)
				selection.choose(remaining.at(-1));
			pickedIds = remaining;
		}
		if (
			filterChanged &&
			focused &&
			(!visibleFocus || (!focused.empty && !eligible.has(focused.entityId)))
		) {
			// Explicit filtering clears an excluded selection. A save change can
			// hide the same slot temporarily, so preserve its identity for Undo.
			selection.choose(remaining.at(-1));
		}
	});
	async function perform(
		action: () => Promise<CommandResult<unknown, { message: string }>>,
		success?: string,
	) {
		if (controlsBusy) return;
		// Inline failures belong to the focus and batch that launched the
		// command. A later selection can take ownership while it is queued.
		const version = selection.version;
		const batch = pickedIds;
		busy = true;
		error = undefined;
		addError = undefined;
		try {
			const result = await action();
			if (result && Result.isFailure(result)) {
				if (selection.isCurrent(version) && pickedIds === batch)
					error = result.failure;
			}
			// Organize can leave already sorted slots looking the same. Confirm
			// completion while other storage actions keep their existing feedback.
			else if (result && success) model.showNotice(success, "success");
		} finally {
			busy = false;
			drag.clearHighlight();
		}
	}
	function select(event: MouseEvent, item: InventorySlot) {
		const previous = pickedIds;
		const previousSelected = batchSeed;
		const selectable = item.empty
			? !selectMany
			: !search.trim() || matchIds.has(item.entityId);
		// The shared controller rejects the compatibility click following a touch
		// drag before any multiselect state can toggle.
		if (!drag.click(event, item, selectable)) return;
		if (
			onlyOwnerId === undefined &&
			!item.empty &&
			(selectMany || event.ctrlKey || event.metaKey)
		) {
			pickedIds = previous.includes(item.entityId)
				? previous.filter((id) => id !== item.entityId)
				: [
						...new Set([
							...previous,
							...(previous.length || !previousSelected
								? []
								: [previousSelected]),
							item.entityId,
						]),
					];
			// The last toggled-off item no longer owns single-item feedback. Keep
			// the surviving picked item as the eventual inspector target.
			selection.choose(pickedIds.at(-1));
		} else pickedIds = [];
	}

	async function move(item: InventorySlot, source: InventoryDragSource) {
		const batch =
			pickedItems.some((row) => row.item.entityId === source.entityId) &&
			pickedItems.length > 1
				? pickedItems.map((row) => ({
						ownerId: row.owner.ownerId,
						entityId: row.item.entityId,
					}))
				: undefined;
		if (batch) {
			const owner = selection.ownerOf(item);
			if (!owner || controlsBusy) {
				drag.clearHighlight();
				return;
			}
			await perform(() => domain.transfer(batch, owner.ownerId));
		} else {
			await actions.move(item, source);
		}
	}
	async function changeType(ownerId: string, control: HTMLSelectElement) {
		const requested = control.value;
		await perform(() => domain.changeType(ownerId, requested));
		// A refused conversion publishes no revision, so the select must explicitly
		// return to the current domain value rather than keeping its attempted option.
		const current = owners.find((owner) => owner.ownerId === ownerId)?.storage
			?.typeId;
		if (control.isConnected && current) control.value = current;
	}

	// The screen supplies search and batch state. The grid owns the shared
	// layout, labels and drop targets for every numbered slot.
	const activeId = $derived(
		inspected?.entityId ??
			(selectMany && !pickedIds.length ? batchSeed : undefined),
	);
	function isDimmed(item: InventorySlotView) {
		return (
			inspected?.entityId !== item.entityId &&
			search.trim() !== "" &&
			!item.empty &&
			!matchIds.has(item.entityId)
		);
	}
</script>

<div class="storage">
	<header class="heading">
		<div>
			{#if onlyOwnerId === undefined}
				<h1>Storage</h1>
				<p>Find your supplies, wherever you put them.</p>
			{:else}
				<h2>Chest contents</h2>
			{/if}
		</div>
		<div class="heading-actions">
			<a
				class="detail-link"
				href={`#${inspectorId}`}
			>
				Selected item
			</a>
			{#if onlyOwnerId === undefined}
				<StudyButton
					type="button"
					disabled={controlsBusy || !owners.some((owner) => owner.supported)}
					onclick={() =>
						void perform(
							() =>
								domain.organizeAll(
									owners
										.filter((owner) => owner.supported)
										.map((owner) => owner.ownerId),
								),
							"Organized all supported storage.",
						)}
				>
					Organize all storage
				</StudyButton>
			{/if}
		</div>
	</header>

	<ItemMetadataStatus {model} />
	<div class="toolbar">
		<StudyField label="Search stored items">
			{#snippet children(attributes)}
				<input
					{...attributes}
					class="study-input"
					type="search"
					bind:value={search}
					oninput={() => {
						searchRequest = itemNamesRequest;
					}}
					placeholder="Item name or ID"
					onkeydown={(event) => {
						if (event.key === /* @wc-ignore */ "Escape") search = "";
					}}
				/>
			{/snippet}
		</StudyField>
		{#if onlyOwnerId === undefined}
			<StudyField
				label={locationCaption()}
				description="Item search covers all locations."
			>
				{#snippet children(attributes)}
					<select
						{...attributes}
						class="study-input"
						bind:value={location}
						disabled={!!search.trim()}
					>
						<option value="">All locations</option>
						{#each locations as [key, name] (key)}
							<option value={key}>{name}</option>
						{/each}
					</select>
				{/snippet}
			</StudyField>
		{/if}
		{#if onlyOwnerId === undefined}
			<div class="multi">
				<StudyCheckbox
					label="Select multiple items"
					bind:checked={selectMany}
				/>
			</div>
		{/if}
	</div>
	<!-- A single chest uses the same slots and item editor without the bulk
	     workflow designed for selecting items across Storage containers. -->
	{#if onlyOwnerId === undefined}
		<div
			class="bulk"
			aria-label="Bulk storage actions"
		>
			<!-- Group the count with its action so both align with the quality buttons,
             independently of the fieldset legend above that button row. -->
			<div class="selection-summary">
				<span>
					{pickedItems.length
						? pickedItems.length === 1
							? /* @wc-include */ "1 selected"
							: `${pickedItems.length} selected`
						: visibleItems.length === 1
							? /* @wc-include */ "1 visible item"
							: `${visibleItems.length} visible items`}
				</span>
				<StudyButton
					disabled={!pickedIds.length}
					type="button"
					onclick={() => {
						pickedIds = [];
						// In batch mode this clears the selection completely. Outside
						// it, keep the last item open for individual edits.
						if (selectMany) selection.choose(undefined);
					}}
				>
					Clear selection
				</StudyButton>
			</div>
			<fieldset class="quality-actions">
				<legend>
					{pickedItems.length
						? "Quality of selected eligible items"
						: "Quality of visible eligible items"}
				</legend>
				<div class="quality-buttons">
					{#each inventoryQualities as quality (quality.value)}
						<StudyButton
							type="button"
							aria-label={qualityLabel(quality.value)}
							title={qualityLabel(quality.value)}
							disabled={controlsBusy || !qualityItems.length}
							onclick={() => {
								const captured = qualityItems.map((row) => ({
									ownerId: row.owner.ownerId,
									entityId: row.item.entityId,
								}));
								void perform(() => domain.quality(captured, quality.value));
							}}
						>
							<span
								class="quality-symbol"
								aria-hidden="true"
							>
								<QualityBadge quality={quality.value} />
								{#if quality.value === 0}—{/if}
							</span>
							<span class="quality-name">{qualityLabel(quality.value)}</span>
						</StudyButton>
					{/each}
				</div>
			</fieldset>
		</div>
	{/if}
	{#if error}
		<StudyAlert
			title="Storage change unavailable"
			tone="danger"
			live="assertive"
		>
			<p>
				{inventoryFeedback(error, { items: itemNames, places: locationNames })}
			</p>
		</StudyAlert>
	{/if}
	<!-- Stable guidance keeps the chest grids in place as selection grows. -->
	<p class="hint">
		{#if onlyOwnerId === undefined}
			Drag between containers; selected groups move together. Organize keeps
			stacks separate.
		{:else}
			Organize keeps stacks separate.
		{/if}
	</p>
	<div class="workspace">
		<!-- The drag root is the scrollable chest pane, so held touch drags can
             scroll it before falling back to a parent or the document. -->
		<div
			class="containers"
			id={containersId}
			bind:this={root}
		>
			{#each shown as owner (owner.ownerId)}
				<section
					class="container"
					aria-label={owner.name}
				>
					<header>
						<div class="container-identity">
							<StudyIcon
								name="chests"
								size={32}
							/>
							<div>
								<h2 data-sentry-mask="">{owner.name}</h2>
								<small>
									{owner.location ?? locationName(undefined, locationNames)} · {owner.slots.filter(
										(item) => !item.empty,
									).length}/{owner.capacity ?? owner.slots.length} occupied
								</small>
							</div>
						</div>
						<StudyButton
							type="button"
							disabled={controlsBusy || !owner.supported}
							onclick={() =>
								void perform(
									() => domain.organize(owner.ownerId),
									`Organized ${owner.name}.`,
								)}
						>
							Organize
						</StudyButton>
					</header>
					{#if onlyOwnerId === undefined && owner.storage?.typeId}
						<label class="type">
							Container type
							<select
								value={owner.storage.typeId}
								disabled={controlsBusy || !owner.supported}
								onchange={(event) =>
									void changeType(owner.ownerId, event.currentTarget)}
							>
								{#each storageTypes as type (type.itemId)}
									<option
										value={type.itemId}
										disabled={owner.slots.filter((item) => !item.empty).length >
											type.capacity}
									>
										{storageTypeName(type, itemNames)} · {type.capacity} slots
									</option>
								{/each}
							</select>
						</label>
					{/if}
					{#if onlyOwnerId === undefined && owner.storage?.miniShippingBin}
						<StudyButton
							type="button"
							disabled={controlsBusy ||
								!owner.supported ||
								!!owner.storage.expansionReason}
							title={owner.storage.expansionReason
								? "This bin holds separate-wallet items that a Chest would not show."
								: undefined}
							onclick={() =>
								void perform(() => domain.changeType(owner.ownerId, "130"))}
						>
							Expand shipping bin to Chest
						</StudyButton>
						<p class="hint">
							Keeps its items, but they will no longer ship overnight.
						</p>
					{/if}
					{#if !owner.supported}
						<StudyAlert
							title="Container unavailable"
							tone="warning"
						>
							<p>{owner.reason && restrictionLabel(owner.reason)}</p>
						</StudyAlert>
					{:else}
						<InventoryGrid
							slots={owner.slots}
							{activeId}
							{pickedIds}
							{isDimmed}
							disabled={controlsBusy}
							{drag}
							onclick={select}
							--inventory-grid-margin-top="10px"
						/>
					{/if}
				</section>
			{:else}
				<p>
					{search.trim()
						? "No stored items match this search."
						: "No storage containers were found here."}
				</p>
			{/each}
		</div>
		<!-- Reserve the desktop inspector column before a drag begins. Selecting
             its source must not reflow the grids underneath the active pointer. -->
		<aside
			bind:this={inspector}
			aria-label="Stored item details"
			id={inspectorId}
		>
			<div class="inspector-heading">
				<span>Selected item</span>
				<a
					class="detail-link"
					href={`#${containersId}`}
				>
					Back to containers
				</a>
			</div>
			<!-- A batch owns its own controls, so it never exposes a single-item action. -->
			<InventorySlotDetails
				{model}
				selected={inspected}
				selectedOwner={selection.selectedOwner}
				{actions}
				error={inventoryFeedback(addError)}
			>
				{#snippet fallback()}
					<p class="inspector-hint">
						Select an item to edit it or an empty slot to add an item.
						{#if onlyOwnerId === undefined}
							Select multiple items to apply a quality or move them together.
						{/if}
					</p>
				{/snippet}
			</InventorySlotDetails>
		</aside>
	</div>
</div>

<style>
	/* The feature gets one desktop viewport budget. Flex gives the panes the
    remaining space after wrapped toolbars, rather than guessing their offset. */
	.storage {
		display: flex;
		flex-direction: column;
		height: calc(100dvh - 240px);
		min-height: 680px;
	}
	.storage > * {
		flex-shrink: 0;
	}

	h1 {
		font-size: 34px;
		margin: 0 0 8px;
	}
	.heading,
	.container header {
		display: flex;
		justify-content: space-between;
		align-items: start;
		gap: 12px;
	}
	.heading {
		margin-bottom: 18px;
		flex-wrap: wrap;
	}
	.heading p {
		margin: 0;
		color: #694621;
	}
	.heading-actions {
		display: flex;
		gap: 12px;
		align-items: center;
	}
	.detail-link {
		display: none;
		color: #754522;
		padding-block: 8px;
	}
	.toolbar {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
		gap: 14px;
		align-items: start;
	}
	.multi {
		padding-top: 34px;
	}
	.bulk {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 10px;
		padding: 12px 0;
		font-size: 17px;
		border-bottom: 1px solid #b98b52;
	}
	.selection-summary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}
	.selection-summary > span {
		min-width: 115px;
		color: #694621;
	}
	.quality-actions {
		border: 0;
		margin: 0 0 0 auto;
		padding: 0;
		min-width: 0;
	}
	legend {
		padding: 0;
		margin-bottom: 6px;
		font-size: 16px;
		color: #694621;
	}
	.quality-buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.quality-symbol {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 14px;
	}
	.quality-buttons :global(button) {
		font-size: 17px;
	}
	.hint {
		color: #694621;
		font-size: 16px;
		line-height: 1.3;
		min-height: 42px;
		margin: 8px 0;
	}
	/* Both panes own fixed desktop scroll areas. Selecting a different item changes
    the inspector's contents, never the chest grid's width or position. */
	.workspace {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		gap: 16px;
		align-items: start;
		flex: 1 0 360px;
		min-height: 0;
	}
	.containers {
		display: grid;
		gap: 12px;
		min-width: 0;
		height: 100%;
		overflow: auto;
		align-content: start;
		scrollbar-gutter: stable;
		padding: 2px 8px 4px 2px;
	}
	.container {
		border: 2px solid #b98b52;
		background: #fff1d2;
		padding: 12px;
		min-width: 0;
	}
	.container header {
		align-items: center;
		margin-bottom: 10px;
	}
	.container-identity {
		display: flex;
		gap: 10px;
		align-items: center;
		min-width: 0;
	}
	.container-identity > div {
		min-width: 0;
	}
	h2 {
		font-size: 21px;
		margin: 0 0 4px;
		overflow-wrap: anywhere;
	}
	small {
		font-size: 16px;
		color: #79522d;
	}
	.type {
		display: grid;
		grid-template-columns: auto minmax(0, 240px);
		align-items: center;
		gap: 10px;
		font-size: 16px;
		color: #694621;
		margin-bottom: 10px;
	}
	select {
		min-width: 0;
		max-width: 100%;
		font: inherit;
		padding: 5px 8px;
		min-height: 40px;
		color: #311304;
		border: 2px solid #b98b52;
		background: #fff2d3;
	}
	aside {
		min-width: 0;
		height: 100%;
		overflow: auto;
		scrollbar-gutter: stable;
		border: 2px solid #b98b52;
		background: #fff0d0;
		padding: 12px;
		container-type: inline-size;
	}
	.inspector-heading {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		font-size: 17px;
		color: #694621;
		border-bottom: 1px solid #be8d4d;
		padding-bottom: 10px;
		margin-bottom: 14px;
	}
	.inspector-hint {
		color: #79522d;
		margin: 0;
		line-height: 1.4;
	}
	@media (min-width: 1700px) {
		.containers {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
		}
	}
	@media (max-width: 1150px) {
		.storage {
			height: auto;
			min-height: 0;
		}
		/* Narrow screens use document scrolling and deliberate anchor navigation to
     details; selecting or dragging never forces a jump away from the chest. */
		.workspace {
			grid-template-columns: minmax(0, 1fr);
			height: auto;
			flex: none;
		}
		.containers {
			height: auto;
			overflow: visible;
			padding-right: 2px;
		}
		aside {
			height: auto;
			min-height: 260px;
			overflow: visible;
		}
		.detail-link {
			display: inline-block;
		}
		.toolbar {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
		.multi {
			grid-column: 1 / -1;
			padding-top: 0;
		}
		.quality-actions {
			margin-left: 0;
		}
	}
	@media (max-width: 600px) {
		/* Four familiar quality symbols fit one phone row. Complete action names
     remain available to assistive technology and pointer tooltips. */
		.quality-name {
			display: none;
		}
		.quality-buttons :global(button) {
			width: 44px;
			padding: 6px;
		}
		.quality-symbol :global(svg) {
			width: 18px;
			height: 18px;
		}

		h1 {
			font-size: 28px;
		}
		.toolbar {
			grid-template-columns: minmax(0, 1fr);
			gap: 10px;
		}
		.container {
			padding: 8px;
		}
		.container header {
			flex-wrap: wrap;
		}
		.type {
			grid-template-columns: minmax(0, 1fr);
			gap: 4px;
		}
	}
</style>
