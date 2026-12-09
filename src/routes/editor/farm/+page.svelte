<script lang="ts">
	import FarmPanel from "$lib/editor/farm/FarmPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<FarmPanel {model} />
