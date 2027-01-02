<script lang="ts">
	import StudyTooltip from "../../ui/kit/StudyTooltip.svelte";
	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import type { ItemMetadata } from "../inventory/item-metadata.ts";
	import { getResources } from "../resources.svelte.ts";
	import type { GiftTastes } from "./gift-tastes.ts";
	import { giftTooltip } from "./i18n/gifts.svelte.ts";
	import { villagerName } from "./i18n/relationships.svelte.ts";
	import { relationshipGifts } from "./relationship-gifts.ts";

	const resources = getResources();
	const giftNames = $derived(await resources.giftNames);
	let {
		name,
		catalog,
		tastes,
	}: {
		name: string;
		catalog: ItemMetadata;
		tastes: GiftTastes;
	} = $props();

	const gifts = $derived(relationshipGifts(name, catalog, tastes));
</script>

<!-- Recommendations are catalog data, including for missing saved friendships.
	     Focusable tooltip triggers make the same names reachable without hovering. -->
{#if gifts.loves.length || gifts.universalLoves.length}
	<div
		class="gift-guidance"
		aria-label={`${villagerName(name)}'s loved gifts`}
	>
		{#each [{ label: "Loves:", items: gifts.loves }, { label: "Universal loves:", items: gifts.universalLoves }] as group (group.items)}
			{#if group.items.length}
				<div class="gift-group">
					<span class="label">{group.label}</span>

					<div class="icons">
						{#each group.items as gift (gift.name)}
							{const tooltip = $derived(giftTooltip(gift, giftNames))}

							<StudyTooltip
								informative
								text={tooltip}
								aria-label={tooltip}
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
		overflow-wrap: anywhere;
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
