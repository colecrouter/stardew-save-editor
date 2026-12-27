<script lang="ts">
	import type { HTMLInputAttributes } from "svelte/elements";

	import FieldFeedback from "./FieldFeedback.svelte";
	import { createImmediateFieldController } from "./immediate-field.svelte.ts";
	import type { ImmediateField } from "./immediate-field.ts";

	interface Props extends Omit<
		HTMLInputAttributes,
		"value" | "checked" | "type" | "children"
	> {
		field: ImmediateField<boolean>;
		// An absent domain explanation is passed through as cleared feedback.
		description?: string | undefined;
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
		...nativeProps
	}: Props = $props();
	// A toggle is one discrete action, even if keyboard focus stays on the box.
	const editing = createImmediateFieldController(() => field, {
		discrete: true,
	});
</script>

<div class="checkbox-field">
	<FieldFeedback
		{id}
		error={editing.error}
		reason={field.reason}
		{description}
		describedBy={ariaDescribedBy}
	>
		{#snippet children(describedBy)}
			<label>
				<input
					{...nativeProps}
					{id}
					type="checkbox"
					disabled={disabled || !field.available}
					aria-invalid={editing.error ? "true" : ariaInvalid}
					aria-describedby={describedBy}
					bind:checked={
						() => editing.value === true, (value) => editing.input(value)
					}
				/>

				<span>{field.label}</span>
			</label>
		{/snippet}
	</FieldFeedback>
</div>

<style>
	.checkbox-field {
		min-width: 0;
	}
	label {
		/* Local feature palettes can theme ordinary states; validation errors
           retain their semantic error colour below. */
		color: var(--checkbox-ink, inherit);
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
		cursor: pointer;
	}
	input {
		width: 20px;
		height: 20px;
		flex: none;
		accent-color: var(--checkbox-accent, #246f44);
		cursor: inherit;
	}
	input:focus-visible {
		outline: 2px solid var(--checkbox-focus, #311304);
		outline-offset: 3px;
	}
	label:has(input:disabled) {
		color: var(--checkbox-muted, #694621);
		cursor: default;
	}
	.checkbox-field :global(.field-feedback) {
		font-size: 17px;
		line-height: 1.25;
		color: var(--checkbox-muted, #694621);
		margin: 0 0 4px 28px;
	}
	.checkbox-field :global(.field-feedback.error) {
		color: #8a1c19;
	}
</style>
