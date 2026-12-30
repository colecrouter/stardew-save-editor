<script lang="ts">
	import { useAtomValue } from "effect-atom-svelte";

	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import { activeLanguage } from "../../i18n/active-language.ts";
	import { hasOwnKey } from "../../shared/unknown.ts";
	import StudyIcon from "../../ui/art/StudyIcon.svelte";
	import type { StudyIconName } from "../../ui/art/studyIcons.ts";
	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyCheckbox from "../../ui/kit/StudyCheckbox.svelte";
	import StudyField from "../../ui/kit/StudyField.svelte";
	import StudyTabs from "../../ui/kit/StudyTabs.svelte";
	import { createFarmerSelectionField } from "../farmers/farmer-selection.ts";
	import FarmerSelector from "../fields/FarmerSelector.svelte";
	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import { itemNames as itemNamesResource } from "../inventory/item-names.ts";
	import { readItemVisual } from "../inventory/item-presentation.ts";
	import ItemMetadataStatus from "../inventory/ItemMetadataStatus.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import type { ImmutableView } from "../session/immutable-view.ts";
	import EditorPanelLink from "../workspace/EditorPanelLink.svelte";
	import { achievementText as achievementTextResource } from "./achievement-text.ts";
	import AchievementIcon from "./AchievementIcon.svelte";
	import CollectionPanel from "./CollectionPanel.svelte";
	import {
		awardStatus,
		categoryLabel,
		categoryNote,
		evidenceText,
		progressLink,
		requirementLabel,
	} from "./i18n/progress.svelte.ts";
	import type { ProgressCategory, ProgressView } from "./progress-data.ts";
	import {
		concealedAchievement,
		presentProgressCategory,
	} from "./progress-spoilers.ts";
	import ProgressMeter from "./ProgressMeter.svelte";

	const itemNames = itemNamesResource.use();
	const achievementText = achievementTextResource.use();

	let {
		model,
		onsection,
	}: { model: EditorModel; onsection?: (section: string) => void } = $props();
	const itemMetadata = useAtomValue(() => model.atomBindings.itemMetadata);

	const view = useAtomValue(() => model.atomBindings.view);
	const selection = useAtomValue(() => model.atomBindings.selectedFarmerId);
	const farmerField = $derived(
		createFarmerSelectionField(
			view.current?.farmerChoices ?? [],
			selection.current,
			model,
		),
	);
	const revision = $derived(view.current?.revision);
	const selected = $derived(
		view.current?.progressCollections.find(
			(farmer) => farmer.farmerId === selection.current,
		),
	);

	const spoilerPreferenceKey = "stardew-editor:hide-progress-spoilers";
	// Only an explicit opt-out reveals spoilers. Read before creating markup;
	// absent, unrecognised or inaccessible storage keeps the safe default.
	let hideSpoilers = $state(true);
	try {
		hideSpoilers = localStorage.getItem(spoilerPreferenceKey) !== "false";
	} catch {
		// The session can still use its toggle when the preference cannot be read.
	}
	$effect(() => {
		try {
			localStorage.setItem(spoilerPreferenceKey, String(hideSpoilers));
		} catch (e) {
			// Persistence is optional; never interrupt inspection of the save.
			console.warn(/* @wc-ignore */ "Failed to persist spoiler preference.", e);
		}
	});

	let tab = $state("perfection");
	// Retain the names used when the search was entered, but always recheck
	// concealment before consulting either language's achievement text.
	let searchText = $state.raw<typeof $achievementText>({});
	let search = $state("");
	let filter = $state("all");
	// Progress opens on Perfection, so the diagnostic request starts here.
	// Keep the same request when switching tabs so disclosures stay mounted.
	const diagnostics = $derived(
		revision === undefined ? undefined : model.loadProgress(revision),
	);

	const categoryIcons = {
		shipping: "chests",
		fishing: "farm",
		friends: "relationships",
		skills: "character",
		monsters: "events",
		stardrops: "qi",
		cooking: "cooking",
		crafting: "crafting",
		obelisks: "buildings",
		clock: "buildings",
		walnuts: "tree",
	} satisfies Record<string, StudyIconName>;

	// Reuse the game's catalog-backed sprites for categories without a matching
	// section icon. These are drawing instructions, never saved item records.
	const categoryVisuals = $derived({
		fishing: readItemVisual(
			{ $type: /* @wc-ignore */ "StardewValley.Object", itemId: "145" },
			itemMetadata.current,
		),
		monsters: readItemVisual(
			{
				$type: /* @wc-ignore */ "StardewValley.Tools.MeleeWeapon",
				itemId: "0",
			},
			itemMetadata.current,
		),
		stardrops: readItemVisual(
			{ $type: /* @wc-ignore */ "StardewValley.Object", itemId: "434" },
			itemMetadata.current,
		),
		walnuts: readItemVisual(
			{ $type: /* @wc-ignore */ "StardewValley.Object", itemId: "73" },
			itemMetadata.current,
		),
	} satisfies Partial<Record<string, ReturnType<typeof readItemVisual>>>);

	function categoryMeasure(category: ImmutableView<ProgressCategory>) {
		// Keep the checklist's measure honest: skills use Farmer.Level, walnuts
		// use the found counter, and historical Stardrop completion is not seven
		// invented source flags. Other rows show verified requirement membership.
		if (category.id === "skills")
			return {
				value: category.lower * 25,
				possible: category.upper * 25,
				max: 25,
				text:
					category.lower === category.upper
						? `${Math.round(category.lower * 25)} / 25 farmer level`
						: "Farmer level uncertain",
			};
		if (category.id === "walnuts")
			return {
				value: category.requirements[0]?.value ?? 0,
				possible: category.upper * 130,
				max: 130,
				text: `${category.requirements[0]?.value ?? "Unknown"} / 130 found`,
			};
		if (category.id === "stardrops" && category.note && category.lower === 1)
			return { value: 1, possible: 1, max: 1, text: "Completion recorded" };
		return {
			value: category.completed,
			possible: category.completed + category.unknown,
			max: category.total,
			text: `${category.completed} / ${category.total} complete`,
		};
	}
	// Round downward so a near-complete score cannot display as 100%. Bounds
	// remain distinct when uncertainty exists even if their formatted text matches.
	const percent = (value: number) =>
		(Math.floor(value * 100) / 100).toLocaleString($activeLanguage, {
			maximumFractionDigits: 2,
		});
</script>

<div class="heading">
	<div>
		<h1>Progress</h1>
	</div>

	<FarmerSelector field={farmerField} />
</div>

<div class="progress-tabs">
	<StudyTabs
		label="Progress views"
		bind:value={tab}
		items={[
			{ value: "perfection", label: "Perfection", content: perfection },
			{ value: "achievements", label: "Achievements", content: achievements },
			{ value: "shipments", label: "Shipping collection", content: shipments },
			{ value: "fishing", label: "Fishing", content: fishing },
		]}
	/>
</div>

{#snippet shipments()}
	<CollectionPanel
		{model}
		farmer={selected}
		kind="shipping"
	/>
{/snippet}

{#snippet fishing()}
	<CollectionPanel
		{model}
		farmer={selected}
		kind="fishing"
	/>
{/snippet}

{#snippet spoilerToggle()}
	<StudyCheckbox
		label="Hide spoilers"
		bind:checked={hideSpoilers}
	/>
{/snippet}

{#snippet perfection()}
	<div class="perfection-toolbar">
		{@render spoilerToggle()}
	</div>

	{#if diagnostics}
		<ResourceView request={diagnostics}>
			{#snippet loading()}
				<p role="status">Loading Perfection requirements…</p>
			{/snippet}
			{#snippet ready(progress)}
				{@render perfectionDetails(progress)}
			{/snippet}
			{#snippet rejected()}
				<StudyAlert
					tone="danger"
					live="assertive"
					compact
				>
					<p>Perfection requirements could not be loaded.</p>
				</StudyAlert>
			{/snippet}
		</ResourceView>
	{/if}
{/snippet}

{#snippet perfectionDetails(progress: ImmutableView<ProgressView>)}
	{const farmer = $derived(
		progress.farmers.find((row) => row.farmerId === selection.current),
	)}
	{const categories = $derived([
		...(farmer?.categories ?? []),
		...progress.shared,
	])}

	<section
		aria-label="Farm Perfection score"
		class="score"
	>
		<div class="score-heading">
			<div>
				<h2>Farm Perfection</h2>
			</div>

			<p class="total study-display-font">
				{percent(progress.lower)}%{progress.lower !== progress.upper
					? `–${percent(progress.upper)}%`
					: ""}
			</p>
		</div>

		<ProgressMeter
			label="Farm Perfection"
			value={progress.lower}
			possible={progress.upper}
			max={100}
			valueText={progress.lower === progress.upper
				? `${percent(progress.lower)}% complete`
				: `${percent(progress.lower)}% to ${percent(progress.upper)}%; some progress is uncertain`}
		/>

		<div class="score-footer">
			<span>
				{hideSpoilers ? "Additional score credit" : "Perfection waivers"}: {progress.waivers ??
					"Unable to determine"}
			</span>

			<span>
				{progress.lower === progress.upper
					? /* @wc-include */ "100% goal"
					: "Hatched progress is uncertain"}
			</span>
		</div>

		<details class="guide">
			<summary>How the farm score is calculated</summary>

			<p>
				Each category uses the best result from one customized farmer. Partial
				lists are not combined across players. Some categories are shared.
				Additional score credit contributes percentage points, up to 100%.
			</p>

			<ul class="contributions">
				{#each progress.leaders as leader (leader.category.id)}
					<li>
						<span>
							{categoryLabel(
								presentProgressCategory(leader.category, hideSpoilers),
							)} · {leader.farmer ??
								/* @wc-context: Progress shared by all farmers */ "Shared"}
						</span>

						<span>
							{percent(leader.category.lower * leader.category.weight)} / {leader
								.category.weight} points{leader.category.lower !==
							leader.category.upper
								? /* @wc-include */ " (uncertain)"
								: ""}
						</span>
					</li>
				{/each}
			</ul>
		</details>
	</section>

	<div class="checklist-heading">
		<h2>Requirements for {farmer?.name ?? "the selected farmer"}</h2>

		<p class="muted">Open a category to see what remains.</p>
	</div>

	<!-- Native disclosures retain their open state across edits and tab changes.
	     Counts stay in the summary, so the whole checklist can be scanned closed. -->
	<div class="categories">
		<ItemMetadataStatus {model} />
		{#each categories as originalCategory (originalCategory.id)}
			{const category = $derived(
				presentProgressCategory(originalCategory, hideSpoilers),
			)}
			{const measure = $derived(categoryMeasure(category))}
			{const complete = $derived(category.lower === 1 && category.upper === 1)}
			{const concealed = $derived(category.concealed)}
			<!-- These maps intentionally cover different subsets of category IDs.
			     Guard each lookup so unknown IDs and concealed milestones use fallbacks. -->
			{const visual = $derived(
				!concealed && hasOwnKey(categoryVisuals, category.id)
					? categoryVisuals[category.id]
					: undefined,
			)}
			{const icon = $derived(
				!concealed && hasOwnKey(categoryIcons, category.id)
					? categoryIcons[category.id]
					: "review",
			)}
			<section
				aria-label={`${categoryLabel(category)} requirements`}
				class={["category", { complete }]}
			>
				<details>
					<summary class="category-summary">
						<span class="category-icon">
							{#if visual}
								<BackpackItemVisual
									{visual}
									size={30}
								/>
							{:else}
								<StudyIcon
									name={icon}
									size={30}
								/>
							{/if}
						</span>

						<span class="category-content">
							<span
								class="category-title study-display-font"
								role="heading"
								aria-level="3"
							>
								{categoryLabel(category)}
							</span>

							<span class="category-count">
								{measure.text}{["obelisks", "clock", "walnuts"].includes(
									category.id,
								)
									? /* @wc-include */ " · Shared"
									: ""}
							</span>

							<ProgressMeter
								label={`${categoryLabel(category)} progress`}
								value={measure.value}
								possible={measure.possible}
								max={measure.max}
							/>
						</span>

						<span class="category-weight">
							{#if complete}
								<span class="complete-label">
									<StudyIcon
										name="check"
										size={16}
									/> Complete
								</span>
							{/if}

							<span>{category.weight}% of Perfection</span>
						</span>

						<span
							class="disclosure-arrow"
							aria-hidden="true"
						></span>
					</summary>

					<div class="category-details">
						{#if category.note}
							<p>{categoryNote(category)}</p>
						{/if}

						{#if category.unknown}
							<StudyAlert
								tone="warning"
								compact
							>
								<p>
									{category.unknown} requirements cannot be determined from this saved
									data.
								</p>
							</StudyAlert>
						{/if}

						<h4>Missing or uncertain requirements</h4>

						<ul class="requirements">
							{#each category.requirements.filter((row) => row.status !== "complete") as row (row.id ?? row.name)}
								<li>
									<span>{requirementLabel(category.id, row, $itemNames)}</span>

									<span class="muted">
										{row.status === "unknown"
											? "Unable to determine"
											: row.learned === false
												? "Not learned"
												: row.learned === true
													? "Learned; not yet made"
													: `${row.value ?? 0} / ${row.target ?? 1}`}
									</span>
								</li>
							{:else}
								<li>All requirements complete.</li>
							{/each}
						</ul>

						{#if category.section}
							<EditorPanelLink
								section={category.section}
								onselect={onsection}
							>
								{progressLink(category.section)}
							</EditorPanelLink>
						{/if}
					</div>
				</details>
			</section>
		{/each}
	</div>

	<details class="guide completion-guide">
		<summary>About completion credit</summary>

		<p>
			Cooking requires a learned recipe and a recorded cooking entry, even when
			its count is zero. Crafting requires a positive count; the Wedding Ring is
			excluded. Friendship uses eight hearts for romanceable villagers and ten
			for other required villagers, excluding children. Stardrops and Monster
			Slayer Hero award their Perfection contribution only when the full
			category is complete.
		</p>

		<p>
			These diagnostics use vanilla game requirements. Mod-added requirements
			and runtime conditions are not evaluated. Reading progress does not grant
			rewards or trigger endgame events.
		</p>
	</details>
{/snippet}

{#snippet achievements()}
	{#if diagnostics}
		<ResourceView request={diagnostics}>
			{#snippet loading()}
				<p role="status">Loading achievement requirements…</p>
			{/snippet}
			{#snippet ready(progress)}
				{const farmer = $derived(
					progress.farmers.find((row) => row.farmerId === selection.current),
				)}
				{@render achievementDetails(farmer?.achievements ?? [])}
			{/snippet}
			{#snippet rejected()}
				<StudyAlert
					tone="danger"
					live="assertive"
					compact
				>
					<p>Achievement requirements could not be loaded.</p>
				</StudyAlert>
			{/snippet}
		</ResourceView>
	{/if}
{/snippet}

{#snippet achievementDetails(
	achievements: ImmutableView<ProgressView["farmers"][number]["achievements"]>,
)}
	<!-- Conceal identities and requirements while preserving totals and searches. -->
	{const awards = $derived(
		achievements.filter(
			(award) =>
				(concealedAchievement(award, hideSpoilers)
					? "Hidden achievement"
					: `${award.name} ${award.description} ${$achievementText[award.id]?.name ?? ""} ${$achievementText[award.id]?.description ?? ""} ${searchText[award.id]?.name ?? ""} ${searchText[award.id]?.description ?? ""}`
				)
					.toLowerCase()
					.includes(search.trim().toLowerCase()) &&
				(filter === "all" ||
					(filter === "recorded"
						? award.recorded === true
						: award.recorded !== true)),
		),
	)}
	{const recordedCount = $derived(
		achievements.every((award) => award.recorded !== undefined)
			? achievements.filter((award) => award.recorded).length
			: undefined,
	)}

	<div class="achievement-overview">
		{#if recordedCount !== undefined}
			<p>
				<strong class="study-display-font">
					{recordedCount} / {achievements.length}
				</strong>
				recorded in this save
			</p>

			<ProgressMeter
				label="Recorded achievements"
				value={recordedCount}
				max={achievements.length}
			/>
		{:else}
			<StudyAlert
				tone="warning"
				compact
			>
				<p>Saved award status unavailable</p>
			</StudyAlert>
		{/if}

		<details class="guide">
			<summary>About achievement status</summary>

			<p>
				Recorded awards stay earned even if their current requirements change.
				Requirement progress below is evaluated separately; platform unlock
				status is not stored in this save.
			</p>
		</details>
	</div>

	<div class="filters">
		<StudyField label="Search achievements">
			{#snippet children(attributes)}
				<input
					{...attributes}
					class="study-input"
					type="search"
					placeholder="Name or requirement"
					bind:value={search}
					oninput={() => {
						searchText = $achievementText;
					}}
				/>
			{/snippet}
		</StudyField>

		<StudyField label="Show achievements">
			{#snippet children(attributes)}
				<select
					{...attributes}
					class="study-input"
					bind:value={filter}
				>
					<option value="all">All achievements</option>

					<option value="recorded">Recorded in save</option>

					<option value="remaining">Not recorded or uncertain</option>
				</select>
			{/snippet}
		</StudyField>

		<div class="spoiler-toggle">
			{@render spoilerToggle()}
		</div>
	</div>

	<p
		class="result-count"
		role="status"
	>
		{awards.length === 1 ? "One achievement" : `${awards.length} achievements`}
	</p>

	<ul class="awards">
		{#each awards as award (award.id)}
			{const concealed = $derived(concealedAchievement(award, hideSpoilers))}
			{const text = $derived(
				concealed ? award : ($achievementText[award.id] ?? award),
			)}
			<li class={{ earned: award.recorded === true }}>
				<span
					class={["award-mark", { marked: award.recorded === true }]}
					aria-hidden="true"
				>
					<AchievementIcon
						id={award.id}
						recorded={award.recorded}
						{concealed}
					/>
				</span>

				<div class="award-content">
					<div class="award-heading">
						<h3 class="study-display-font">
							{concealed ? "Hidden achievement" : text.name}
						</h3>

						<p class="award-record">
							{award.recorded === undefined
								? "Saved award status unavailable"
								: award.recorded
									? "Recorded in save"
									: "Not recorded in save"}
						</p>
					</div>

					{#if concealed}
						<p class="award-description">
							Record this award in the save, or turn off Hide spoilers to reveal
							its details.
						</p>
					{:else}
						<p class="award-description">{text.description}</p>

						<!-- Unknown requirements have no fabricated filled bar. The explicit
					     status remains distinct from the saved award shown above. -->
						{#if award.value !== undefined && award.target !== undefined && award.status !== /* @wc-ignore */ "Unable to determine"}
							<ProgressMeter
								label={`${text.name} requirements`}
								value={award.value}
								max={award.target}
							/>
						{/if}

						<p
							class={[
								"award-progress",
								{
									uncertain:
										award.status === /* @wc-ignore */ "Unable to determine",
								},
							]}
						>
							{award.value !== undefined && award.target !== undefined
								? `${Math.min(award.value, award.target).toLocaleString($activeLanguage)} / ${award.target.toLocaleString($activeLanguage)} — `
								: ""}{awardStatus(award.status)}
						</p>

						{#if award.evidence}
							<details class="guide evidence">
								<summary>How this is checked</summary>

								<p>{evidenceText(award.evidence)}</p>
							</details>
						{/if}
					{/if}
				</div>
			</li>
		{:else}
			<li class="empty-result">
				<StudyIcon
					name="review"
					size={32}
				/>

				<div>
					<h3 class="study-display-font">
						No achievements match these filters.
					</h3>

					<p class="muted">Try another name or show all achievements.</p>
				</div>
			</li>
		{/each}
	</ul>
{/snippet}

{#if !selected}
	<p>Choose a farmer with available progress data.</p>
{/if}

<div class="recipe-link">
	<span class="muted">
		Cooking and crafting progress can be changed in Recipes.
	</span>

	<EditorPanelLink
		section="recipes"
		onselect={onsection}
	>
		Edit recipes
	</EditorPanelLink>
</div>

<style>
	/* Perfection has no search filters; keep the same preference reachable in
	   a compact toolbar rather than reserving a page-wide explanatory block. */
	.perfection-toolbar {
		display: flex;
		justify-content: flex-end;
		margin-top: 1rem;
	}
	.spoiler-toggle {
		display: flex;
		align-items: center;
		min-height: 44px;
	}
	.heading,
	.score-heading,
	.score-footer,
	.award-heading,
	.recipe-link {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.heading {
		margin-bottom: 1.25rem;
	}
	h1,
	h2,
	h3,
	h4,
	p {
		margin: 0;
	}
	h2 {
		font-size: 26px;
	}
	h3,
	.category-title {
		font-size: 21px;
		line-height: 1.2;
	}
	h4 {
		font: inherit;
		margin-block: 0.75rem;
	}
	p {
		overflow-wrap: anywhere;
	}
	.muted,
	.category-count,
	.category-weight,
	.result-count {
		color: var(--study-muted);
	}
	.score {
		margin-block: 1.5rem 2rem;
		padding: 1.25rem;
		background: var(--study-paper-light);
		border: 2px solid var(--study-rule);
	}
	.score-heading {
		margin-bottom: 1rem;
	}
	.total {
		font-size: clamp(2rem, 5vw, 3rem);
		line-height: 1.1;
		font-variant-numeric: tabular-nums;
	}
	.score-footer {
		font-size: 18px;
		margin-block: 0.6rem 1rem;
	}
	.guide {
		color: var(--study-muted);
		font-size: 18px;
	}
	.guide summary {
		cursor: pointer;
		width: fit-content;
		min-height: 32px;
		padding-block: 4px;
	}
	.guide p {
		max-width: 75ch;
		margin-block: 0.5rem;
	}
	.guide summary:focus-visible,
	.category-summary:focus-visible {
		outline: 3px solid var(--study-focus);
		outline-offset: 3px;
	}
	.contributions {
		padding: 0;
		list-style: none;
	}
	.contributions li {
		display: flex;
		justify-content: space-between;
		flex-wrap: wrap;
		column-gap: 1rem;
		padding-block: 0.3rem;
		border-bottom: 1px solid var(--study-rule);
	}
	.checklist-heading {
		margin-bottom: 1rem;
	}
	.checklist-heading .muted {
		margin-top: 0.35rem;
	}
	.categories {
		border-top: 1px solid var(--study-rule);
	}
	.category {
		border-bottom: 1px solid var(--study-rule);
	}
	.category-summary {
		padding: 1rem 0.25rem;
		display: grid;
		grid-template-columns: 36px minmax(0, 1fr) auto 16px;
		align-items: center;
		gap: 1rem;
		cursor: pointer;
		list-style: none;
	}
	.category-summary::-webkit-details-marker {
		display: none;
	}
	.category-summary:hover {
		background: #fff2d340;
	}
	.category-icon {
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.category-content {
		display: grid;
		gap: 0.4rem;
		min-width: 0;
	}
	.category-title {
		color: var(--study-ink);
	}
	.category-count {
		font-size: 18px;
		font-variant-numeric: tabular-nums;
	}
	.category-weight {
		display: grid;
		gap: 0.35rem;
		text-align: right;
		font-size: 18px;
	}
	.complete-label {
		color: var(--study-success);
	}
	.disclosure-arrow {
		width: 0;
		height: 0;
		border-block: 5px solid transparent;
		border-left: 6px solid var(--study-muted);
		margin-inline: auto;
	}
	.category details[open] > summary .disclosure-arrow {
		transform: rotate(90deg);
	}
	.category-details {
		padding: 0 2rem 1.25rem 3.5rem;
	}
	.category-details > p {
		margin-block: 0.75rem;
	}
	.uncertain {
		color: var(--study-warning);
	}
	.requirements {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0 1.5rem;
		list-style: none;
		padding: 0;
		margin: 0 0 1rem;
	}
	.requirements li {
		display: grid;
		gap: 0.1rem;
		padding-block: 0.55rem;
		border-bottom: 1px solid #b98b5250;
		overflow-wrap: anywhere;
	}
	.requirements .muted {
		font-size: 18px;
	}
	.completion-guide {
		margin-block: 1rem 1.5rem;
	}
	.achievement-overview {
		padding-block: 1.5rem;
		display: grid;
		gap: 0.75rem;
		max-width: 36rem;
	}
	.achievement-overview strong {
		font-size: 1.5rem;
	}
	.filters {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(12rem, 16rem) auto;
		gap: 1rem;
		align-items: end;
	}
	.result-count {
		margin-block: 0.75rem;
		font-size: 18px;
	}
	.awards {
		list-style: none;
		padding: 0;
		margin: 0;
		border-top: 1px solid var(--study-rule);
	}
	.awards > li {
		display: grid;
		grid-template-columns: 48px minmax(0, 1fr);
		gap: 1rem;
		padding: 1.25rem 0.25rem;
		border-bottom: 1px solid var(--study-rule);
	}
	.award-mark {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 48px;
		height: 48px;
		color: var(--study-muted);
	}
	.award-mark.marked {
		color: var(--study-success);
	}
	.award-content {
		min-width: 0;
	}
	.award-heading {
		gap: 0.35rem 1rem;
		align-items: baseline;
	}
	.award-record {
		color: var(--study-muted);
		font-size: 18px;
	}
	.earned .award-record {
		color: var(--study-success);
	}
	.award-description {
		color: var(--study-muted);
		margin-block: 0.4rem 0.75rem;
	}
	.award-progress {
		margin-top: 0.4rem;
		font-size: 18px;
	}
	.evidence {
		margin-top: 0.35rem;
	}
	.recipe-link {
		border-top: 2px solid var(--study-rule);
		margin-top: 1.5rem;
		padding-top: 1rem;
		font-size: 18px;
	}
	@media (min-width: 651px) and (max-width: 1100px) {
		/* Let search retain useful width between the mobile and wide layouts. */
		.filters {
			grid-template-columns: minmax(0, 1fr) minmax(12rem, 16rem);
		}
		.spoiler-toggle {
			grid-column: 1 / -1;
		}
	}
	@media (max-width: 650px) {
		.score {
			padding: 1rem;
		}
		.score-footer {
			gap: 0.3rem;
		}
		.category-summary {
			grid-template-columns: 28px minmax(0, 1fr) 14px;
			gap: 0.65rem;
		}
		.category-weight {
			grid-column: 2;
			text-align: left;
			display: flex;
			flex-wrap: wrap;
			gap: 0.5rem;
		}
		.disclosure-arrow {
			grid-column: 3;
			grid-row: 1 / 3;
		}
		.category-details {
			padding: 0 0.5rem 1rem 2.5rem;
		}
		.requirements {
			grid-template-columns: 1fr;
		}
		.filters {
			grid-template-columns: 1fr;
		}
		.awards > li {
			gap: 0.75rem;
		}
		.award-heading {
			display: grid;
		}
	}
	@media (max-width: 600px) {
		/* Keep all four destinations visible in reading order. The longer
           shipping label can wrap without squeezing its neighbour. */
		.progress-tabs :global(.study-tabs-list) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			border: 0;
			padding: 4px;
		}
		.progress-tabs :global(.study-tab) {
			min-width: 0;
			padding: 4px;
			border-bottom: 2px solid var(--study-rule);
			font-size: 17px;
		}
		.progress-tabs :global(.study-tab[data-state="active"]) {
			border-color: var(--study-wood);
		}
		/* Recover the space around the spoiler toggle for the second tab row. */
		.heading {
			margin-bottom: 8px;
		}
		.progress-tabs :global(.study-tab-panel) {
			padding-top: 4px;
		}
		.perfection-toolbar {
			margin-top: 0;
		}
		.score {
			margin-block: 8px 16px;
			padding: 12px;
		}
		.score-heading {
			gap: 6px;
			margin-bottom: 10px;
		}
	}
</style>
