<script lang="ts">
	import { useAtomValue } from "effect-atom-svelte";

	import { getResources } from "$lib/editor/resources.svelte.ts";

	import CheckboxField from "../fields/CheckboxField.svelte";
	import NumberField from "../fields/NumberField.svelte";
	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import {
		type CollectionEntry,
		collectionFields,
	} from "./collection-fields.ts";
	import {
		collectionName,
		collectionPresentation,
	} from "./collection-presentation.ts";
	import { collectionError } from "./i18n/collection-errors.svelte.ts";

	const resources = getResources();

	const itemNames = $derived(await resources.itemNames);

	let {
		model,
		farmerId,
		kind,
		row,
		onediting,
	}: {
		model: EditorModel;
		farmerId: string;
		kind: "shipping" | "fishing";
		row: CollectionEntry;
		onediting: (active: boolean) => void;
	} = $props();
	const itemMetadata = useAtomValue(() => model.atomBindings.itemMetadata);
	const name = $derived(collectionName(row.id, row.name, itemNames));
	const fields = $derived(collectionFields(model, farmerId, kind, row));
	const presentation = $derived(
		collectionPresentation(row.id, itemMetadata.current),
	);
</script>

<section
	class={{ missing: !row.recorded }}
	aria-label={kind === "shipping"
		? `${name} (${row.id}) shipping record`
		: `${name} (${row.id}) fishing record`}
>
	<div class="summary">
		<BackpackItemVisual visual={presentation.visual} />

		<div class="identity">
			<h3>{name}</h3>

			<span class={{ recorded: row.recorded }}>
				{row.recorded ? "Recorded" : "Not recorded"}
			</span>

			{#if row.reason}
				<span>· Read-only</span>
			{/if}
		</div>

		<!-- IDs disambiguate same-name objects, but stay secondary to item identity. -->
		<small title="Item ID">#{row.id}</small>
	</div>

	<div class="controls">
		<NumberField
			field={{
				...fields.count,
				formatError: collectionError,
				label: kind === "shipping" ? "Shipped" : "Caught",
			}}
			aria-label={kind === "shipping"
				? `${name} shipped count`
				: `${name} catch count`}
			onfocus={() => onediting(true)}
			onblur={() => onediting(false)}
		/>

		<CheckboxField
			field={{
				...fields.recorded,
				formatError: collectionError,
				label: "Recorded",
			}}
			aria-label={`${name} collection credit`}
			onfocus={() => onediting(true)}
			onblur={() => onediting(false)}
		/>
	</div>

	{#if kind === "fishing"}
		<p class="size">Saved largest size: {row.size ?? 0}</p>
	{/if}
</section>

<style>
	section {
		border: 1px solid #b98b52;
		background: #fff1d2;
		padding: 10px;
		min-width: 0;
	}
	section.missing {
		background: #f1ddb6;
	}
	.summary {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 42px;
	}
	.identity {
		flex: 1;
		min-width: 0;
	}
	h3 {
		margin: 0;
		font-size: 20px;
		line-height: 1.1;
		overflow-wrap: anywhere;
	}
	span,
	small,
	.size {
		font-size: 15px;
		color: #694621;
	}
	.recorded {
		color: #246f44;
	}
	small {
		overflow-wrap: anywhere;
		max-width: 30%;
	}
	.controls {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: end;
		gap: 8px;
		margin-top: 8px;
	}
	.controls :global(.editor-field) {
		gap: 2px;
	}
	.controls :global(label) {
		font-size: 16px;
	}
	.controls :global(input[type="number"]) {
		min-height: 36px;
		height: 36px;
		padding: 3px 6px;
	}
	.size {
		margin: 6px 0 0;
	}
	@media (pointer: coarse) {
		.controls :global(input[type="number"]) {
			min-height: 44px;
			height: 44px;
		}
	}
</style>
