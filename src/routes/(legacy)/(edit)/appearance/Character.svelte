<script lang="ts">
	import { appearanceLayers } from "$lib/editor/appearance-preview.ts";
	import AppearanceFigure from "$lib/editor/ui/AppearanceFigure.svelte";
	import { Raw } from "$lib/proxies";
	import type { Farmer } from "$lib/proxies/Farmer.svelte";
	import type { ClothingProxy } from "$lib/proxies/items";
	import { Gender } from "$types/save";

	interface Props {
		player: Farmer;
	}

	let { player }: Props = $props();

	function clothing(item: ClothingProxy | undefined) {
		// Read the proxy's reactive color before its effect writes back to XML.
		return item?.[Raw] === undefined
			? null
			: {
					...item[Raw],
					indexInTileSheet: item.indexInTileSheet,
					clothesColor: item.color,
				};
	}

	// Read the active legacy equipment proxies so slot and dye changes render
	// immediately. Convert the legacy hair picker index back to the saved ID.
	const preview = $derived(
		appearanceLayers({
			// Preserve the legacy loader's female fallback for unfamiliar gender values.
			gender: player.gender === Gender.Male ? "Male" : "Female",
			skin: player.skin,
			hair: player.hairstyle >= 56 ? player.hairstyle + 44 : player.hairstyle,
			accessory: player.accessory,
			hairstyleColor: player.hairColor,
			newEyeColor: player.eyeColor,
			shirt: String(player[Raw].shirt ?? "-1"),
			pants: String(player[Raw].pants ?? "-1"),
			pantsColor: player[Raw].pantsColor,
			shoes: String(player[Raw].shoes ?? ""),
			hat: player.hat?.[Raw] ?? null,
			boots: player.boots?.[Raw] ?? null,
			shirtItem: clothing(player.shirt),
			pantsItem: clothing(player.pants),
		}),
	);
</script>

<div class="appearance" role="img" aria-label="Character appearance preview">
	<AppearanceFigure {preview} />
</div>

<style>
	.appearance {
		--appearance-scale: 2.5;
	}
</style>
