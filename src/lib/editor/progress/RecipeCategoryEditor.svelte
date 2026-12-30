<script lang="ts">
	import { Result } from "effect";
	import { useAtomValue } from "effect-atom-svelte";

	import { activeLanguage } from "$lib/i18n/active-language.ts";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import StudyField from "../../ui/kit/StudyField.svelte";
	import NumberField from "../fields/NumberField.svelte";
	import { itemDescriptionsResource } from "../inventory/item-descriptions.ts";
	import { itemMetadataResource } from "../inventory/item-metadata.ts";
	import type { CommandResult } from "../session/command-result.ts";
	import type { EditorModel } from "../session/editor-model.ts";
	import ConfirmAction from "../workspace/ConfirmAction.svelte";
	import {
		recipeFeedback,
		recipeMatches,
	} from "./i18n/recipe-labels.svelte.ts";
	import { createRecipeDomain } from "./recipe-domain.ts";
	import {
		type RecipePresentation,
		recipePresentation,
	} from "./recipe-presentation.ts";
	import RecipeVisual from "./RecipeVisual.svelte";

	interface Props {
		model: EditorModel;
		kind: "cooking" | "crafting";
	}
	let { model, kind }: Props = $props();
	const view = useAtomValue(() => model.atomBindings.view);
	const selection = useAtomValue(() => model.atomBindings.selectedFarmerId);
	const selected = $derived(
		view.current?.recipes.find((owner) => owner.farmerId === selection.current),
	);
	// Each category keeps its own browsing state while its tab is hidden.
	let search = $state("");
	// Retain the original matches when switching languages, even while
	// the translated item catalog is loading or has been released.
	let matches = $state.raw(new Set<string>());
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
				(matches.has(row.name) || recipeMatches(kind, row.name, search)) &&
				(filter === "all" || (filter === "known" ? row.known : !row.known)),
		),
	);
	// Limit mounted field controllers and sprite nodes; search still covers the
	// complete catalog and users can reveal additional matches without changing data.
	const shown = $derived(rows.slice(0, limit));
	const targetKey = $derived(`${selection.current}`);
	let pending = $state<string>();
	let feedback = $state.raw<{ target: string; failure: { message: string } }>();
	async function perform(
		name: string,
		verb: "learn" | "forget" | "reset",
		action: () => Promise<CommandResult<unknown, { message: string }>>,
	) {
		const target = targetKey;
		const key = `${target}:${name}`;
		if (pending) return;
		pending = key;
		feedback = undefined;
		try {
			const result = await action();
			if (!result) return;
			// Each tab owns its inline feedback for the selected farmer. Use
			// a notice for committed changes or failures after selection moves.
			if (Result.isSuccess(result))
				model.showNotice(
					verb === "learn"
						? `Learned ${name}.`
						: verb === "forget"
							? `Forgot ${name}.`
							: `Reset count for ${name}.`,
					"success",
				);
			else if (targetKey === target)
				feedback = { target, failure: result.failure };
			else model.showNotice(recipeFeedback(result.failure), "error");
		} finally {
			if (pending === key) pending = undefined;
		}
	}
</script>

<details class="progress-help">
	<summary>How recipe progress works</summary>
	<p class="intro">
		{#if kind === "cooking"}
			Learn or forget recipes separately from the number of dishes cooked.
			Forgetting a recipe keeps its cooking history, but completion credit also
			requires learning it. A zero count still counts as cooked until you reset
			its recorded entry.
		{:else}
			Crafted counts record items produced. Forgetting a recipe also clears its
			crafted count; Undo restores both.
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
				oninput={(event) => {
					const query = event.currentTarget.value;
					matches = new Set(
						(domain?.rows ?? [])
							.filter((row) => recipeMatches(kind, row.name, query))
							.map((row) => row.name),
					);
				}}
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
	<span role="status">
		{#if rows.length === 1}1 recipe{:else}{rows.length} recipes{/if}
	</span>
</div>
{#if feedback?.target === targetKey}
	<StudyAlert
		tone="danger"
		title="Recipe change unavailable"
		live="assertive"
	>
		<p>{recipeFeedback(feedback.failure)}</p>
	</StudyAlert>
{/if}
{#if domain?.supported}
	{#key targetKey}
		<div class="recipes">
			{#each shown as row (row.name)}
				<section
					class={{ unlearned: !row.known }}
					aria-label={`${row.displayName} recipe`}
				>
					{#snippet summary(sprite: RecipePresentation["sprite"])}
						<div class="recipe-summary">
							<RecipeVisual {sprite} />
							<div>
								<h2>{row.displayName}</h2>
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
							aria-label={`${row.displayName} description`}
						>
							{text}
						</div>
					{/snippet}

					{#if row.qualifiedOutputId}
						<ResourceView request={itemMetadataResource.promise}>
							{#snippet loading()}
								{@render summary(undefined)}
								{@render description("Loading description…")}
							{/snippet}
							{#snippet ready(metadata)}
								{const presentation = $derived(
									recipePresentation(row.qualifiedOutputId, metadata),
								)}
								{@render summary(presentation.sprite)}

								{const descriptionKey = $derived(presentation.descriptionKey)}
								{#if descriptionKey}
									<ResourceView
										request={itemDescriptionsResource.forLanguage(
											$activeLanguage,
										)}
									>
										{#snippet loading()}
											{@render description("Loading description…")}
										{/snippet}
										{#snippet ready(catalog)}
											{const text = $derived(catalog.get(descriptionKey))}
											{@render description(
												text ?? "No description available.",
												!!text,
											)}
										{/snippet}
										{#snippet rejected()}
											{@render description("No description available.")}
										{/snippet}
									</ResourceView>
								{:else}
									{@render description("No description available.")}
								{/if}
							{/snippet}
							{#snippet rejected()}
								{@render summary(undefined)}
								{@render description("No description available.")}
							{/snippet}
						</ResourceView>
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
									formatError={recipeFeedback}
									title={`Forget ${row.displayName}?`}
									description="This also clears the crafted count. Undo can restore the recipe and its count."
									label={`Forget ${row.displayName}`}
									triggerLabel="Forget"
									disabled={!row.supported || !!pending}
									commit={() => row.setKnown(false)}
								/>
							{:else}
								<StudyButton
									aria-label={row.known
										? `Forget ${row.displayName}`
										: `Learn ${row.displayName}`}
									disabled={!row.supported || !!pending}
									onclick={() =>
										void perform(
											row.displayName,
											row.known ? "forget" : "learn",
											() => row.setKnown(!row.known),
										)}
								>
									{row.known ? "Forget" : "Learn"}
								</StudyButton>
							{/if}
							{#if kind === "cooking"}
								<ConfirmAction
									formatError={recipeFeedback}
									title={`Reset ${row.displayName} cooking progress?`}
									description="Clear the recorded cooking entry. The game counts an existing entry as cooked even when its count is zero. Undo can restore it."
									label={`Reset ${row.displayName} count`}
									triggerLabel="Reset"
									disabled={!row.countSupported ||
										!row.hasCookedEntry ||
										!!pending}
									commit={row.reset}
								/>
							{:else}
								<StudyButton
									aria-label={`Reset ${row.displayName} count`}
									disabled={!row.countSupported || !row.count || !!pending}
									onclick={() =>
										void perform(row.displayName, "reset", row.reset)}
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

<style>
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
