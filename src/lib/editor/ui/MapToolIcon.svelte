<script lang="ts">
	import { asset } from "$app/paths";

	type MapToolIcon =
		| "select-area"
		| "remove"
		| "place"
		| "ground"
		| "move"
		| "copy"
		| "zoom-out"
		| "fit-map"
		| "zoom-in";

	let { name }: { name: MapToolIcon } = $props();
</script>

<!-- Preserve the sprite's proportions in the shared 24 px slot. The enclosing
     button supplies the accessible name and retains its 44 px hit target. -->
<img
	src={asset(`img/ui/map-tools/${name}.png`)}
	width="24"
	height="24"
	alt=""
	aria-hidden="true"
/>

<style>
	img {
		display: block;
		object-fit: contain;
		image-rendering: pixelated;
	}
</style>
