<script lang="ts">
	import ProgressPanel from "$lib/editor/progress/ProgressPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<ProgressPanel {model} />
