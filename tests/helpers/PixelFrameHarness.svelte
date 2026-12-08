<script lang="ts">
	import { resolveUiAssets, setUiAssets } from "$lib/ui/art/uiAssets";
	import UiIcon from "$lib/ui/controls/UIIcon.svelte";
	import UiInput from "$lib/ui/controls/UIInput.svelte";
	import PixelFrame from "$lib/ui/frame/PixelFrame.svelte";

	setUiAssets(resolveUiAssets((_, path) => `/${path}`));
	let enabled = $state(true);
</script>

<button
	type="button"
	onclick={() => {
		enabled = !enabled;
	}}>Toggle frame</button
>
<PixelFrame {enabled}>
	<UiIcon name="inventory" label="Inventory icon" />
	<UiIcon name="farm" />
	<UiInput aria-label="Quantity" type="number" min={13} max={28} value={21} />
</PixelFrame>
