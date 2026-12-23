<script lang="ts">
	import type { HTMLInputAttributes } from "svelte/elements";

	import FieldFeedback from "./FieldFeedback.svelte";
	import { createImmediateFieldController } from "./immediate-field.svelte.ts";
	import type { ImmediateField } from "./immediate-field.ts";

	interface Props extends Omit<
		HTMLInputAttributes,
		"value" | "checked" | "type" | "children"
	> {
		field: ImmediateField<string>;
		// An absent domain explanation is passed through as cleared feedback.
		description?: string | undefined;
		sensitive?: boolean;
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
		onfocus,
		onblur,
		sensitive = false,
		required = false,
		...nativeProps
	}: Props = $props();
	// Focus/blur delimit Undo gestures; valid text is already applied as it changes.
	const editing = createImmediateFieldController(() => field);
</script>

<div class="editor-field">
	<FieldFeedback
		{id}
		error={editing.error}
		reason={field.reason}
		{description}
		describedBy={ariaDescribedBy}
	>
		{#snippet children(describedBy)}
			<label for={id}>{field.label}</label>

			<input
				{...nativeProps}
				{id}
				type="text"
				required={required || field.constraints?.required}
				disabled={disabled || !field.available}
				data-sentry-mask={sensitive ? "" : nativeProps["data-sentry-mask"]}
				aria-invalid={editing.error ? "true" : ariaInvalid}
				aria-describedby={describedBy}
				bind:value={() => editing.value ?? "", (value) => editing.input(value)}
				onfocus={(event) => {
					editing.focus();
					onfocus?.(event);
				}}
				onblur={(event) => {
					editing.blur();
					onblur?.(event);
				}}
			/>
		{/snippet}
	</FieldFeedback>
</div>

<style>
	@import "./field.css";
</style>
