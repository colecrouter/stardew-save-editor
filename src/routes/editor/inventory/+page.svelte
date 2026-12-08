<script lang="ts">
	import BackpackPanel from "$lib/editor/inventory/ui/BackpackPanel.svelte";
	import { getEditorPanel } from "$lib/editor/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<BackpackPanel {model} />
