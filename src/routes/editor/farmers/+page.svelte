<script lang="ts">
	import { useAtomValue } from "effect-atom-svelte";

	import FarmerRosterPanel from "$lib/editor/farmers/FarmerRosterPanel.svelte";
	import { getEditorPanel } from "$lib/editor/session/panel-context.ts";

	const { model } = getEditorPanel();
	const view = useAtomValue(() => model.atomBindings.view);
</script>

{#if view.current}
	<FarmerRosterPanel
		{model}
		roster={view.current.farmerRoster}
		appearances={view.current.appearances}
	/>
{/if}
