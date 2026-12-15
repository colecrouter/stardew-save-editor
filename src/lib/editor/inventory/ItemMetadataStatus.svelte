<script lang="ts">
	import { useAtomValue } from "effect-atom-svelte";

	import type { EditorModel } from "../session/editor-model.ts";

	let { model }: { model: EditorModel } = $props();
	const metadata = useAtomValue(() => model.atomBindings.itemMetadata);
</script>

<!-- The owning UI keeps its save-backed controls mounted. The shared load
     updates the committed view when catalog names and artwork are available. -->
{#if !metadata.current}
	{#await model.loadItemMetadata()}
		<p role="status">Loading game item data…</p>
	{:catch}
		<p role="alert">
			Game item data could not be loaded. Export any edits before reloading the
			editor.
		</p>
	{/await}
{/if}
