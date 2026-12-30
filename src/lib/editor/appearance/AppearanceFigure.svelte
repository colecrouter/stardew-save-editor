<script lang="ts">
	import { resolveShippedAsset } from "$lib/ui/art/resolveShippedAsset.ts";

	import type { AppearancePreviewView } from "./appearance-preview.ts";

	interface Props {
		preview: AppearancePreviewView;
	}

	let { preview }: Props = $props();
	let palette = $state<readonly (readonly number[])[]>([]);

	$effect(() => {
		// A saved Content path may only resolve to an image shipped by this
		// editor. Reset the previous row before loading another farmer's palette.
		palette = [];
		const requested = preview.bootPalette;
		const url = requested && resolveShippedAsset(requested.sheet);
		if (!requested || !url || requested.row < 0) return;

		const image = new Image();
		// Require CORS for a configured asset origin so sampling cannot taint the canvas.
		image.crossOrigin = "anonymous";
		const samplePalette = () => {
			// FarmerRenderer reads groups of four from the flat pixel buffer.
			// A group can cross a scanline when the custom texture is wider.
			if (image.naturalWidth < 4 || image.naturalHeight === 0) return;
			const canvas = document.createElement("canvas");
			canvas.width = 4;
			canvas.height = 1;
			const context = canvas.getContext("2d");
			if (!context) return;
			const row = Math.min(requested.row, image.naturalHeight - 1);
			for (let shade = 0; shade < 4; shade++) {
				const pixel = row * 4 + shade;
				const x = pixel % image.naturalWidth;
				const y = Math.floor(pixel / image.naturalWidth);
				context.drawImage(image, x, y, 1, 1, shade, 0, 1, 1);
			}
			const pixels = context.getImageData(0, 0, 4, 1).data;
			palette = [0, 4, 8, 12].map((offset) =>
				Array.from(pixels.subarray(offset, offset + 4)),
			);
		};
		image.addEventListener("load", samplePalette, { once: true });
		image.src = url;

		// Keep a late image load from recoloring a different character.
		return () => {
			image.removeEventListener("load", samplePalette);
		};
	});
</script>

<!-- The stage reserves scaled layout space while crop and placement use source pixels. -->
<div class="stage">
	<div class="figure">
		{#each preview.layers as layer, index (index)}
			{const sheet = $derived(resolveShippedAsset(layer.sheet))}
			{const tint = $derived(
				(layer.paletteColumn === undefined
					? undefined
					: palette[layer.paletteColumn]) ?? layer.tint,
			)}

			{#if sheet}
				<div
					class={[layer.part, { multiply: layer.multiply === true }]}
					style:--sheet={`url("${sheet}")`}
					style:--position={`${-layer.x}px ${-layer.y}px`}
					style:width={`${layer.width}px`}
					style:height={`${layer.height}px`}
					style:left={`${layer.left + 2}px`}
					style:top={`${layer.top + 2}px`}
					style:--tint={tint
						? `rgba(${tint[0]},${tint[1]},${tint[2]},${(tint[3] ?? 255) / 255})`
						: undefined}
				></div>
			{/if}
		{/each}
	</div>
</div>

<style>
	.stage {
		width: calc(20px * var(--appearance-scale, 5));
		height: calc(36px * var(--appearance-scale, 5));
		image-rendering: pixelated;
	}
	.figure {
		position: relative;
		width: 20px;
		height: 36px;
		transform: scale(var(--appearance-scale, 5));
		transform-origin: top left;
	}
	.figure > div {
		position: absolute;
		/* A crop outside a sheet must stay transparent instead of wrapping to
		   another frame. Isolate dye blending from other layers and the mirror. */
		background: var(--sheet) var(--position) no-repeat;
		isolation: isolate;
	}
	.figure > div::after {
		content: "";
		position: absolute;
		inset: 0;
		background: var(--tint);
		-webkit-mask: var(--sheet) var(--position) no-repeat;
		mask: var(--sheet) var(--position) no-repeat;
	}
	.multiply::after {
		mix-blend-mode: multiply;
	}
</style>
