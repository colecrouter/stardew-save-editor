<script lang="ts">
	import { Combobox } from "bits-ui";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import StudyField from "../../ui/kit/StudyField.svelte";
	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import {
		type CatalogChoice,
		itemConstructionResource,
	} from "../inventory/item-construction.svelte.ts";
	import type { ChildView } from "./children-data.ts";

	let {
		hat,
		value,
		stage,
		disabled,
		onchange,
	}: {
		hat: ChildView["hat"];
		value: string;
		// Unknown saved development stages intentionally disable stage-dependent choices.
		stage?: number | undefined;
		disabled: boolean;
		onchange: (value: string, replacement?: ChildView["hat"]) => void;
	} = $props();
	let query = $state("");
	let open = $state(false);
	let input = $state<HTMLInputElement | null>(null);

	// Store only the selected draft preview. The catalog can refresh while
	// the input and its current search stay mounted.
	let replacement = $state.raw<CatalogChoice | undefined>();
	const selected = $derived(
		replacement && value === `catalog:${replacement.id}`
			? replacement
			: undefined,
	);
	const catalogPromise = $derived(
		stage === 3 ? itemConstructionResource.catalogPromise : undefined,
	);

	function select(next: string) {
		query = "";
		replacement = next.startsWith("catalog:")
			? itemConstructionResource.readyCatalog?.catalogChoices.find(
					(choice) => choice.kind === "Hat" && next === `catalog:${choice.id}`,
				)
			: undefined;
		onchange(
			next,
			replacement && {
				present: true,
				name: replacement.name,
				visual: replacement.visual,
				hideHair: replacement.hideHair === true,
			},
		);
	}
	function retry() {
		// The retry button disappears on success. Return focus to the same
		// input and reopen its existing search while replacements reload.
		itemConstructionResource.retryCatalog();
		open = true;
		input?.focus();
	}

	// Saved/empty choices participate in text filtering too, so keyboard search
	// lands on the first matching hat rather than an unrelated preservation action.
	const showKeep = $derived(
		`Keep saved hat ${hat.name}`
			.toLowerCase()
			.includes(query.trim().toLowerCase()),
	);
	const showRemove = $derived("no hat".includes(query.trim().toLowerCase()));
	const label = $derived(
		value === "remove" ? "No hat" : (selected?.name ?? hat.name),
	);
	const visual = $derived(
		value === "remove" ? undefined : (selected?.visual ?? hat.visual),
	);
</script>

<div class="hat-picker">
	<div class="hat-preview">
		{#if visual}
			<BackpackItemVisual
				{visual}
				size={48}
			/>
		{/if}

		<span>{label}</span>
	</div>

	<StudyField
		label="Hat"
		description={stage === 3
			? "Search by hat name or ID. Replacement or removal discards the saved hat item; Undo restores it."
			: "Only toddlers can equip hats. An existing hat can be kept or explicitly removed."}
	>
		{#snippet children(attributes)}
			<Combobox.Root
				type="single"
				{value}
				bind:open
				inputValue={open ? query : label}
				allowDeselect={false}
				{disabled}
				onValueChange={select}
			>
				<div class="control">
					<Combobox.Input
						{...attributes}
						class="study-input"
						bind:ref={input}
						placeholder="Hat name or ID"
						onclick={() => {
							open = true;
						}}
						oninput={(event) => {
							query = event.currentTarget.value;
							open = true;
						}}
					/>

					<Combobox.Trigger aria-label="Browse hats">&#9662;</Combobox.Trigger>
				</div>

				<Combobox.Portal>
					<Combobox.Content
						class="study-kit hat-options"
						sideOffset={4}
						align="start"
					>
						<Combobox.Viewport>
							{#if showKeep}
								<Combobox.Item
									value="keep"
									label={hat.name}
									class="hat-option"
								>
									<span>Keep saved hat &middot; {hat.name}</span>
								</Combobox.Item>
							{/if}

							{#if showRemove}
								<Combobox.Item
									value="remove"
									label="No hat"
									class="hat-option"
								>
									<span aria-hidden="true">&mdash;</span>

									<span>No hat</span>
								</Combobox.Item>
							{/if}

							{#if catalogPromise}
								{#await catalogPromise then catalog}
									{@const choices = catalog.catalogChoices.filter(
										(choice) => choice.kind === "Hat",
									)}
									{@const shown = catalog.searchCatalog(query, "Hat", choices)}
									{#each shown as choice (choice.id)}
										<Combobox.Item
											value={`catalog:${choice.id}`}
											label={choice.name}
											class="hat-option"
										>
											<BackpackItemVisual visual={choice.visual} />

											<span>
												{choice.name}
												<small>{choice.qualifiedId}</small>
											</span>
										</Combobox.Item>
									{/each}

									{#if shown.length === 0 && !showKeep && !showRemove}
										<p role="status">No hats found.</p>
									{/if}
								{:catch}
									<!-- The status below the input owns the retry action. -->
								{/await}
							{/if}
						</Combobox.Viewport>
					</Combobox.Content>
				</Combobox.Portal>
			</Combobox.Root>
		{/snippet}
	</StudyField>

	<!-- Only the choices await the catalog. Saved-hat actions, focus and
		search text remain available while it loads or retries. -->
	{#if catalogPromise}
		{#await catalogPromise}
			<p role="status">Loading hats…</p>
		{:catch}
			<StudyAlert
				tone="warning"
				live="polite"
				compact
			>
				<p>The hat catalog could not be loaded.</p>
			</StudyAlert>

			<p>If retrying fails, export any edits before reloading the editor.</p>

			<StudyButton onclick={retry}>Try again</StudyButton>
		{/await}
	{/if}
</div>

<style>
	.control {
		display: flex;
	}
	.control :global(button) {
		border: 2px solid var(--study-rule, #987746);
		background: var(--study-paper-inset, #f5dbab);
		padding: 0 14px;
	}
	:global(.hat-options) {
		z-index: 120;
		width: var(--bits-combobox-anchor-width);
		min-width: 280px;
		max-height: 320px;
		overflow-y: auto;
		border: 2px solid var(--study-rule, #987746);
		background: var(--study-paper-light, #fff1d2);
		padding: 6px;
	}
	:global(.hat-option) {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 44px;
		padding: 6px 10px;
		cursor: pointer;
	}
	:global(.hat-option[data-highlighted]) {
		background: var(--study-paper-inset, #f5dbab);
		outline: 1px solid var(--study-rule, #987746);
	}
	:global(.hat-option small) {
		display: block;
		opacity: 0.7;
	}
	.hat-picker {
		display: grid;
		gap: 14px;
		min-width: 0;
	}
	.hat-preview {
		display: flex;
		gap: 14px;
		align-items: center;
		min-height: 52px;
	}
	.hat-preview span {
		overflow-wrap: anywhere;
	}
</style>
