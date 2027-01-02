<script lang="ts">
	import { Result } from "effect";

	import { getResources } from "$lib/editor/resources.svelte.ts";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import BuildingSprite from "../../ui/art/BuildingSprite.svelte";
	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import StudyTooltip from "../../ui/kit/StudyTooltip.svelte";
	import CheckboxField from "../fields/CheckboxField.svelte";

	import "../../ui/kit/styles.css";
	import FarmerSelector from "../fields/FarmerSelector.svelte";
	import type { ImmediateField } from "../fields/immediate-field.ts";
	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import { itemConstructionResource } from "../inventory/item-construction.svelte.ts";
	import { itemDescriptionKey } from "../inventory/item-description-key.ts";
	import {
		type ItemMetadata,
		itemMetadataResource,
	} from "../inventory/item-metadata.ts";
	import { trackPanelDraft } from "../session/panel-context.ts";
	import { locationName } from "../storage/i18n/labels.svelte.ts";
	import type { UnplacedItem } from "./animal-buildings.ts";
	import {
		animalOptions,
		defaultAnimalName,
		upgradeTiers,
	} from "./animalBuildingData.ts";
	import AnimalCard from "./AnimalCard.svelte";
	import { buildingConstructionCost } from "./building-costs.ts";
	import type { BuildingDomain } from "./building-domain.ts";
	import {
		type BuildingGuidance,
		buildingGuidanceResource,
	} from "./building-guidance.ts";
	import { farmAnimalsResource } from "./farm-animals.ts";
	import {
		buildingError,
		buildingReason,
	} from "./i18n/building-errors.svelte.ts";
	import { describeUnplaced } from "./i18n/building-labels.svelte.ts";

	const resources = getResources();

	const {
		buildingLabel,
		buildingName,
		buildingDescription,
		animalType: typeLabel,
	} = $derived(await resources.buildingLabels);

	const itemNames = $derived(await resources.itemNames);
	const locationNames = $derived(await resources.locationNames);

	let {
		building,
		onnotice,
		ownerField,
		ownerId,
		takenNames,
	}: {
		building: BuildingDomain;
		onnotice: (message: string) => void;
		ownerField: ImmediateField<string>;
		// Selection may be cleared while this keyed building remains mounted.
		ownerId?: string | undefined;
		takenNames: readonly string[];
	} = $props();
	// These drafts coordinate consequences rather than delaying ordinary field edits.
	// Parent keys this component by building ID, so its pending targets never drift.
	let adoptionOpen = $state(false);
	let target = $state("");
	let animalType = $state("");
	let appliedAnimalType = $state("");
	let name = $state<string | undefined>();
	let busy = $state(false);
	// Typed or selected changes are local until the form is submitted.
	trackPanelDraft(
		() =>
			(target !== "" && target !== building.name) ||
			animalType !== appliedAnimalType ||
			name !== undefined,
	);
	// Keep rejected commands and placement facts intact for live translation.
	let error = $state.raw<unknown>();
	const title = $derived(buildingLabel(building));
	let notices = $state.raw<UnplacedItem[]>([]);
	const tier = $derived(target || building.name);
	const selectedTier = $derived(
		building.tiers.find((row) => row.name === tier),
	);
	// Downgrades and tiers with no interior additions can apply immediately.
	const needsDefaults = $derived(
		selectedTier?.needsItemConstruction === true && !selectedTier.reason,
	);

	async function upgrade(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !selectedTier || selectedTier.reason || tier === building.name)
			return;
		busy = true;
		error = undefined;
		notices = [];
		try {
			const upgradeTier = tier;
			const result = await building.upgrade(upgradeTier);
			if (result && Result.isFailure(result)) error = result.failure;
			if (result && Result.isSuccess(result)) {
				// Keep placement details inline and confirm the committed tier separately.
				notices = result.success;
				onnotice(`Upgraded to ${buildingName(upgradeTier)}.`);
				target = "";
			}
		} finally {
			busy = false;
		}
	}
	async function adopt(event: SubmitEvent, type: string, proposedName: string) {
		event.preventDefault();
		if (busy || type === "" || !ownerId) return;
		busy = true;
		error = undefined;
		notices = [];
		try {
			const result = await building.adopt(type, proposedName, ownerId);
			if (result && Result.isFailure(result)) error = result.failure;
			if (result && Result.isSuccess(result)) {
				// Keep the chosen species available for another adoption, with
				// no unapplied changes until the user changes the form again.
				appliedAnimalType = animalType;
				onnotice(`Adopted ${proposedName.trim()}.`);
				name = undefined;
			}
		} finally {
			busy = false;
		}
	}
</script>

<section aria-label={`${title} details`}>
	<header>
		<div class="identity">
			<BuildingSprite
				{building}
				size={96}
			/>
			<div>
				<h2>{title}</h2>
				<p class="location">
					{locationName(building.location, locationNames)}
				</p>
				{#if building.animalHouse}
					<p class="capacity">
						{building.residents} / {building.capacity ?? "?"} residents
					</p>
					{#if building.capacity !== undefined && building.capacity > 0}
						<meter
							min="0"
							max={building.capacity}
							value={building.residents}
							aria-label="Building occupancy"
						></meter>
					{/if}
					{#if building.outside}
						<p class="outside">
							{building.outside} outside · included in capacity
						</p>
					{/if}
				{/if}
			</div>
		</div>
	</header>
	<!-- Reference information loads independently of saved fields, tiers and
	     residents. Material names and counts stay visible if artwork is missing. -->
	<ResourceView request={buildingGuidanceResource.promise}>
		{#snippet loading()}
			<p role="status">Loading building guidance…</p>
		{/snippet}
		{#snippet ready(guides)}
			{const guidance = $derived(guides.get(building.name))}

			{#if guidance?.description}
				<p class="description">
					{buildingDescription(building.name, guidance.description)}
				</p>
			{/if}

			{#if guidance && (guidance.buildCost || guidance.buildMaterials.length)}
				<aside
					class="construction-cost"
					aria-label="In-game construction cost"
				>
					<p>In-game construction cost</p>

					{#if guidance.buildMaterials.length}
						<ResourceView request={itemMetadataResource.promise}>
							{#snippet loading()}
								{@render materials(guidance, undefined)}

								<p role="status">Loading material illustrations…</p>
							{/snippet}
							{#snippet ready(catalog)}
								{@render materials(guidance, catalog)}
							{/snippet}
							{#snippet rejected()}
								{@render materials(guidance, undefined)}

								<StudyAlert
									tone="warning"
									live="polite"
									compact
								>
									<p>Material illustrations could not be loaded.</p>
								</StudyAlert>
							{/snippet}
						</ResourceView>
					{:else}
						{@render materials(guidance, undefined)}
					{/if}

					<p class="reference-note">
						Reference only. Editing does not spend gold or materials.
					</p>
				</aside>
			{/if}
		{/snippet}
		{#snippet rejected()}
			<StudyAlert
				tone="danger"
				live="assertive"
				compact
			>
				<p>Building guidance could not be loaded.</p>
			</StudyAlert>
		{/snippet}
	</ResourceView>
	{#if building.reason}
		<StudyAlert
			title="Read-only building"
			tone="warning"
		>
			<p>{buildingReason(building.reason, buildingName)}</p>
		</StudyAlert>
	{/if}
	{#if building.construction || building.upgrading}
		<StudyAlert
			title={building.construction
				? "Under construction"
				: "Upgrade in progress"}
		>
			<p>Some building actions are unavailable until construction finishes.</p>
		</StudyAlert>
	{/if}
	{#if error}
		<StudyAlert
			title="Change unavailable"
			tone="danger"
			live="assertive"
		>
			<p>{buildingError(error, buildingName)}</p>
		</StudyAlert>
	{/if}
	<!-- Report positions identify occurrences: separate failures may have identical text. -->
	{#each notices as notice, index (index)}
		<StudyAlert
			title="Interior change needs attention"
			tone="warning"
			live="polite"
		>
			<p>{describeUnplaced(notice, itemNames)}</p>
		</StudyAlert>
	{/each}
	{#if building.repaired !== undefined}
		<CheckboxField field={building.repair} />
	{/if}
	{#if building.tiers.length > 1}
		<form
			onsubmit={upgrade}
			class="tier study-theme"
		>
			<label>
				Building tier
				<select
					class="study-input"
					value={tier}
					onchange={(event) => {
						target = event.currentTarget.value;
					}}
					disabled={busy}
				>
					{#each building.tiers as row (row.name)}
						<!-- Keep the canonical building type as the option value so upgrades
						     and tier matching keep working when the visible label is translated. -->
						<option
							value={row.name}
							disabled={!!row.reason}
							title={buildingReason(row.reason, buildingName)}
						>
							{buildingName(row.name)}
						</option>
					{/each}
				</select>
			</label>
			{#snippet applyTier(defaultsMessage: string | undefined)}
				<StudyButton
					type="submit"
					intent="constructive"
					disabled={busy ||
						!!defaultsMessage ||
						!selectedTier ||
						!!selectedTier.reason ||
						tier === building.name}
				>
					Apply tier
				</StudyButton>

				{#if defaultsMessage}
					<p role="status">{defaultsMessage}</p>
				{/if}
			{/snippet}

			<!-- The selector and other building fields stay available while
				only the selected tier's Apply action waits for defaults. -->
			{#if needsDefaults}
				<ResourceView request={itemConstructionResource.indoorItemsPromise}>
					{#snippet loading()}
						{@render applyTier("Loading building item defaults…")}
					{/snippet}
					{#snippet ready()}
						{@render applyTier(undefined)}
					{/snippet}
					{#snippet rejected()}
						{@render applyTier("Could not load building item defaults.")}
					{/snippet}
				</ResourceView>
			{:else}
				{@render applyTier(undefined)}
			{/if}
			<details class="tier-note">
				<summary>What changes with a tier?</summary>

				<StudyAlert
					title="Changing tiers"
					landmark
				>
					Tier changes update the interior, capacity and progression together.
					Items that cannot move back during a downgrade are retained.
				</StudyAlert>
			</details>
			{#if selectedTier?.reason}
				<p role="status">{buildingReason(selectedTier.reason, buildingName)}</p>
			{/if}
		</form>
	{/if}
	{#if building.animalHouse}
		<div class="section-title">
			<h3>Residents</h3>
			<span>{building.animals.length} listed here</span>
		</div>
		{#if !building.animals.length}
			<p>No animals live here yet.</p>
		{/if}
		<!-- Adoption is an explicit consequence draft, disclosed separately from
		     the resident fields. Opening this form creates no saved animal. -->
		<details
			class="adoption"
			bind:open={adoptionOpen}
		>
			<summary>Adopt an animal</summary>

			{#if adoptionOpen}
				<ResourceView request={farmAnimalsResource.promise}>
					{#snippet loading()}
						<p role="status">Loading animal types…</p>
					{/snippet}
					{#snippet ready(catalog)}
						{const options = $derived(
							animalOptions(
								upgradeTiers(building.name),
								building.name,
								catalog,
							),
						)}
						{const option = $derived(
							options.find((row) => row.type === animalType) ??
								options.find((row) => row.allowed),
						)}
						{const proposedName = $derived(
							name ??
								defaultAnimalName(
									option ? typeLabel(option.type) : "Animal",
									new Set(takenNames),
								),
						)}

						<form
							class="study-theme"
							onsubmit={(event) =>
								adopt(event, option?.type ?? "", proposedName)}
							aria-label="Adopt an animal"
						>
							<p>
								Choose a resident to move into this home. New animals start
								inside, happy and fed; no gold is deducted.
							</p>
							{#if building.adoptionReason}
								<p role="status">
									{buildingReason(building.adoptionReason, buildingName)}
								</p>
							{/if}
							<div class="adoption-fields">
								<label>
									Animal type
									<select
										class="study-input"
										value={option?.type ?? ""}
										onchange={(event) => {
											animalType = event.currentTarget.value;
											name = undefined;
										}}
										disabled={busy || !!building.adoptionReason}
									>
										{#each options as row (row.type)}
											<option
												value={row.type}
												disabled={!row.allowed}
											>
												{row.reason
													? `${typeLabel(row.type)} · ${buildingReason(row.reason, buildingName)}`
													: typeLabel(row.type)}
											</option>
										{/each}
									</select>
								</label>
								<label>
									New animal name
									<input
										class="study-input"
										value={proposedName}
										oninput={(event) => {
											name = event.currentTarget.value;
										}}
										disabled={busy || !!building.adoptionReason}
										data-sentry-mask=""
									/>
								</label>
								<FarmerSelector field={ownerField} />
							</div>
							{#if !options.length}
								<p>This building has no known compatible animal types.</p>
							{/if}
							<StudyButton
								type="submit"
								intent="constructive"
								variant="filled"
								disabled={busy ||
									!!building.adoptionReason ||
									!option?.allowed ||
									!ownerId ||
									!proposedName.trim()}
							>
								Adopt animal
							</StudyButton>
						</form>
					{/snippet}
					{#snippet rejected()}
						<StudyAlert
							tone="danger"
							live="assertive"
							compact
						>
							<p>Animal types could not be loaded.</p>
						</StudyAlert>
					{/snippet}
				</ResourceView>
			{/if}
		</details>
		<div class="animals">
			{#each building.animals as animal (animal.id)}
				<AnimalCard {animal} />
			{/each}
		</div>
	{/if}
</section>

{#snippet materials(
	guidance: BuildingGuidance,
	catalog: ItemMetadata | undefined,
)}
	{const cost = $derived(buildingConstructionCost(guidance, catalog))}
	<div class="materials">
		{#if cost.gold}
			<span>{cost.gold.toLocaleString()}g</span>
		{/if}

		{#each cost.materials as material (material.name)}
			<!-- Keep a readable fallback while metadata is pending or unavailable.
			     The item ID distinguishes materials sharing a display name. -->
			{const data = $derived(catalog?.byName.get(material.name))}
			{const label = $derived(
				(data && itemNames[itemDescriptionKey(data)]) ?? material.name,
			)}

			<StudyTooltip
				informative
				text={label}
				aria-label={`${material.amount.toLocaleString()} ${label}`}
				class="material"
			>
				{#if material.visual}
					<BackpackItemVisual visual={material.visual} />
				{:else}
					<span>{label}</span>
				{/if}

				<span>{material.amount.toLocaleString()}</span>
			</StudyTooltip>
		{/each}
	</div>
{/snippet}

<style>
	.construction-cost {
		margin: 0.7rem 0;
	}
	.construction-cost p {
		margin: 0 0 0.3rem;
	}
	.materials {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.materials :global(.material) {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.15rem 0.3rem;
		border: 2px solid var(--study-rule, #b98b52);
		background: var(--study-paper-light, #fff2cf);
	}
	.construction-cost .reference-note {
		font-size: 17px;
		line-height: 1.35;
		color: var(--study-muted, #795a36);
		border-left: 3px solid var(--study-rule, #b98b52);
		padding: 0.3rem 0.6rem;
		margin: 0.6rem 0 0;
	}
	section {
		min-width: 0;
	}
	header {
		margin-bottom: 24px;
		padding: 20px;
		background: #f7e3ba;
		border: 2px solid #b98b52;
	}
	.identity {
		display: flex;
		align-items: center;
		gap: 28px;
		min-width: 0;
	}
	.identity > div {
		min-width: 0;
	}
	h2 {
		font-size: 32px;
		margin: 0 0 6px;
		overflow-wrap: anywhere;
	}
	h3 {
		margin: 0;
		font-size: 24px;
	}
	.location {
		margin: 0 0 14px;
		color: #795a36;
	}
	.capacity {
		margin: 0 0 6px;
		font-size: 20px;
	}
	.outside {
		margin: 6px 0 0;
		color: #694621;
		font-size: 16px;
	}
	meter {
		width: 180px;
		max-width: 100%;
		height: 12px;
		display: block;
		accent-color: #648146;
	}
	label {
		display: grid;
		gap: 6px;
		min-width: 0;
	}
	.tier {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: end;
		gap: 12px;
		margin: 22px 0 28px;
	}
	.tier-note,
	.tier > p {
		grid-column: 1 / -1;
		margin: 0;
	}
	.section-title {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		justify-content: space-between;
		align-items: baseline;
		margin-bottom: 14px;
		border-bottom: 2px solid #b98b52;
		padding-bottom: 10px;
	}
	.section-title span {
		color: #694621;
		font-size: 17px;
	}
	.animals {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
		gap: 18px;
	}
	.adoption {
		margin: 0 0 20px;
		border: 2px solid #b98b52;
		background: #f7e3ba;
	}
	summary {
		padding: 12px 16px;
		min-height: 44px;
		box-sizing: border-box;
		cursor: pointer;
		color: #486232;
	}
	summary:focus-visible {
		outline: 2px solid #311304;
		outline-offset: 2px;
	}
	.adoption form {
		padding: 0 16px 16px;
	}
	.adoption p {
		margin: 0 0 16px;
		color: #694621;
		font-size: 17px;
	}
	.adoption-fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
		gap: 16px;
		margin-bottom: 16px;
	}
	@media (max-width: 1100px) {
		.identity {
			gap: 20px;
		}
		header {
			padding: 16px;
		}
	}
	@media (max-width: 500px) {
		.identity {
			gap: 16px;
		}
		h2 {
			font-size: 26px;
		}
		.tier {
			grid-template-columns: minmax(0, 1fr);
		}
		header {
			padding: 12px;
		}
	}
</style>
