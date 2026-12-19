<script lang="ts">
	import { RegistryProvider } from "effect-atom-svelte";

	import type { EditorModel } from "../../src/lib/editor/session/editor-model.ts";
	import StoragePanel from "../../src/lib/editor/storage/StoragePanel.svelte";

	let { model, onlyOwnerId }: { model: EditorModel; onlyOwnerId?: string } =
		$props();
</script>

<RegistryProvider registry={model.atomBindings.registry}>
	<StoragePanel {model} {...onlyOwnerId === undefined ? {} : { onlyOwnerId }} />
</RegistryProvider>
