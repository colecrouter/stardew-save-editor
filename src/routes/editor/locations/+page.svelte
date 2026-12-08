<script lang="ts">
	import LocationInspector from "$lib/editor/locations/LocationInspector.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
</script>

<LocationInspector {model} />
