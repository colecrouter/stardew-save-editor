<script lang="ts">
	import { asset } from "$app/paths";

	import { weatherIconCrop } from "./weatherIcons";

	let { weather, season }: { weather: string; season: string } = $props();
	const crop = $derived(weatherIconCrop(weather, season));
</script>

{#if crop}
	<span class="weather-icon" aria-hidden="true">
		<!-- Keep the original 13px canvas, including the wedding heart's inset. -->
		<span
			class="crop"
			style:width={`${(crop.width ?? 13) * 3}px`}
			style:height={`${(crop.height ?? 13) * 3}px`}
			style:top={`${(crop.top ?? 0) * 3}px`}
		>
			<img
				src={crop.sheet === "Cursors_1_6.png"
					? asset("assets/Cursors_1_6.png")
					: asset("assets/Cursors.png")}
				alt=""
				style:left={`${-crop.x * 3}px`}
				style:top={`${-crop.y * 3}px`}
			/>
		</span>
	</span>
{:else}
	<svg
		class="weather-icon"
		width="39"
		height="39"
		viewBox="0 0 13 13"
		aria-hidden="true"
		focusable="false"
		shape-rendering="crispEdges"
	>
		<path
			fill="#775231"
			d="M4 1h5v1h1v4H9v1H7v2H5V6h2V5h1V3H5v1H3V2h1zM5 10h2v2H5z"
		/>
	</svg>
{/if}

<style>
	.weather-icon {
		display: block;
		position: relative;
		width: 39px;
		height: 39px;
		flex: none;
		image-rendering: pixelated;
	}
	.crop {
		position: absolute;
		left: 0;
		overflow: hidden;
	}
	img {
		position: absolute;
		max-width: none;
		transform: scale(3);
		transform-origin: top left;
	}
</style>
