<script lang="ts">
	import { Result } from "effect";
	import { RegistryProvider } from "effect-atom-svelte";

	import type { EditorModel } from "../../src/lib/editor/session/editor-model";
	import EditorWorkspace from "../../src/lib/editor/workspace/EditorWorkspace.svelte";

	let { model }: { model: EditorModel } = $props();
</script>

<!-- Render the real workspace so farmer controls, navigation and Undo share the
     same file-owned subscriptions and command boundary as the application. -->
<RegistryProvider registry={model.atomBindings.registry}>
	<EditorWorkspace
		{model}
		filename="Character test"
		onclose={() => {}}
		ondownload={async () => {
			const result = await model.commands.export();
			if (!result) return { outcome: "abandoned" };
			if (Result.isFailure(result))
				return {
					outcome: "failed",
					message: result.failure.message,
					offerDownloadCopy: false,
				};
			return { outcome: "written" };
		}}
	/>
</RegistryProvider>
