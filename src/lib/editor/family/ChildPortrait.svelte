<script lang="ts">
	import { asset } from "$app/paths";

	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import type { ChildView } from "./children-data.ts";

	let { child }: { child: ChildView } = $props();
	let failedSource = $state<string>();
	// Use Child.reloadSprite's vanilla sheets and a representative front frame.
	// Crawlers use doSetState(2)'s frame 24 (row 6), rather than reloadSprite's
	// frame 32 facing away. Each Baby row contains four 22-pixel-wide frames.
	// The hat's front frame uses Child.draw's offset (-2, 6) in sprite pixels.
	// Stage 1 deliberately uses a 22x32 frame at y=32: reloadSprite doubles the
	// Baby frame height before selecting frame 4. Newborns/crawlers stay 22x16.
	const frame = $derived.by(() => {
		if (
			child.stage === undefined ||
			child.darkSkinned === undefined ||
			!["Male", "Female"].includes(child.gender ?? "")
		)
			return undefined;
		const toddler = child.stage === 3;
		// Every supported stage, gender and skin combination names a shipped sheet.
		const sheet = toddler
			? child.gender === "Female"
				? "Toddler_girl"
				: "Toddler"
			: "Baby";
		const skinSuffix = child.darkSkinned ? "_dark" : "";
		return {
			source: asset(`assets/${sheet}${skinSuffix}.png`),
			width: toddler ? 16 : 22,
			height: toddler || child.stage === 1 ? 32 : 16,
			y: child.stage === 1 ? 32 : child.stage === 2 ? 96 : 0,
		};
	});
	const hat = $derived(child.stage === 3 ? child.hat.visual : undefined);
	// The game retains the lower 17 pixels of a toddler's first frame when a
	// hat hides hair. Keep that crop at its original position under the overlay.
	const hairCrop = $derived(hat && child.hat.hideHair ? 15 : 0);
</script>

<div
	class="portrait"
	aria-hidden="true"
>
	{#if frame && frame.source !== failedSource}
		<div
			class="scene"
			style:width={`${frame.width * 3}px`}
			style:height={`${frame.height * 3}px`}
		>
			<div
				class="crop"
				style:top={`${hairCrop * 3}px`}
				style:height={`${(frame.height - hairCrop) * 3}px`}
			>
				{#key frame.source}
					<img
						src={frame.source}
						alt=""
						style:top={`${-(frame.y + hairCrop) * 3}px`}
						onerror={(event) => {
							// Keying the image preserves its URL if an old request fails.
							failedSource =
								event.currentTarget.getAttribute("src") ?? undefined;
						}}
					/>
				{/key}
			</div>

			{#if hat}
				<div
					class="hat"
					data-child-hat={child.hat.name}
				>
					<BackpackItemVisual
						visual={hat}
						size={60}
					/>
				</div>
			{/if}
		</div>
	{:else}
		<span data-sentry-mask="">{child.name.slice(0, 1) || "?"}</span>
	{/if}
</div>

<style>
	.portrait {
		width: 96px;
		height: 112px;
		flex: none;
		display: grid;
		place-items: center;
		background: var(--study-paper-inset, #f5dbab);
		border: 1px solid var(--study-rule, #987746);
	}
	.scene {
		position: relative;
	}
	.crop {
		position: absolute;
		width: 100%;
		overflow: hidden;
		image-rendering: pixelated;
	}
	.hat {
		position: absolute;
		left: -6px;
		top: 18px;
	}
	img {
		position: absolute;
		left: 0;
		width: auto;
		height: auto;
		max-width: none;
		max-height: none;
		transform: scale(3);
		transform-origin: top left;
	}
	span {
		font-size: 36px;
		color: var(--study-muted, #694621);
	}
</style>
