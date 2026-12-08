<script lang="ts">
	import PetsPanel from "$lib/editor/pets/PetsPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<PetsPanel {model} />
