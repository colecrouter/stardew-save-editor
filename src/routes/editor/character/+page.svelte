<script lang="ts">
	import CharacterPanel from "$lib/editor/character/CharacterPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<CharacterPanel {model} />
