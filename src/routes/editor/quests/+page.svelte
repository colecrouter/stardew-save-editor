<script lang="ts">
	import QuestJournalPanel from "$lib/editor/quests/QuestJournalPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<QuestJournalPanel {model} />
