<script lang="ts">
	let {
		kind,
		message,
		ondismiss,
	}: {
		kind: "success" | "info" | "warning" | "error";
		message: string;
		ondismiss: () => void;
	} = $props();

	// Translate the announcement while retaining the severity for styling.
	const severity = $derived({
		success: /* @wc-include */ "success",
		info: /* @wc-include */ "info",
		warning: /* @wc-include */ "warning",
		error: /* @wc-include */ "error",
	});
	let hovered = $state(false);
	let focused = $state(false);
	let hidden = $state(false);
	let remaining = 6000;

	// A background tab does not give the reader time to see the card.
	$effect(() => {
		const updateVisibility = () => (hidden = document.hidden);
		updateVisibility();
		document.addEventListener("visibilitychange", updateVisibility);
		return () =>
			document.removeEventListener("visibilitychange", updateVisibility);
	});

	// Each keyed card owns its remaining time. Pausing subtracts only the
	// time already spent visible and lets the reader resume where they left off.
	$effect(() => {
		if (hovered || focused || hidden || document.hidden) return;
		const started = performance.now();
		const timer = setTimeout(ondismiss, remaining);
		return () => {
			clearTimeout(timer);
			remaining = Math.max(0, remaining - (performance.now() - started));
		};
	});
</script>

<div
	class="toast study-display-font {kind}"
	role="group"
	aria-label={severity[kind]}
	onpointerenter={(event) => (hovered = event.pointerType !== "touch")}
	onpointerleave={() => (hovered = false)}
>
	<span
		class="icon"
		aria-hidden="true"
	></span>

	<p data-sentry-mask="">{message}</p>

	<button
		type="button"
		onclick={ondismiss}
		onfocus={() => (focused = true)}
		onblur={() => (focused = false)}
		aria-label="Dismiss notification"
	>
		×
	</button>
</div>

<style>
	.toast {
		display: grid;
		grid-template-columns: 24px minmax(0, 1fr) 32px;
		align-items: center;
		gap: 8px;
		padding: 4px 6px;
		border: 2px solid var(--edge);
		background: var(--tone);
		color: #fff1d4;
		box-shadow:
			inset 0 1px #ffffff24,
			inset 0 -1px #0005,
			2px 2px #28170edb;
		font-size: var(--editor-small-text-size, 19px);
		font-weight: 400;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}

	/* The transparent strip contains four native 24 px frames in this order. */
	.success {
		--tone: #244333;
		--edge: #14291e;
		--frame: 0px;
	}
	.info {
		--tone: #253b51;
		--edge: #142334;
		--frame: -24px;
	}
	.warning {
		--tone: #513510;
		--edge: #302006;
		--frame: -48px;
	}
	.error {
		--tone: #532c29;
		--edge: #371a19;
		--frame: -72px;
	}

	.icon {
		width: 24px;
		height: 24px;
		background: url("../../ui/art/notification-icons.png") var(--frame) 0
			no-repeat;
		image-rendering: pixelated;
	}

	p {
		margin: 0;
		/* Imported labels can be long. Scroll the text without moving Dismiss
		   outside the viewport or letting a toast cover the whole editor. */
		max-block-size: min(12rem, 30dvh);
		overflow-y: auto;
	}

	button {
		min-height: 32px;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	button:focus-visible {
		outline: 2px solid currentColor;
	}
</style>
