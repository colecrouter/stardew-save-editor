<script lang="ts">
	import CheckboxField from "../../ui/fields/CheckboxField.svelte";
	import ColorField from "../../ui/fields/ColorField.svelte";
	import NumberField from "../../ui/fields/NumberField.svelte";
	import SelectField from "../../ui/fields/SelectField.svelte";
	import type { InventoryPropertyField } from "../inventory-domain.ts";

	interface Props {
		field: InventoryPropertyField;
	}
	let { field }: Props = $props();
</script>

<div
	class="property"
	title={field.title}
>
	{#if field.kind === "number"}
		<NumberField
			field={field.field}
			description={field.hint}
			readonly={field.readonly}
		/>
	{:else if field.kind === "boolean"}
		<CheckboxField
			field={field.field}
			description={field.hint}
		/>
	{:else if field.kind === "color"}
		<ColorField
			field={field.field}
			description={field.hint}
		/>

		<span class="color-value">{field.field.value}</span>
	{:else}
		<SelectField
			field={field.field}
			description={field.hint}
		/>
	{/if}
</div>

<style>
	.color-value {
		font-size: 18px;
		color: #694621;
	}
	.property {
		min-width: 0;
	}
</style>
