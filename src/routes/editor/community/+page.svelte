<script lang="ts">
	import CommunityPanel from "$lib/editor/community/CommunityPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<CommunityPanel {model} />
