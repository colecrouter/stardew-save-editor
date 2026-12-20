<script lang="ts">
	import { useAtomValue } from "effect-atom-svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import { itemMetadataResource } from "./item-metadata.ts";

	let { model }: { model: EditorModel } = $props();
	const metadata = useAtomValue(() => model.atomBindings.itemMetadata);
	const metadataRetries = itemMetadataResource.retries;
	// Picker retries also refresh the session view. Both readers share the
	// metadata request, and the model publishes it for saved-item artwork.
	const request = $derived.by(() => {
		if (metadata.current) return undefined;
		void $metadataRetries;
		return model.loadItemMetadata();
	});
</script>

<!-- The owning UI keeps its save-backed controls mounted. The shared load
     updates the committed view when catalog names and artwork are available. -->
{#if request}
	{#await request}
		<p role="status">Loading game item data…</p>
	{:catch}
		<StudyAlert
			tone="danger"
			live="assertive"
			compact
		>
			<p>
				Game item data could not be loaded. Export any edits before reloading
				the editor.
			</p>
		</StudyAlert>
	{/await}
{/if}
