<script lang="ts">
	import { Result } from "effect";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import type { CommandResult } from "../session/command-result.ts";
	import { sessionFeedback } from "../session/i18n/errors.svelte.ts";

	interface Props {
		title: string;
		description: string;
		label: string;
		triggerLabel?: string;
		formatError?: (failure: { readonly message: string }) => string;
		triggerClass?: string;
		disabled?: boolean;
		prepare?: () => void;
		commit: () => Promise<CommandResult<unknown, { message: string }>>;
		oncomplete?: () => void;
	}
	let {
		title,
		description,
		label,
		triggerLabel,
		formatError,
		triggerClass = "ui-control ui-button",
		disabled = false,
		prepare = () => {},
		commit,
		oncomplete = () => {},
	}: Props = $props();
	// Each mounted dialog has its own label/description IDs. Native modal behavior
	// provides focus containment and Escape cancellation without custom key handling.
	const id = $props.id();
	let dialog: HTMLDialogElement;
	let busy = $state(false);
	// Keep the rejection available for translation while the dialog stays open.
	let failure = $state.raw<{ readonly message: string }>();
	const error = $derived(
		failure ? (formatError?.(failure) ?? sessionFeedback(failure)) : "",
	);
	// Keep validation failures inside the dialog for correction/retry. Success may
	// remove this component, so its bound element can already be cleared on return.
	async function confirm(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		failure = undefined;
		const result = await commit();
		busy = false;
		// Noncompletion is handled globally. Keep the dialog open for retry.
		if (!result) return;
		if (Result.isFailure(result)) {
			failure = result.failure;
			return;
		}
		dialog?.close();
		oncomplete();
	}
</script>

<button
	class={triggerClass}
	type="button"
	{disabled}
	aria-label={label}
	onclick={() => {
		prepare();
		failure = undefined;
		dialog.showModal();
	}}
>
	<!-- A compact trigger retains the complete action name for assistive technology. -->
	{triggerLabel ?? label}
</button>
<dialog
	bind:this={dialog}
	aria-labelledby={`${id}-title`}
	aria-describedby={`${id}-description`}
	oncancel={(event) => {
		if (busy) event.preventDefault();
	}}
>
	<h2 id={`${id}-title`}>{title}</h2>
	<p id={`${id}-description`}>{description}</p>
	{#if error}
		<StudyAlert
			tone="danger"
			live="assertive"
			compact
		>
			<p>{error}</p>
		</StudyAlert>
	{/if}
	<form onsubmit={confirm}>
		<button
			class="ui-control ui-button"
			type="button"
			disabled={busy}
			onclick={() => dialog.close()}
		>
			Cancel
		</button>
		<button
			class="ui-control ui-button"
			type="submit"
			disabled={busy}
		>
			{busy ? "Applying..." : label}
		</button>
	</form>
</dialog>

<style>
	/* Native dialogs stay in their owner’s palette; defaults preserve the warm
       editor treatment for screens without a local theme. */
	dialog {
		max-width: min(440px, calc(100vw - 32px));
		box-sizing: border-box;
		border: 3px solid var(--confirm-border, #70401d);
		border-radius: 8px;
		padding: 24px;
		background: var(--confirm-surface, #ffe2aa);
		color: var(--confirm-ink, #351b0e);
		font: inherit;
	}
	dialog::backdrop {
		background: var(--confirm-backdrop, #102016aa);
	}
	form {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		justify-content: flex-end;
	}
	button {
		font: inherit;
		min-height: 44px;
		padding: 6px 12px;
		cursor: pointer;
	}
	/* Keep Cancel lightly outlined and use the dialog palette to emphasize
	   the action that commits the change. */
	form button[type="button"] {
		background: transparent;
		border-color: var(--confirm-border, #70401d);
		color: var(--confirm-ink, #351b0e);
	}
	form button[type="submit"] {
		background: var(--confirm-ink, #351b0e);
		border-color: var(--confirm-ink, #351b0e);
		color: var(--confirm-surface, #ffe2aa);
	}
	button:disabled {
		cursor: default;
		opacity: 0.6;
	}
</style>
