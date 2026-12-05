<script lang="ts">
	import { RegistryProvider } from "effect-atom-svelte";

	import type { EditorModel } from "../../src/lib/editor/editor-model.ts";
	import LocationInspector from "../../src/lib/editor/ui/LocationInspector.svelte";

	let { model }: { model: EditorModel } = $props();
</script>

<RegistryProvider registry={model.atomBindings.registry}>
	<LocationInspector {model} />
</RegistryProvider>
