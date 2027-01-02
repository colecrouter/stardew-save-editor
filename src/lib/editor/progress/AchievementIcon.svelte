<script lang="ts">
	import StudyIcon from "../../ui/art/StudyIcon.svelte";
	import achievementArtwork from "./achievement-artwork.json";

	// Index artwork by the game's saved IDs so Steam display order is irrelevant.
	const artworkById = new Map(Object.entries(achievementArtwork.achievements));

	let {
		id,
		recorded,
		concealed = false,
	}: {
		id: number;
		recorded?: boolean | undefined;
		concealed?: boolean;
	} = $props();
	let sourceImage = $state<HTMLImageElement>();
	let mosaic = $state<HTMLCanvasElement>();

	function paintMosaic() {
		// Sample the actual artwork into only 36 color blocks. Enlarging this
		// tiny canvas with nearest-neighbor scaling obscures identifying detail
		// while retaining the award's palette.
		if (!sourceImage?.complete || !sourceImage.naturalWidth || !mosaic) return;
		const context = mosaic.getContext("2d");
		context?.drawImage(sourceImage, 0, 0, 6, 6);
	}
	$effect(() => {
		// Toggling concealment can mount the canvas after its image already loaded.
		// Reading both bindings here also repaints when a keyed image is replaced.
		if (concealed && sourceImage && mosaic) paintMosaic();
	});
	let failedUrl = $state<string>();
	// The save chooses the CDN variant. Unknown IDs have no artwork and use
	// the same fallback as an unavailable image.
	const imageUrl = $derived(
		artworkById.get(String(id))?.[recorded === true ? "unlocked" : "locked"]
			.url,
	);
</script>

<!-- The adjacent text owns the accessible award status. Artwork is decorative;
     its locked/unlocked variant reflects this save, not a connected Steam account. -->
<span
	class={["achievement-icon", { concealed }]}
	aria-hidden="true"
>
	<!-- Separate image nodes keep an old request's URL intact for late errors.
	     Fetch anonymously so the spoiler canvas can sample Steam's CORS-enabled art. -->
	{#key imageUrl}
		{#if imageUrl && failedUrl !== imageUrl}
			<img
				bind:this={sourceImage}
				onload={paintMosaic}
				crossorigin="anonymous"
				referrerpolicy="no-referrer"
				src={imageUrl}
				alt=""
				width="48"
				height="48"
				loading="lazy"
				decoding="async"
				onerror={(event) => {
					// A late failure for the old state cannot hide its replacement icon.
					failedUrl = event.currentTarget.getAttribute("src") ?? undefined;
				}}
			/>

			{#if concealed}
				<canvas
					bind:this={mosaic}
					width="6"
					height="6"
				></canvas>
			{/if}
		{:else}
			<StudyIcon
				name={recorded === true ? "check" : "review"}
				size={28}
			/>
		{/if}
	{/key}
</span>

<style>
	.achievement-icon {
		position: relative;
		overflow: hidden;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 48px;
		height: 48px;
	}
	/* Keep the source loaded for canvas sampling without exposing its sharp
	   artwork; only the enlarged mosaic is visible while concealed. */
	.concealed img {
		position: absolute;
		opacity: 0;
	}
	canvas {
		width: 48px;
		height: 48px;
		image-rendering: pixelated;
		background: var(--study-rule);
	}
	img {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
