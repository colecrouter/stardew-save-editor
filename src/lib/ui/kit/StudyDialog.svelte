<script lang="ts">
	import "./styles.css";
	import { Dialog } from "bits-ui";
	import type { Snippet } from "svelte";

	interface Props {
		trigger: string;
		triggerClass?: string;
		showClose?: boolean;
		largeTitle?: boolean;
		title: string;
		description?: string;
		children?: Snippet;
		actions?: Snippet<[() => void]>;
		open?: boolean;
		dismissible?: boolean;
		disabled?: boolean;
		/** Coordinated row editors need room for names and labelled controls. */
		size?: "default" | "wide";
	}
	let {
		trigger,
		triggerClass = "",
		showClose = true,
		largeTitle = false,
		title,
		description,
		children,
		actions,
		open = $bindable(false),
		dismissible = true,
		disabled = false,
		size = "default",
	}: Props = $props();
	// One dismissal policy covers Escape, outside interaction and close controls.
	// Domain owners may lock it during a coordinated commit and keep errors inside.
	const close = () => {
		if (dismissible) open = false;
	};
</script>

<Dialog.Root bind:open>
	<Dialog.Trigger
		class={`study-kit study-button ${triggerClass}`}
		{disabled}
	>
		{trigger}
	</Dialog.Trigger>

	<Dialog.Portal>
		<Dialog.Overlay class="study-overlay" />

		<Dialog.Content
			class={`study-kit study-dialog${size === "wide" ? " study-dialog--wide" : ""}`}
			onEscapeKeydown={(event) => {
				if (!dismissible) event.preventDefault();
			}}
			onInteractOutside={(event) => {
				if (!dismissible) event.preventDefault();
			}}
		>
			<div class="study-dialog-heading">
				<Dialog.Title
					level={2}
					class={[
						"study-dialog-title",
						{ "study-dialog-title--large": largeTitle },
					]}
				>
					{title}
				</Dialog.Title>

				{#if showClose}
					<Dialog.Close
						class="study-close"
						aria-label="Close dialog"
						disabled={!dismissible}
					>
						<svg
							aria-hidden="true"
							width="20"
							height="20"
							viewBox="0 0 20 20"
						>
							<path
								d="m5 5 10 10M15 5 5 15"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
							/>
						</svg>
					</Dialog.Close>
				{/if}
			</div>

			{#if description}
				<Dialog.Description class="study-dialog-description">
					{description}
				</Dialog.Description>
			{/if}

			{#if children}
				<div class="study-dialog-body">{@render children()}</div>
			{/if}

			{#if actions}
				<div class="study-dialog-actions">{@render actions(close)}</div>
			{/if}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
