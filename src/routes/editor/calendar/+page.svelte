<script lang="ts">
	import CalendarPanel from "$lib/editor/calendar/CalendarPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<CalendarPanel {model} />
