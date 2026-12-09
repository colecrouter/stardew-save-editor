<script lang="ts">
	import ReviewPanel from "$lib/editor/review/ReviewPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<ReviewPanel {model} active={true} />
