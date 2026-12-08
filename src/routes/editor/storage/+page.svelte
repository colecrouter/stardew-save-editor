<script lang="ts">
	import StoragePanel from "$lib/editor/inventory/ui/StoragePanel.svelte";
	import { getEditorPanel } from "$lib/editor/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<StoragePanel {model} />
