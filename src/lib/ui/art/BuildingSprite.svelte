<script lang="ts">
	import { asset } from "$app/paths";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import { readBuildingSprite } from "./building-sprite.ts";
	import { buildingSpritesResource } from "./building-sprites.ts";

	interface Props {
		/** The sprite only needs these display properties from a building. */
		building?: {
			readonly name: string | undefined;
			readonly repaired?: boolean | undefined;
		};
		/** The square stays reserved while the selected building changes. */
		size?: number;
	}

	let { building, size = 64 }: Props = $props();
	const frameSize = $derived(Number.isFinite(size) && size > 0 ? size : 64);
	const sceneryUrl = `url("${asset("assets/daybg.png")}")`;
</script>

{#if building}
	<!-- Adjacent text names each building; the thumbnail is decorative. Absolute
	     source geometry keeps flex/grid layouts from shrinking or stretching it. -->
	<div
		class="wrapper"
		aria-hidden="true"
		style:--size={`${frameSize}px`}
		style:--scenery={sceneryUrl}
	>
		<div class="clip">
			<ResourceView request={buildingSpritesResource.promise}>
				{#snippet ready(catalog)}
					{const sprite = $derived(
						readBuildingSprite(catalog, building.name, building.repaired),
					)}
					{const scale = $derived(
						sprite ? frameSize / Math.max(sprite.width, sprite.height) : 1,
					)}
					{#if sprite}
						<div
							class="item"
							style:width={`${sprite.width}px`}
							style:height={`${sprite.height}px`}
							style:left={`${(frameSize - sprite.width * scale) / 2}px`}
							style:top={`${(frameSize - sprite.height * scale) / 2}px`}
							style:--scale={scale}
							style:--x={`${-sprite.x}px`}
							style:--y={`${-sprite.y}px`}
							style:--sprite={`url("${sprite.url}")`}
						></div>
					{:else}
						<span class="fallback" title="Preview unavailable">?</span>
					{/if}
				{/snippet}
				{#snippet rejected()}
					<span class="fallback" title="Preview unavailable">?</span>
				{/snippet}
			</ResourceView>
		</div>
	</div>
{/if}

<style>
	.wrapper {
		position: relative;
		flex: 0 0 var(--size);
		width: var(--size);
		height: var(--size);
		margin: 6px;
	}
	.clip {
		position: absolute;
		inset: 0;
		overflow: hidden;
		border-radius: 2px;
		background-image: var(--scenery);
		background-size: 180% auto;
		background-position: center 56%;
	}
	.wrapper::after {
		content: "";
		position: absolute;
		inset: 0;
		box-shadow:
			0 0 0 2px #8e3d04,
			0 0 0 4px #d97804,
			0 0 0 6px #5b2b29;
		border-radius: 2px;
		pointer-events: none;
	}
	.item {
		position: absolute;
		background-image: var(--sprite);
		background-position: var(--x) var(--y);
		background-repeat: no-repeat;
		image-rendering: pixelated;
		transform: scale(var(--scale));
		transform-origin: top left;
	}
	.fallback {
		display: grid;
		place-items: center;
		width: 100%;
		height: 100%;
		color: #5b2b29;
		font-size: 28px;
		background: #f5dda8;
	}
</style>
