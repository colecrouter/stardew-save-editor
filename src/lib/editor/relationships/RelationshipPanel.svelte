<script lang="ts">
	import { Result } from "effect";
	import { useAtomValue } from "effect-atom-svelte";

	import { getResources } from "$lib/editor/resources.svelte.ts";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import StudyField from "../../ui/kit/StudyField.svelte";
	import StudyTabs from "../../ui/kit/StudyTabs.svelte";
	import ChildrenPanel from "../family/ChildrenPanel.svelte";
	import PregnancyPanel from "../family/PregnancyPanel.svelte";
	import { createFarmerSelectionField } from "../farmers/farmer-selection.ts";
	import FarmerSelector from "../fields/FarmerSelector.svelte";
	import NumberField from "../fields/NumberField.svelte";
	import { itemMetadataResource } from "../inventory/item-metadata.ts";
	import type { EditorModel } from "../session/editor-model.ts";
	import ConfirmAction from "../workspace/ConfirmAction.svelte";
	import { type GiftTastes, giftTastesResource } from "./gift-tastes.ts";
	import GiftRecommendationRows, {
		type GiftGuidance,
	} from "./GiftRecommendationRows.svelte";
	import { giftName } from "./i18n/gifts.svelte.ts";
	import {
		relationshipError,
		relationshipRestrictions,
		villagerName,
	} from "./i18n/relationships.svelte.ts";
	import { createRelationshipDomain } from "./relationship-domain.ts";
	import { relationshipMatches } from "./relationship-gifts.ts";
	import RelationshipGifts from "./RelationshipGifts.svelte";
	import RelationshipHearts from "./RelationshipHearts.svelte";
	import VillagerPortrait from "./VillagerPortrait.svelte";
	import { Villagers } from "./Villagers.ts";

	const resources = getResources();
	const giftNames = $derived(await resources.giftNames);

	// French descriptions adapt the same wiki introductions as the English dataset.
	const descriptions = $derived(await resources.villagerDescriptions);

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
		view.current?.relationships.find(
			(farmer) => farmer.farmerId === selection.current,
		),
	);
	const domain = $derived(
		selected ? createRelationshipDomain(selected, model) : undefined,
	);
	let search = $state("");
	const savedCount = $derived(
		domain?.relationships.filter((row) => row.present).length ?? 0,
	);
	const searching = $derived(search.trim() !== "");
	const giftSearchRequest = $derived.by(() => {
		if (!searching) return undefined;
		// The list retries both catalogs together and remounts for each farmer.
		// Follow the same gift table request on retry or farmer selection.
		// Reading the retry rune registers the dependency even though its value is discarded.
		void itemMetadataResource.retries;
		void selection.current;
		return giftTastesResource.promise;
	});
	let tab = $state("friendships");
	function selectTab(value: string) {
		// Hidden panels keep their fields and drafts. End an immediate friendship
		// gesture before switching tabs, even when navigation occurs by keyboard.
		void model.edits.endActive();
		tab = value;
	}
	let pending = $state(false);
	let feedback = $state.raw<
		{ farmerId: string; failure: { readonly message: string } } | undefined
	>();
	// Alphabetical ordering is stable across point edits and Undo. Keeping the row
	// under the same pointer/focus matters more than continuously ranking friendship.
	const rows = $derived(
		(domain?.relationships ?? []).toSorted((a, b) =>
			a.name.localeCompare(b.name),
		),
	);
	// Snapshot the language of each query independently of the async taste table.
	// The current language also participates so late game names become searchable.
	let searchVillagers = $state.raw(new Set<string>());
	let searchGifts = $state.raw<ReadonlyMap<string, string>>(new Map());
	function captureSearch(query: string) {
		const needle = query.trim().toLowerCase();
		searchVillagers = new Set(
			rows
				.filter((row) => villagerName(row.name).toLowerCase().includes(needle))
				.map((row) => row.name),
		);
		// This snapshot is immutable once stored in $state.raw; avoid SvelteMap signal overhead.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- The map is never mutated after captureSearch returns.
		const labels = new Map(giftNames);
		const group = /* @wc-ignore */ "Any book";
		labels.set(group, giftName(group, giftNames));
		searchGifts = labels;
	}
	function matchingRows(tastes?: GiftTastes) {
		const needle = search.trim().toLowerCase();
		return rows.filter(
			(row) =>
				searchVillagers.has(row.name) ||
				villagerName(row.name).toLowerCase().includes(needle) ||
				relationshipMatches(
					row.name,
					search,
					tastes,
					(item) =>
						giftName(item, giftNames).toLowerCase().includes(needle) ||
						searchGifts.get(item)?.toLowerCase().includes(needle) === true,
				),
		);
	}
	async function addVillager(name: string) {
		const target = domain;
		if (!target || pending) return;
		pending = true;
		feedback = undefined;
		try {
			const result = await target.relationships
				.find((row) => row.name === name)
				?.add();
			// A late result belongs to the captured farmer. Keep errors inline
			// only while that farmer is still selected.
			if (result && Result.isSuccess(result))
				model.showNotice(
					`Added ${villagerName(name)} to relationships.`,
					"success",
				);
			else if (result && Result.isFailure(result)) {
				if (domain?.farmerId === target.farmerId)
					feedback = {
						farmerId: target.farmerId,
						failure: result.failure,
					};
				else model.showNotice(relationshipError(result.failure), "error");
			}
		} finally {
			pending = false;
		}
	}
</script>

<div class="heading">
	<div>
		<h1>Relationships</h1>
		<p class="intro">Friendship, family and familiar faces.</p>
	</div>

	{#if tab === "friendships"}
		<FarmerSelector field={farmerField} />
	{/if}
</div>

<StudyTabs
	label="Relationship views"
	bind:value={() => tab, selectTab}
	items={[
		{ value: "friendships", label: "Friendships", content: friendships },
		{
			value: "children",
			label: `Children (${view.current?.children.length ?? 0})`,
			content: children,
		},
	]}
/>

{#snippet children()}
	<ChildrenPanel {model} />
{/snippet}

{#snippet friendships()}
	{#if domain?.supported}
		<div class="toolbar">
			<p>
				{#if savedCount === 1}
					1 saved relationship
				{:else}
					{savedCount} saved relationships
				{/if}
			</p>

			<div class="search">
				<StudyField label="Search villagers or gifts">
					{#snippet children(attributes)}
						<input
							{...attributes}
							class="study-input"
							type="search"
							placeholder="Villager or loved gift"
							bind:value={search}
							oninput={(event) => captureSearch(event.currentTarget.value)}
						/>
					{/snippet}
				</StudyField>
			</div>
		</div>

		<p class="hint">
			Hearts change friendship points without changing relationship status.
		</p>

		{#if feedback?.farmerId === domain.farmerId}
			<StudyAlert
				title="Relationship change unavailable"
				tone="danger"
				live="assertive"
			>
				<p>{relationshipError(feedback.failure)}</p>
			</StudyAlert>
		{/if}

		{#key domain.farmerId}
			{#if domain.pregnancy.kind === "player"}
				<PregnancyPanel pregnancy={domain.pregnancy} />
			{/if}

			<!-- Keep one gift loader mounted across searches. Show name matches
			     immediately and wait for the table before showing an empty result. -->
			<GiftRecommendationRows>
				{#snippet children(guidance)}
					{#if giftSearchRequest}
						<ResourceView request={giftSearchRequest}>
							{#snippet loading()}
								{@render villagerRows(matchingRows(), guidance, false)}
							{/snippet}
							{#snippet ready(tastes)}
								{@render villagerRows(matchingRows(tastes), guidance)}
							{/snippet}
							{#snippet rejected()}
								<p role="status">
									Gift search is unavailable. You can still search by villager
									name.
								</p>

								{@render villagerRows(matchingRows(), guidance)}
							{/snippet}
						</ResourceView>
					{:else}
						{@render villagerRows(rows, guidance)}
					{/if}
				{/snippet}
			</GiftRecommendationRows>
		{/key}

		<small class="attribution">
			Villager descriptions adapted from <a
				href="https://stardewvalleywiki.com"
			>
				Stardew Valley Wiki
			</a>
			, licensed under
			<a href="https://creativecommons.org/licenses/by-nc-sa/3.0/">
				CC BY-NC-SA 3.0
			</a>
			.
		</small>
	{:else}
		<StudyAlert
			title="Relationships unavailable"
			tone="warning"
		>
			<p>
				{domain
					? domain.unique
						? relationshipRestrictions().dictionary
						: relationshipRestrictions().farmer
					: "No supported farmer is available."}
			</p>
		</StudyAlert>
	{/if}
{/snippet}

{#snippet villagerRows(
	shown: typeof rows,
	guidance?: GiftGuidance,
	searchSettled = true,
)}
	<div class="relationships">
		{#each shown as row (row.name)}
			{const name = $derived(villagerName(row.name))}

			<section
				class={{ missing: !row.present }}
				aria-label={`${name} relationship`}
			>
				<VillagerPortrait name={row.name} />

				<div class="identity">
					<h2>{name}</h2>

					<RelationshipHearts
						points={row.points}
						maxHearts={row.maxHearts}
						present={row.present}
					/>

					{#if row.present}
						<p class="limit">Current limit: {row.maxHearts} hearts</p>
					{:else}
						<p class="missing-label">Not in this farmer's save</p>
					{/if}
				</div>

				<div class="editor">
					<!-- Short visual labels keep the ledger compact. Native accessible
				     names still identify the villager, and field identity/operations
				     are unchanged. Missing rows explain their state once above. -->
					<div class="fields">
						<NumberField
							field={{
								...row.fields.hearts,
								label: "Hearts",
								formatError: relationshipError,
								reason:
									row.present && !row.supported
										? relationshipRestrictions().malformed
										: undefined,
							}}
							aria-label={`${name} hearts`}
						/>
						<NumberField
							field={{
								...row.fields.points,
								label: "Points",
								formatError: relationshipError,
								reason:
									row.present && !row.supported
										? relationshipRestrictions().malformed
										: undefined,
							}}
							aria-label={`${name} points`}
						/>
						<NumberField
							field={{
								...row.fields.gifts,
								label: "Gifts this week",
								formatError: relationshipError,
								reason:
									row.present && !row.supported
										? relationshipRestrictions().malformed
										: undefined,
							}}
							aria-label={`${name} gifts this week`}
						/>
					</div>
				</div>

				<!-- Gifts share the action row rather than stretching the narrow
			     identity column. About remains a separate disclosure below. -->
				<div class="row-details">
					{#if guidance}
						<RelationshipGifts
							name={row.name}
							catalog={guidance[0]}
							tastes={guidance[1]}
						/>
					{/if}

					<div class="membership">
						{#if row.present}
							<ConfirmAction
								title={`Remove ${name}?`}
								description="This removes their saved relationship, including friendship points and gift history. You can Undo this change."
								label={`Remove ${name}`}
								disabled={!row.supported || pending}
								formatError={relationshipError}
								commit={row.remove}
							/>
						{:else}
							<StudyButton
								intent="constructive"
								disabled={pending}
								onclick={() => addVillager(row.name)}
							>
								Add {name}
							</StudyButton>
						{/if}
					</div>
				</div>

				{#if Villagers.get(row.name)?.description}
					<details class="about">
						<summary>About {name}</summary>
						<p>
							{descriptions.get(row.name) ??
								Villagers.get(row.name)?.description}
						</p>
					</details>
				{/if}

				{#if domain?.pregnancy.kind === "villager" && domain.pregnancy.spouse === row.name}
					<div class="family-planning">
						<PregnancyPanel pregnancy={domain.pregnancy} />
					</div>
				{/if}
			</section>
		{:else}
			<!-- An empty name match can still become a gift match once the table arrives. -->
			{#if searchSettled}
				<StudyAlert title="No villagers match your search">
					<p>Try another name to find a relationship.</p>
				</StudyAlert>
			{/if}
		{/each}
	</div>
{/snippet}

<style>
	.heading {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 16px;
		flex-wrap: wrap;
		margin-bottom: 14px;
	}
	h1 {
		font-size: 32px;
		margin: 0;
	}
	.intro {
		color: #694621;
		margin: 8px 0 0;
	}
	.toolbar {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 8px 20px;
		flex-wrap: wrap;
		border-bottom: 2px solid #b98b52;
		padding-bottom: 10px;
	}
	.toolbar p {
		margin: 0;
		color: #694621;
	}
	.search {
		width: 300px;
		max-width: 100%;
	}
	.hint {
		color: #694621;
		font-size: 17px;
		margin: 10px 0;
	}
	.relationships {
		display: grid;
		gap: 12px;
		margin: 12px 0;
	}
	section {
		display: grid;
		grid-template-columns: 68px minmax(200px, 1fr) minmax(300px, 1.5fr);
		column-gap: 20px;
		row-gap: 8px;
		align-items: start;
		/* Card padding repeats for every villager. Keep more space between
           columns than around the edges of each record. */
		padding: 12px;
		border: 2px solid #b98b52;
		background: #fff1d2;
		min-width: 0;
	}
	section.missing {
		background: #f1ddb6;
	}
	.identity,
	.editor {
		min-width: 0;
	}
	h2 {
		font-size: 24px;
		margin: 0 0 10px;
		overflow-wrap: anywhere;
	}
	.limit,
	.missing-label {
		font-size: 16px;
		color: #795a36;
		margin: 8px 0 0;
	}
	.row-details {
		grid-column: 2 / -1;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px 20px;
		min-width: 0;
	}
	.family-planning {
		grid-column: 2 / -1;
		min-width: 0;
	}
	.fields {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 14px;
	}
	.missing .fields {
		opacity: 0.6;
	}
	.membership {
		display: flex;
		justify-content: end;
		margin-left: auto;
		flex: none;
	}
	.membership :global(button) {
		font-size: 17px;
	}
	.about {
		grid-column: 2 / -1;
		font-size: 16px;
		color: var(--study-muted, #694621);
		margin: 0;
	}
	summary {
		cursor: pointer;
		min-height: 28px;
		padding: 4px 0;
	}
	summary:focus-visible {
		outline: 2px solid #754522;
		outline-offset: 2px;
	}
	.about p {
		line-height: 1.4;
		margin: 8px 0 0;
	}
	.attribution {
		font-size: 16px;
		color: #694621;
		line-height: 1.4;
	}
	@media (max-width: 1100px) {
		section {
			grid-template-columns: 68px minmax(0, 1fr);
		}
		.editor,
		.row-details,
		.about,
		.family-planning {
			grid-column: 1 / -1;
		}
	}
	@media (max-width: 380px) {
		/* Leave both destinations visible, including the child count. */
		.heading + :global(.study-kit .study-tab) {
			flex: 1 1 0;
			min-width: 0;
			padding-inline: 2px;
			font-size: 16px;
		}
	}
	@media (max-width: 480px) {
		h1 {
			font-size: 28px;
		}
		section {
			padding: 10px;
			gap: 8px;
		}
		.fields {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 8px;
		}
		.fields > :global(:last-child) {
			grid-column: 1 / -1;
		}
		.search {
			width: 100%;
		}
	}
</style>
