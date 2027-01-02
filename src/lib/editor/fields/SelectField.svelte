<script lang="ts">
	import type { HTMLSelectAttributes } from "svelte/elements";

	import FieldFeedback from "./FieldFeedback.svelte";
	import { createImmediateFieldController } from "./immediate-field.svelte.ts";
	import type { ImmediateField } from "./immediate-field.ts";

	interface Props extends Omit<HTMLSelectAttributes, "value" | "children"> {
		field: ImmediateField<string>;
		// An absent domain explanation is passed through as cleared feedback.
		description?: string | undefined;
		inline?: boolean;
	}
	const generatedId = $props.id();
	// Native attributes belong to the control. Value and editor lifecycle remain
	// field-owned; compose caller handlers rather than replacing that lifecycle.
	let {
		field,
		description,
		id = generatedId,
		disabled = false,
		"aria-describedby": ariaDescribedBy,
		"aria-invalid": ariaInvalid,
		inline = false,
		onchange,
		...nativeProps
	}: Props = $props();
	const editing = createImmediateFieldController(() => field, {
		discrete: true,
	});
</script>

<div class={["editor-field", { inline }]}>
	<FieldFeedback
		{id}
		error={editing.error}
		reason={field.reason}
		{description}
		describedBy={ariaDescribedBy}
	>
		{#snippet children(describedBy)}
			<label for={id}>{field.label}</label>

			<select
				{...nativeProps}
				{id}
				disabled={disabled || !field.available}
				value={editing.value}
				aria-invalid={editing.error ? "true" : ariaInvalid}
				aria-describedby={describedBy}
				onchange={(event) => {
					editing.input(event.currentTarget.value);
					onchange?.(event);
				}}
			>
				{#each field.options ?? [] as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
		{/snippet}
	</FieldFeedback>
</div>

<style>
	@import "./field.css";
	.inline {
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 8px 10px;
	}
	.inline :global(.field-feedback) {
		grid-column: 1 / -1;
	}
</style>
