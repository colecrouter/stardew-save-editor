<script lang="ts">
	import type { ImmediateField } from "./immediate-field.ts";
	import SelectField from "./SelectField.svelte";

	let { field }: { field: ImmediateField<string> } = $props();

	// The building owner picker also uses this control. Only the session
	// selector has the identity warning and the generic farmer caption.
	const selection = $derived(
		field.key === "session:farmer-selection"
			? {
					...field,
					label: "Farmer",
					reason: field.reason
						? "Farmers with missing or ambiguous identities cannot be selected."
						: undefined,
				}
			: field,
	);
</script>

{#if (field.options?.length ?? 0) > 1 || field.reason}
	<div class="farmer">
		<SelectField
			field={selection}
			inline
			data-sentry-mask=""
		/>
	</div>
{/if}

<style>
	.farmer {
		max-width: 360px;
	}
	@media (max-width: 600px) {
		.farmer {
			font-size: 17px;
			max-width: 210px;
		}
	}
</style>
