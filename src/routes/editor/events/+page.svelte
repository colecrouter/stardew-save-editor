<script lang="ts">
	import EventsPanel from "$lib/editor/events/EventsPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<EventsPanel {model} />
