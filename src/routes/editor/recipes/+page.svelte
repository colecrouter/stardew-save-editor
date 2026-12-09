<script lang="ts">
	import RecipesPanel from "$lib/editor/progress/RecipesPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<RecipesPanel {model} />
