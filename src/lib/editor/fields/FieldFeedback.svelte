<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		// Both values come from native attributes, which allow null.
		id: string | null;
		error?: string | undefined;
		reason?: string | undefined;
		description?: string | undefined;
		describedBy?: string | null | undefined;
		children: Snippet<[string | undefined]>;
	}

	let { id, error, reason, description, describedBy, children }: Props =
		$props();

	// Show the most actionable message and link its ID only while it exists.
	// Keep any description IDs supplied by the caller alongside the local ID.
	const message = $derived(error || reason || description);
	const feedbackId = $derived(`${id}-feedback`);
	const descriptionIds = $derived(
		[describedBy, message ? feedbackId : undefined].filter(Boolean).join(" ") ||
			undefined,
	);
</script>

{@render children(descriptionIds)}

{#if message}
	<p
		id={feedbackId}
		class="field-feedback"
		class:error={!!error}
		role={error ? "status" : undefined}
	>
		{message}
	</p>
{/if}
