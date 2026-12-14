<script lang="ts">
	import StudyTooltip from "../../ui/kit/StudyTooltip.svelte";
	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import { itemMetadataResource } from "../inventory/item-metadata.svelte.ts";
	import { giftTastesResource } from "./gift-tastes.svelte.ts";
	import { relationshipGifts } from "./relationship-gifts.ts";

	interface Props {
		name: string;
	}
	let { name }: Props = $props();
</script>

<!-- Gift art uses a catalog snapshot; relationship search uses only gift names. -->
{#await Promise.all([itemMetadataResource.promise, giftTastesResource.promise])}
	<p role="status">Loading gift recommendations…</p>
{:then [catalog, tastes]}
	{@const gifts = relationshipGifts(name, catalog, tastes)}
	<!-- Recommendations are catalog data, including for missing saved friendships.
	     Focusable tooltip triggers make the same names reachable without hovering. -->
	{#if gifts.loves.length || gifts.universalLoves.length}
		<div
			class="gift-guidance"
			aria-label={`${name}'s loved gifts`}
		>
			{#each [{ label: "Loves", items: gifts.loves }, { label: "Universal loves", items: gifts.universalLoves }] as group (group.label)}
				{#if group.items.length}
					<div class="gift-group">
						<span class="label">{group.label}:</span>

						<div class="icons">
							{#each group.items as gift (gift.name)}
								<StudyTooltip
									informative
									text={gift.tooltip}
									aria-label={gift.tooltip}
									class="gift-icon"
								>
									<BackpackItemVisual
										visual={gift.visual}
										size={24}
									/>
								</StudyTooltip>
							{/each}
						</div>
					</div>
				{/if}
			{/each}
		</div>
	{/if}
{:catch}
	<p role="status">Gift recommendations could not be loaded.</p>
{/await}

<style>
	.gift-guidance {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px 14px;
		min-width: 0;
		font-size: 16px;
	}
	.gift-group {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px;
		min-width: 0;
	}
	.label {
		color: var(--study-muted, #815327);
		white-space: nowrap;
	}
	.icons {
		display: flex;
		flex-wrap: wrap;
		gap: 1px;
	}
	.icons :global(.gift-icon) {
		padding: 0;
		min-width: 0;
		display: grid;
		place-items: center;
	}
</style>
