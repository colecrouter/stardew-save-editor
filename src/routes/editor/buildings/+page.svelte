<script lang="ts">
	import BuildingsPanel from "$lib/editor/farm/BuildingsPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<BuildingsPanel {model} />
