<script lang="ts">
	import { untrack } from "svelte";

	import { createAppearanceDomain } from "../../src/lib/editor/appearance/appearance-domain.ts";
	import { farmerAppearanceResource } from "../../src/lib/editor/appearance/farmer-appearance.svelte.ts";
	import StepperField from "../../src/lib/editor/fields/StepperField.svelte";
	import type { EditorModel } from "../../src/lib/editor/session/editor-model.ts";

	let {
		model,
		holdPublication = false,
	}: { model: EditorModel; holdPublication?: boolean } = $props();
	// Each harness mount owns one file model, matching the application workspace.
	const bindings = untrack(() => model.atomBindings);
	let view = $state.raw(bindings.registry.get(bindings.view));
	// Use the actual published field descriptors, including Undo and queued writes.
	// The test subscription is owned by this mount and released during teardown.
	$effect(() =>
		bindings.registry.subscribe(bindings.view, (next) => {
			if (!holdPublication) view = next;
		}),
	);
	$effect(() => {
		if (!holdPublication) view = bindings.registry.get(bindings.view);
	});

	const domain = $derived(
		view && view.appearances[0]
			? createAppearanceDomain(view.appearances[0], model)
			: undefined,
	);
</script>

{#await farmerAppearanceResource.promise then catalog}
	{@const field = domain
		?.numbers(catalog)
		.find((entry) => entry.label === "Skin")}

	{#if field}
		<StepperField {field} />
	{/if}
{/await}
