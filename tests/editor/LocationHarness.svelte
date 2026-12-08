<script lang="ts">
	import { RegistryProvider } from "effect-atom-svelte";

	import LocationInspector from "../../src/lib/editor/locations/LocationInspector.svelte";
	import type { EditorModel } from "../../src/lib/editor/session/editor-model.ts";

	let { model }: { model: EditorModel } = $props();
</script>

<RegistryProvider registry={model.atomBindings.registry}>
	<LocationInspector {model} />
</RegistryProvider>
