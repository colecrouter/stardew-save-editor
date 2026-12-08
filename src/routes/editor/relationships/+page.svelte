<script lang="ts">
	import RelationshipPanel from "$lib/editor/relationships/RelationshipPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<RelationshipPanel {model} />
