<script lang="ts">
	import BackpackPanel from "$lib/editor/inventory/BackpackPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<BackpackPanel {model} />
