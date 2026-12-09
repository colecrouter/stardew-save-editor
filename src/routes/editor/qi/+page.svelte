<script lang="ts">
	import QiOrdersPanel from "$lib/editor/quests/QiOrdersPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<QiOrdersPanel {model} />
