<script lang="ts">
	import { Combobox } from "bits-ui";

	import { getResources } from "$lib/editor/resources.svelte.ts";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import StudyField from "../../ui/kit/StudyField.svelte";
	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import { searchCatalogChoices } from "../inventory/catalog-search.ts";
	import {
		type CatalogChoice,
		itemConstructionResource,
	} from "../inventory/item-construction.svelte.ts";
	import {
		displayItemName,
		englishItemNames,
	} from "../inventory/item-names.svelte.ts";
	import type { ChildView } from "./children-data.ts";
	import { childLabels, savedHat } from "./i18n/children.svelte.ts";

	const resources = getResources();

	const itemNames = $derived(await resources.itemNames);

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
					(choice) =>
						choice.kind === /* @wc-ignore */ "Hat" &&
						next === `catalog:${choice.id}`,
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
	const saved = $derived(savedHat(hat, itemNames));
	const keepLabel = $derived(`Keep saved hat · ${saved}`);
	const labels = $derived(childLabels());
	const showKeep = $derived(
		keepLabel.toLowerCase().includes(query.trim().toLowerCase()),
	);
	const showRemove = $derived(
		labels.noHat.toLowerCase().includes(query.trim().toLowerCase()),
	);
	const label = $derived(
		value === "remove"
			? labels.noHat
			: selected
				? displayItemName(selected, itemNames)
				: saved,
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
		label={labels.hat}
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
									label={saved}
									class="hat-option"
								>
									<span>{keepLabel}</span>
								</Combobox.Item>
							{/if}

							{#if showRemove}
								<Combobox.Item
									value="remove"
									label={labels.noHat}
									class="hat-option"
								>
									<span aria-hidden="true">&mdash;</span>

									<span>{labels.noHat}</span>
								</Combobox.Item>
							{/if}

							{#if catalogPromise}
								<ResourceView request={catalogPromise}>
									{#snippet ready(catalog)}
										{const choices = $derived(
											catalog.catalogChoices.filter(
												(choice) => choice.kind === /* @wc-ignore */ "Hat",
											),
										)}
										{const shown = $derived(
											searchCatalogChoices(
												query,
												/* @wc-ignore */ "Hat",
												choices,
												itemNames,
												resources.language,
												englishItemNames.ready,
											),
										)}
										{#each shown as choice (choice.id)}
											<Combobox.Item
												value={`catalog:${choice.id}`}
												label={displayItemName(choice, itemNames)}
												class="hat-option"
											>
												<BackpackItemVisual visual={choice.visual} />

												<span>
													{displayItemName(choice, itemNames)}
													<small>{choice.qualifiedId}</small>
												</span>
											</Combobox.Item>
										{/each}

										{#if shown.length === 0 && !showKeep && !showRemove}
											<p role="status">No hats found.</p>
										{/if}
									{/snippet}
									{#snippet rejected()}
										<!-- The status below the input owns the retry action. -->
									{/snippet}
								</ResourceView>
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
		<ResourceView request={catalogPromise}>
			{#snippet loading()}
				<p role="status">Loading hats…</p>
			{/snippet}
			{#snippet rejected()}
				<StudyAlert
					tone="warning"
					live="polite"
					compact
				>
					<p>The hat catalog could not be loaded.</p>
				</StudyAlert>

				<p>If retrying fails, export any edits before reloading the editor.</p>

				<StudyButton onclick={retry}>Try again</StudyButton>
			{/snippet}
		</ResourceView>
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
