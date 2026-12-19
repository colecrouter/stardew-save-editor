<script lang="ts">
	import { Result } from "effect";
	import { useAtomValue } from "effect-atom-svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import StudyField from "../../ui/kit/StudyField.svelte";
	import StudyTabs from "../../ui/kit/StudyTabs.svelte";
	import { createFarmerSelectionField } from "../farmers/farmer-selection.ts";
	import FarmerSelector from "../fields/FarmerSelector.svelte";
	import NumberField from "../fields/NumberField.svelte";
	import { itemDescriptionsResource } from "../inventory/item-descriptions.ts";
	import { itemMetadataResource } from "../inventory/item-metadata.ts";
	import type { CommandResult } from "../session/command-result.ts";
	import type { EditorModel } from "../session/editor-model.ts";
	import ConfirmAction from "../workspace/ConfirmAction.svelte";
	import { createRecipeDomain } from "./recipe-domain.ts";
	import {
		type RecipePresentation,
		recipePresentation,
	} from "./recipe-presentation.ts";
	import RecipeVisual from "./RecipeVisual.svelte";

	interface Props {
		model: EditorModel;
	}
	let { model }: Props = $props();
	const view = useAtomValue(() => model.atomBindings.view);
	const selection = useAtomValue(() => model.atomBindings.selectedFarmerId);
	const farmerField = $derived(
		createFarmerSelectionField(
			view.current?.farmerChoices ?? [],
			selection.current,
			model,
		),
	);
	const selected = $derived(
		view.current?.recipes.find((owner) => owner.farmerId === selection.current),
	);
	let kind = $state<"cooking" | "crafting">("cooking");
	let helpOpen = $state(false);
	let search = $state("");
	let filter = $state("all");
	let limit = $state(24);
	const domain = $derived(
		selected ? createRecipeDomain(selected, kind, model) : undefined,
	);
	// Keep catalog order stable while editing counts. Sorting by progress would
	// move the active input after every valid keystroke and lose its focus.
	const rows = $derived(
		(domain?.rows ?? []).filter(
			(row) =>
				row.name.toLowerCase().includes(search.trim().toLowerCase()) &&
				(filter === "all" || (filter === "known" ? row.known : !row.known)),
		),
	);
	// Limit mounted field controllers and sprite nodes; search still covers the
	// complete catalog and users can reveal additional matches without changing data.
	const shown = $derived(rows.slice(0, limit));
	const targetKey = $derived(`${selection.current}:${kind}`);
	let pending = $state<string>();
	let feedback = $state<{ target: string; message: string }>();
	function chooseKind(next: string) {
		// Only a change to a supported recipe category should reset pagination.
		if ((next !== "cooking" && next !== "crafting") || next === kind) return;
		// A category switch ends the current Undo gesture before replacing its fields.
		void model.edits.endActive();
		kind = next;
		limit = 24;
	}
	async function perform(
		name: string,
		action: () => Promise<CommandResult<unknown, { message: string }>>,
	) {
		const target = targetKey;
		const key = `${target}:${name}`;
		if (pending) return;
		pending = key;
		feedback = undefined;
		try {
			const result = await action();
			// Commands retain their original farmer/category. A late rejection must not
			// appear beside a different farmer's recipe after navigation or selection.
			if (result && Result.isFailure(result) && targetKey === target)
				feedback = { target, message: result.failure.message };
		} finally {
			if (pending === key) pending = undefined;
		}
	}
</script>

<div class="heading">
	<div>
		<h1>Recipes</h1>
		<p class="subtitle">Your cookbook & crafting collection</p>
	</div>
	<FarmerSelector field={farmerField} />
</div>
<div class="categories">
	<StudyTabs
		label="Recipe category"
		bind:value={() => kind, chooseKind}
		items={[
			{ value: "cooking", label: "Cooking", content: cooking },
			{ value: "crafting", label: "Crafting", content: crafting },
		]}
	/>
</div>

<!-- Mount recipe controls only in the active panel. The help disclosure and
     browsing criteria stay in the parent so they carry across category changes. -->
{#snippet cooking()}
	{#if kind === "cooking"}
		{@render recipeContent()}
	{/if}
{/snippet}

{#snippet crafting()}
	{#if kind === "crafting"}
		{@render recipeContent()}
	{/if}
{/snippet}

{#snippet recipeContent()}
	<details
		class="progress-help"
		bind:open={helpOpen}
	>
		<summary>How recipe progress works</summary>
		<p class="intro">
			{#if kind === "cooking"}
				Learn or forget recipes separately from the number of dishes cooked.
				Forgetting a recipe keeps its cooking history, but completion credit
				also requires learning it. A zero count still counts as cooked until you
				reset its recorded entry.
			{:else}
				Crafted counts record items produced. Forgetting a recipe also clears
				its crafted count; Undo restores both.
			{/if}
		</p>
	</details>
	<div class="toolbar">
		<StudyField label="Search recipes">
			{#snippet children(attributes)}
				<input
					{...attributes}
					type="search"
					placeholder="Recipe name"
					class="study-input"
					bind:value={search}
				/>
			{/snippet}
		</StudyField>
		<StudyField label="Show recipes">
			{#snippet children(attributes)}
				<select
					{...attributes}
					class="study-input"
					bind:value={filter}
				>
					<option value="all">All recipes</option>
					<option value="known">Learned recipes</option>
					<option value="unknown">Not learned recipes</option>
				</select>
			{/snippet}
		</StudyField>
		<span role="status">{rows.length} recipes</span>
	</div>
	{#if feedback?.target === targetKey}
		<StudyAlert
			tone="danger"
			title="Recipe change unavailable"
			live="assertive"
		>
			<p>{feedback.message}</p>
		</StudyAlert>
	{/if}
	{#if domain?.supported}
		{#key targetKey}
			<div class="recipes">
				{#each shown as row (row.name)}
					<section
						class:unlearned={!row.known}
						aria-label={`${row.name} recipe`}
					>
						{#snippet summary(sprite: RecipePresentation["sprite"])}
							<div class="recipe-summary">
								<RecipeVisual {sprite} />
								<div>
									<h2>{row.name}</h2>
									<span class="known">
										{row.known ? "Learned" : "Not learned"}
									</span>
									{#if kind === "cooking" && row.hasCookedEntry}
										<span class="recorded">Recorded as cooked</span>
									{/if}
								</div>
							</div>
						{/snippet}

						<!-- Keep the recipe's controls independent of catalog artwork and
							text. Reserve description space while either request is pending. -->
						{#snippet description(text: string, scrollable = false)}
							<!-- svelte-ignore a11y_no_noninteractive_tabindex (The reserved reading area needs keyboard scrolling.) -->
							<div
								class="description"
								role="region"
								tabindex={scrollable ? 0 : undefined}
								aria-label={`${row.name} description`}
							>
								{text}
							</div>
						{/snippet}

						{#if row.qualifiedOutputId}
							{#await itemMetadataResource.promise}
								{@render summary(undefined)}
								{@render description("Loading description…")}
							{:then metadata}
								{@const presentation = recipePresentation(
									row.qualifiedOutputId,
									metadata,
								)}
								{@render summary(presentation.sprite)}

								{#if presentation.descriptionKey}
									{#await itemDescriptionsResource.promise}
										{@render description("Loading description…")}
									{:then catalog}
										{@const text = catalog.get(presentation.descriptionKey)}
										{@render description(
											text ?? "No description available.",
											!!text,
										)}
									{:catch}
										{@render description("No description available.")}
									{/await}
								{:else}
									{@render description("No description available.")}
								{/if}
							{:catch}
								{@render summary(undefined)}
								{@render description("No description available.")}
							{/await}
						{:else}
							{@render summary(undefined)}
							{@render description("No description available.")}
						{/if}
						<div class="recipe-controls">
							<!-- Presentation stays compact; the binding keeps its captured farmer,
	                             category and Undo gesture, including the full accessible recipe name. -->
							<div class="count">
								<NumberField
									field={{
										...row.fields.count,
										label: kind === "cooking" ? "Cooked" : "Crafted items",
									}}
									aria-label={row.fields.count.label}
								/>
							</div>
							<div class="actions">
								{#if row.known && kind === "crafting" && (row.count ?? 0) > 0}
									<ConfirmAction
										title={`Forget ${row.name}?`}
										description="This also clears the crafted count. Undo can restore the recipe and its count."
										label={`Forget ${row.name}`}
										triggerLabel="Forget"
										disabled={!row.supported || !!pending}
										commit={() => row.setKnown(false)}
									/>
								{:else}
									<StudyButton
										aria-label={`${row.known ? "Forget" : "Learn"} ${row.name}`}
										disabled={!row.supported || !!pending}
										onclick={() =>
											void perform(row.name, () => row.setKnown(!row.known))}
									>
										{row.known ? "Forget" : "Learn"}
									</StudyButton>
								{/if}
								{#if kind === "cooking"}
									<ConfirmAction
										title={`Reset ${row.name} cooking progress?`}
										description="Clear the recorded cooking entry. The game counts an existing entry as cooked even when its count is zero. Undo can restore it."
										label={`Reset ${row.name} count`}
										triggerLabel="Reset"
										disabled={!row.countSupported ||
											!row.hasCookedEntry ||
											!!pending}
										commit={row.reset}
									/>
								{:else}
									<StudyButton
										aria-label={`Reset ${row.name} count`}
										disabled={!row.countSupported || !row.count || !!pending}
										onclick={() => void perform(row.name, row.reset)}
									>
										Reset
									</StudyButton>
								{/if}
							</div>
						</div>
						{#if row.reason}
							<p class="reason">{row.reason}</p>
						{/if}
					</section>
				{:else}
					<StudyAlert title="No recipes match your search">
						<p>Try another name or recipe filter.</p>
					</StudyAlert>
				{/each}
			</div>
			{#if rows.length > shown.length}
				<StudyButton onclick={() => (limit += 24)}>
					Show more recipes ({rows.length - shown.length} remaining)
				</StudyButton>
			{/if}
		{/key}
	{:else}
		<StudyAlert
			title="Recipes unavailable"
			tone="warning"
		>
			<p>{domain?.reason ?? "No supported farmer is available."}</p>
		</StudyAlert>
	{/if}
{/snippet}

<style>
	.heading {
		display: flex;
		align-items: end;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}
	h1 {
		margin: 0;
	}
	.subtitle {
		color: #694621;
		margin: 8px 0 0;
	}
	.categories {
		margin-top: 20px;
	}
	.progress-help {
		color: #694621;
		font-size: 17px;
		margin-bottom: 16px;
	}
	summary {
		cursor: pointer;
		padding: 6px 0;
	}
	summary:focus-visible {
		outline: 2px solid #754522;
		outline-offset: 2px;
	}
	.intro {
		line-height: 1.4;
		max-width: 700px;
		margin: 6px 0;
	}
	.toolbar {
		display: grid;
		grid-template-columns: minmax(0, 300px) minmax(0, 220px) 1fr;
		gap: 16px;
		align-items: end;
	}
	.toolbar [role="status"] {
		font-size: 17px;
		color: #694621;
		padding-bottom: 10px;
		text-align: right;
	}
	/* Three compact catalog columns fit more recipes on wide displays. The
       fixed flavour-text area and stable keys preserve geometry during browsing. */
	.recipes {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		margin: 12px 0;
		align-items: start;
	}
	section {
		border: 1px solid #b98b52;
		background: #fff1d2;
		padding: 6px;
		min-width: 0;
		display: grid;
		gap: 4px;
	}
	section.unlearned {
		background: #f1ddb6;
	}
	.recipe-summary {
		display: flex;
		gap: 6px;
		align-items: center;
		min-height: 40px;
	}
	.recipe-summary > div {
		min-width: 0;
	}
	.recipe-summary :global(.visual) {
		width: 36px;
		height: 36px;
	}
	.recipe-summary :global(.visual > svg) {
		width: 32px;
		height: 32px;
	}
	h2 {
		font-size: 19px;
		line-height: 1.1;
		margin: 0 0 2px;
		overflow-wrap: anywhere;
	}
	.known,
	.recorded {
		font-size: 15px;
		color: #694621;
	}
	.recorded {
		color: #246f44;
		margin-left: 6px;
	}
	.description {
		height: 36px;
		overflow: auto;
		margin: 0;
		color: #79522d;
		font-size: 16px;
		line-height: 18px;
		scrollbar-width: thin;
	}
	.description:focus-visible {
		outline: 2px solid #754522;
		outline-offset: 1px;
	}
	/* Counts and actions share the bottom strip. Rejections remain inside the
    field wrapper and may expand the card rather than covering neighbouring UI. */
	.recipe-controls {
		display: grid;
		grid-template-columns: minmax(64px, 1fr) auto;
		align-items: end;
		gap: 6px;
	}
	.count {
		min-width: 0;
		max-width: 110px;
	}
	.count :global(.editor-field) {
		gap: 2px;
	}
	.count :global(label) {
		font-size: 15px;
	}
	.count :global(input) {
		min-height: 32px;
		height: 32px;
		padding: 3px 6px;
	}
	.actions {
		display: flex;
		gap: 4px;
		flex-wrap: wrap;
		align-items: center;
		justify-content: end;
	}
	.actions :global(button) {
		min-height: 32px;
		padding: 3px 8px;
		font-size: 16px;
	}
	.reason {
		font-size: 16px;
		color: #694621;
		margin: 4px 0 0;
	}
	@media (max-width: 1279px) {
		.recipes {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 700px) {
		.recipes {
			grid-template-columns: minmax(0, 1fr);
		}
		.toolbar {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
		.toolbar [role="status"] {
			grid-column: 1 / -1;
			padding: 0;
			text-align: left;
		}
	}
	@media (max-width: 480px) {
		h1 {
			font-size: 28px;
		}
		.toolbar {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (pointer: coarse) {
		.actions :global(button),
		.count :global(input) {
			min-height: 44px;
			height: 44px;
		}
	}
</style>
