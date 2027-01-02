<script lang="ts">
	import { Result } from "effect";
	import { tick } from "svelte";

	import { getResources } from "$lib/editor/resources.svelte.ts";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import StudyDialog from "../../ui/kit/StudyDialog.svelte";
	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import { guidanceItem } from "../inventory/item-guidance.ts";
	import type { ItemMetadata } from "../inventory/item-metadata.ts";
	import { trackPanelDraft } from "../session/panel-context.ts";
	import type { CommunityBundleDomain } from "./community-domain.ts";
	import {
		BUNDLE_QUALITIES,
		canHaveQuality,
		ingredientChoices,
		ingredientObject,
		MAX_BUNDLE_ITEMS,
		MAX_GOLD,
		MAX_INGREDIENT_STACK,
	} from "./community-ingredients.ts";
	import { communityFeedback } from "./i18n/errors.svelte.ts";
	import { ingredientLabel, minimumQuality } from "./i18n/labels.svelte.ts";

	const resources = getResources();
	const itemNames = $derived(await resources.itemNames);

	interface Props {
		bundle: CommunityBundleDomain;
		catalog: ItemMetadata;
		onnotice: (message: string) => void;
		disabled?: boolean;
	}
	let { bundle, catalog, onnotice, disabled = false }: Props = $props();
	interface DraftRow {
		id: number;
		sourceIndex?: number;
		itemId: string;
		quantity: number;
		quality: number;
	}
	let open = $state(false);
	let busy = $state(false);
	let failure = $state.raw<{ readonly message: string }>();
	const error = $derived(communityFeedback(failure));
	let rows = $state<DraftRow[]>([]);
	let needed = $state(1);
	let baseline = "";
	// Compare with the snapshot taken when the editor opened. Live projection
	// changes should not turn untouched form inputs into a dirty draft.
	const draftValue = () =>
		JSON.stringify([
			needed,
			rows.map(({ sourceIndex, itemId, quantity, quality }) => [
				sourceIndex,
				itemId,
				quantity,
				quality,
			]),
		]);
	trackPanelDraft(() => open && draftValue() !== baseline);
	let adding = $state(false);
	let dragging = $state<number>();
	let dragBlocked = $state(false);
	let dropTarget = $state<number>();
	let announcement = $state("");
	const reorderHelpId = $props.id();
	const reorderKeys = /* @wc-ignore */ "ArrowUp ArrowDown";
	let search = $state("");
	let nextId = 0;
	let apply: CommunityBundleDomain["editRequirements"];
	const vault = $derived(bundle.room === 4);
	const availableIngredients = $derived.by(
		// Keep original names and IDs searchable. Count collisions after translation
		// because names that differ in English may coincide in French.
		() => {
			const choices = ingredientChoices(catalog.objects).map((row) => ({
				...row,
				label: ingredientLabel(itemNames, row.id, catalog.objects),
			}));
			// This counting map never escapes this derived evaluation.
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- Local temporary map consumed within one derived evaluation.
			const counts = new Map<string, number>();
			for (const { label } of choices)
				counts.set(label, (counts.get(label) ?? 0) + 1);
			return choices.map((row) => ({
				...row,
				label:
					(counts.get(row.label) ?? 0) > 1
						? `${row.label} (${row.id})`
						: row.label,
			}));
		},
	);
	const choices = $derived(
		availableIngredients
			.filter((row) =>
				`${row.label} ${row.name} ${row.id}`
					.toLowerCase()
					.includes(search.trim().toLowerCase()),
			)
			.slice(0, 40),
	);
	function show(value: boolean) {
		if (value) {
			// This is one coordinated transaction: browsing and cancelling the draft
			// never write the save, and later projection updates do not reset its inputs.
			rows = bundle.requirements.map((row, index) => ({
				id: index,
				sourceIndex: index,
				itemId: row.itemId,
				quantity: row.quantity,
				quality: row.quality,
			}));
			nextId = rows.length;
			needed = bundle.needed;
			baseline = draftValue();
			apply = bundle.editRequirements;
			failure = undefined;
			adding = false;
			search = "";
		}
		dragging = undefined;
		dropTarget = undefined;
		dragBlocked = false;
		announcement = "";
		open = value;
	}
	function choose(itemId: string) {
		if (rows.length >= MAX_BUNDLE_ITEMS || busy) return;
		// Adding chooses a new requirement; existing names are plain information.
		// Existing rows retain their source index, including when moved or removed.
		rows = [...rows, { id: nextId++, itemId, quantity: 1, quality: 0 }];
		adding = false;
	}
	function moveRow(id: number, destination: number) {
		const index = rows.findIndex((row) => row.id === id);
		const target = Math.max(0, Math.min(rows.length - 1, destination));
		const moving = rows[index];
		if (!moving || index === target || busy) return;
		// Move the entire draft row, not its item fields, so its donation ownership
		// and edited values follow the same requirement through the transaction.
		const reordered = rows.filter((row) => row.id !== id);
		reordered.splice(target, 0, moving);
		rows = reordered;
		announcement = `${ingredientLabel(itemNames, moving.itemId, catalog.objects)} moved to requirement ${target + 1} of ${rows.length}.`;
	}
	function reorderKey(
		event: KeyboardEvent & { currentTarget: HTMLButtonElement },
		row: DraftRow,
		index: number,
	) {
		if (
			event.key !== /* @wc-ignore */ "ArrowUp" &&
			event.key !== /* @wc-ignore */ "ArrowDown"
		)
			return;
		event.preventDefault();
		const handle = event.currentTarget;
		moveRow(
			row.id,
			index + (event.key === /* @wc-ignore */ "ArrowUp" ? -1 : 1),
		);
		// Moving a focused DOM node may reset focus in a browser. Restore the same
		// keyed handle, allowing repeated arrow moves without a keyboard detour.
		void tick().then(() => {
			if (handle.isConnected) handle.focus();
			// This continuation only restores focus; it produces no chained result.
			return undefined;
		});
	}
	function prepareDrag(event: PointerEvent) {
		// The row is the drag surface, but selecting a value or using an action
		// must remain a native control gesture rather than moving a requirement.
		dragBlocked =
			event.target instanceof Element &&
			Boolean(
				event.target.closest("input, select, textarea, button:not(.handle), a"),
			);
	}
	function startDrag(event: DragEvent, id: number) {
		if (busy || dragBlocked) {
			event.preventDefault();
			return;
		}
		dragging = id;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = "move";
			event.dataTransfer.setData("text/plain", String(id));
		}
	}
	function dragOver(event: DragEvent, id: number) {
		// Only a drag started by this draft may reorder it. External item drags
		// must not invent a new row or borrow another bundle's source identity.
		if (dragging === undefined || busy) return;
		event.preventDefault();
		dropTarget = id;
		if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
	}
	function drop(event: DragEvent, index: number) {
		if (dragging === undefined || busy) return;
		event.preventDefault();
		moveRow(dragging, index);
		dragging = undefined;
		dropTarget = undefined;
	}
	async function save() {
		if (busy) return;
		busy = true;
		failure = undefined;
		const name = bundle.name;
		try {
			const requirements = rows.map(({ id: _id, ...row }) => row);
			// The Vault stores price in quality too when that was its imported encoding.
			if (vault) {
				const prior = bundle.requirements.at(-1);
				const last = requirements.at(-1);
				if (prior && last && prior.quantity === prior.quality)
					last.quality = last.quantity;
			}
			const result = await apply(requirements, needed);
			if (!result) return;
			if (Result.isFailure(result)) failure = result.failure;
			else {
				// Successful Apply closes the dialog; confirm the saved bundle outside it.
				open = false;
				onnotice(`Updated ${name} bundle requirements.`);
			}
		} finally {
			busy = false;
		}
	}
</script>

<StudyDialog
	trigger="Edit requirements"
	size="wide"
	title={`Edit ${bundle.name} requirements`}
	description="Change what this bundle asks for. Donations stay with their existing rows; this does not spend items or gold."
	bind:open={() => open, show}
	dismissible={!busy}
	disabled={disabled || !bundle.supported}
>
	<fieldset
		class="draft study-theme"
		disabled={busy}
	>
		<legend class="sr-only">Bundle requirements</legend>

		{#if vault}
			<p>Vault bundles are bought with gold. Only the price can change.</p>

			{const price = $derived(rows.at(-1))}
			{#if price}
				<label>
					Price in gold
					<input
						class="study-input"
						type="number"
						min="1"
						max={MAX_GOLD}
						bind:value={price.quantity}
					/>
				</label>
			{/if}
		{:else}
			<p
				class="sr-only"
				id={reorderHelpId}
			>
				Drag a row to reorder, or focus its handle and press Arrow Up or Arrow
				Down.
			</p>
			<p
				class="sr-only"
				role="status"
			>
				{announcement}
			</p>
			<div class="rows">
				{#each rows as row, index (row.id)}
					{const object = $derived(
						ingredientObject(row.itemId, catalog.objects),
					)}
					<div
						class={[
							"ingredient",
							{ "drop-target": dropTarget === row.id && dragging !== row.id },
						]}
						role="group"
						draggable={!busy && !dragBlocked}
						onpointerdown={prepareDrag}
						ondragstart={(event) => startDrag(event, row.id)}
						ondragend={() => {
							dragging = undefined;
							dropTarget = undefined;
							dragBlocked = false;
						}}
						aria-label={`Requirement ${index + 1}: ${ingredientLabel(itemNames, row.itemId, catalog.objects)}`}
						ondragover={(event) => dragOver(event, row.id)}
						ondrop={(event) => drop(event, index)}
					>
						<button
							type="button"
							class="handle"
							aria-label={`Reorder requirement ${index + 1}: ${ingredientLabel(itemNames, row.itemId, catalog.objects)}`}
							aria-describedby={reorderHelpId}
							aria-keyshortcuts={reorderKeys}
							onkeydown={(event) => reorderKey(event, row, index)}
						>
							<svg
								width="10"
								height="17"
								viewBox="0 0 10 17"
								aria-hidden="true"
							>
								<path
									fill="currentColor"
									d="M0 0h3v3H0zM7 0h3v3H7zM0 7h3v3H0zM7 7h3v3H7zM0 14h3v3H0zM7 14h3v3H7z"
								/>
							</svg>
						</button>

						<div class="identity">
							<BackpackItemVisual
								visual={object
									? guidanceItem(object.name, catalog).visual
									: undefined}
							/>
							<span>
								{ingredientLabel(itemNames, row.itemId, catalog.objects)}
							</span>
						</div>

						<label class="amount">
							Quantity
							<input
								class="study-input"
								type="number"
								min="1"
								max={MAX_INGREDIENT_STACK}
								bind:value={row.quantity}
								aria-label={`Quantity for requirement ${index + 1}`}
							/>
						</label>

						<label class="quality">
							Minimum quality
							<select
								class="study-input"
								bind:value={row.quality}
								aria-label={`Minimum quality for requirement ${index + 1}`}
							>
								{#each [...BUNDLE_QUALITIES] as [quality] (quality)}
									<option
										value={quality}
										disabled={quality > 0 &&
											!canHaveQuality(row.itemId, catalog.objects)}
									>
										{minimumQuality(quality)}
									</option>
								{/each}
								{#if !BUNDLE_QUALITIES.has(row.quality)}
									<option value={row.quality}>
										Imported quality {row.quality}
									</option>
								{/if}
							</select>
						</label>

						<StudyButton
							intent="destructive"
							class="remove"
							disabled={rows.length === 1}
							aria-label={`Remove requirement ${index + 1}`}
							onclick={() => {
								rows = rows.filter((item) => item.id !== row.id);
								needed = Math.min(needed, rows.length);
							}}
						>
							Remove
						</StudyButton>
					</div>
				{/each}
			</div>

			{#if adding}
				<section
					class="picker"
					aria-label="Add a bundle requirement"
				>
					<label>
						Search items or categories
						<input
							class="study-input"
							type="search"
							placeholder="Item name, ID or category"
							bind:value={search}
						/>
					</label>

					<div class="choices">
						{#each choices as choice (choice.id)}
							{const object = $derived(
								ingredientObject(choice.id, catalog.objects),
							)}
							<button
								type="button"
								class="study-button"
								onclick={() => choose(choice.id)}
							>
								<BackpackItemVisual
									visual={object
										? guidanceItem(object.name, catalog).visual
										: undefined}
								/>
								{choice.label}
							</button>
						{/each}
					</div>

					{#if !choices.length}<p>No matching items.</p>{/if}
					<p>Showing up to 40 matches. Search to narrow the list.</p>
				</section>
			{/if}

			<div class="controls">
				<StudyButton
					disabled={rows.length >= MAX_BUNDLE_ITEMS}
					onclick={() => {
						adding = !adding;
						search = "";
					}}
				>
					Add requirement
				</StudyButton>

				<label>
					Donations needed
					<input
						class="study-input"
						type="number"
						min="1"
						max={rows.length}
						bind:value={needed}
					/>
				</label>
			</div>
		{/if}
	</fieldset>

	<StudyAlert compact>
		<p>
			An edit cannot finish or reopen the bundle. Change its donations
			separately first.
		</p>
	</StudyAlert>

	{#if error}
		<StudyAlert
			title="Requirements could not be changed"
			tone="danger"
			live="assertive"
		>
			<p>{error}</p>
		</StudyAlert>
	{/if}

	{#snippet actions(close)}
		<StudyButton
			onclick={close}
			disabled={busy}
		>
			Cancel
		</StudyButton>

		<StudyButton
			intent="constructive"
			variant="filled"
			pending={busy}
			onclick={() => void save()}
		>
			Apply requirements
		</StudyButton>
	{/snippet}
</StudyDialog>

<style>
	.draft {
		border: 0;
		padding: 0;
		min-width: 0;
	}
	.draft label {
		display: grid;
		gap: 6px;
		min-width: 0;
	}
	.rows {
		display: grid;
		gap: 12px;
	}
	.ingredient {
		cursor: grab;
		display: grid;
		grid-template-columns:
			28px minmax(120px, 2fr) minmax(70px, 1fr) minmax(100px, 1fr)
			auto;
		gap: 10px;
		align-items: end;
		border-bottom: 1px solid var(--study-border, #b98b52);
		padding-bottom: 12px;
	}
	/* Paint the drop marker inside the row so dragging cannot shift neighbours. */
	.ingredient input {
		cursor: text;
	}
	.ingredient select {
		cursor: default;
	}
	.ingredient.drop-target {
		box-shadow: inset 0 -2px 0 var(--study-accent, #4c7029);
	}
	.identity {
		display: flex;
		gap: 8px;
		align-items: center;
		min-width: 0;
		min-height: 42px;
		overflow-wrap: anywhere;
	}
	.handle {
		display: grid;
		place-items: center;
		cursor: grab;
		font: inherit;
		font-size: 24px;
		min-height: 42px;
		padding: 0;
		color: var(--study-muted, #815327);
		border: 0;
		background: transparent;
	}
	.handle:active {
		cursor: grabbing;
	}
	.handle:focus-visible {
		outline: 2px solid var(--study-border, #b98b52);
		outline-offset: 2px;
	}
	.controls {
		display: flex;
		gap: 16px;
		align-items: end;
		flex-wrap: wrap;
		margin-top: 16px;
	}
	.controls input {
		max-width: 110px;
	}
	.picker {
		border: 2px solid #b98b52;
		padding: 12px;
		margin: 16px 0;
		background: #fff5df;
	}
	.choices {
		max-height: 220px;
		overflow: auto;
		scrollbar-gutter: stable;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
		gap: 6px;
		margin-top: 10px;
	}
	.choices button {
		display: flex;
		align-items: center;
		gap: 8px;
		text-align: left;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	@media (max-width: 640px) {
		.ingredient {
			grid-template-columns: 24px minmax(0, 1fr) minmax(0, 1fr);
			gap: 8px;
		}
		.handle {
			grid-column: 1;
			grid-row: 1;
		}
		.identity {
			grid-column: 2 / -1;
			grid-row: 1;
		}
		.amount {
			grid-column: 2;
			grid-row: 2;
		}
		.quality {
			grid-column: 3;
			grid-row: 2;
		}
		.ingredient :global(.remove) {
			grid-column: 2 / -1;
			justify-self: end;
		}
	}
</style>
