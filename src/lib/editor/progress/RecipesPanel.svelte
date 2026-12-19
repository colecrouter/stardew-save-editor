<script lang="ts">
	import { useAtomValue } from "effect-atom-svelte";

	import StudyTabs from "../../ui/kit/StudyTabs.svelte";
	import { createFarmerSelectionField } from "../farmers/farmer-selection.ts";
	import FarmerSelector from "../fields/FarmerSelector.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import RecipeCategoryEditor from "./RecipeCategoryEditor.svelte";

	interface Props {
		model: EditorModel;
	}
	let { model }: Props = $props();
	const view = useAtomValue(() => model.atomBindings.view);
	const selection = useAtomValue(() => model.atomBindings.selectedFarmerId);
	const farmerField = $derived(
		createFarmerSelectionField(
			view.current?.farmerChoices ?? [],
			selection.current,
			model,
		),
	);
	let category = $state("cooking");

	function selectCategory(next: string) {
		// Finish the current Undo gesture before focus moves to another editor.
		if (next === category) return;
		void model.edits.endActive();
		category = next;
	}
</script>

<div class="heading">
	<div>
		<h1>Recipes</h1>
		<p class="subtitle">Your cookbook & crafting collection</p>
	</div>
	<FarmerSelector field={farmerField} />
</div>
<div class="categories">
	<StudyTabs
		label="Recipe category"
		bind:value={() => category, selectCategory}
		items={[
			{ value: "cooking", label: "Cooking", content: cooking },
			{ value: "crafting", label: "Crafting", content: crafting },
		]}
	/>
</div>

<!-- Each tab retains its own editor while the farmer selection applies to both. -->
{#snippet cooking()}
	<RecipeCategoryEditor
		{model}
		kind="cooking"
	/>
{/snippet}

{#snippet crafting()}
	<RecipeCategoryEditor
		{model}
		kind="crafting"
	/>
{/snippet}

<style>
	.heading {
		display: flex;
		align-items: end;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}
	h1 {
		margin: 0;
	}
	.subtitle {
		color: #694621;
		margin: 8px 0 0;
	}
	.categories {
		margin-top: 20px;
	}
	@media (max-width: 480px) {
		h1 {
			font-size: 28px;
		}
	}
</style>
