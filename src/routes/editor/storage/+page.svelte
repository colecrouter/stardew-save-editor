<script lang="ts">
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";
	import StoragePanel from "$lib/editor/storage/StoragePanel.svelte";

	const { model } = getEditorPanel();
</script>

<StoragePanel {model} />
