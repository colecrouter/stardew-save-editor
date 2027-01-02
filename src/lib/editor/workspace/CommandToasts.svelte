<script lang="ts">
	import { useAtomValue } from "effect-atom-svelte";
	import { tick } from "svelte";
	import { flip } from "svelte/animate";
	import { cubicOut } from "svelte/easing";
	import { MediaQuery } from "svelte/reactivity";
	import { fade } from "svelte/transition";

	import type { EditorModel } from "../session/editor-model.ts";
	import { noticeText } from "../session/i18n/errors.svelte.ts";
	import NoticeCard from "./NoticeCard.svelte";

	let { model, paused = false }: { model: EditorModel; paused?: boolean } =
		$props();
	const notices = useAtomValue(() => model.atomBindings.notice);
	const reducedMotion = new MediaQuery("(prefers-reduced-motion: reduce)");
	const front = $derived(notices.current.at(-1));
	let stack: HTMLDivElement | undefined;

	// When a replacement removes the focused dismiss button, transfer focus
	// to the new one. Leave focus alone if the user is working elsewhere.
	$effect.pre(() => {
		if (!front || paused || !stack?.contains(document.activeElement)) return;
		void tick().then(() =>
			stack
				?.querySelector<HTMLButtonElement>(".front-card:not(.leaving) button")
				?.focus(),
		);
	});

	function dismissFront(id: number) {
		// A callback from a card leaving the front cannot dismiss a waiting notice.
		if (paused || front?.id !== id) return;
		const card = stack?.querySelector<HTMLDivElement>(
			".front-card:not(.leaving)",
		);
		// Capture the painted position, including any in-flight FLIP, before
		// changing the grid. Pin the old card after Svelte measures the batch
		// but before the browser can paint the new layout.
		const bounds = card?.getBoundingClientRect();
		model.dismissNotice(id);
		if (card && bounds) queueMicrotask(() => pinOutgoing(card, bounds));
	}

	function pinOutgoing(card: HTMLDivElement, bounds: DOMRect) {
		const { top, left, width, height } = bounds;
		Object.assign(card.style, {
			position: "fixed",
			top: `${top}px`,
			left: `${left}px`,
			width: `${width}px`,
			height: `${height}px`,
			gridArea: "auto",
			transform: "none",
		});
		for (const animation of card.getAnimations()) animation.cancel();
		card.classList.add("leaving");
	}
</script>

<!-- Keep the live region mounted before notices arrive. The front and two
     shaded cards share an anchor. Deeper notices wait offscreen for a slot. -->
<div
	class="command-toasts"
	bind:this={stack}
	role="status"
	aria-live="polite"
>
	{#each paused ? [] : notices.current.slice(-3) as notice, index (notice.id)}
		{const depth = $derived(Math.min(3, notices.current.length) - index - 1)}

		<!-- Existing cards move between slots via FLIP. New cards have no
		     previous position, so they fade in. Mount readable content and
		     its timer only while the card is at the front. -->
		<div
			class={[
				"stack-card",
				{
					"front-card": depth === 0,
					"back-card": depth > 0,
					"deeper-card": depth === 2,
				},
			]}
			aria-hidden={depth > 0}
			animate:flip={{
				duration: reducedMotion.current ? 0 : 160,
				easing: cubicOut,
			}}
		>
			<!-- Fade the contents separately so opacity animation cannot prevent
			     Svelte from pinning the FLIP wrapper during removal. -->
			<div
				class="card-surface"
				transition:fade={{ duration: reducedMotion.current ? 0 : 100 }}
				onoutrostart={(event) =>
					event.currentTarget.parentElement?.classList.add("leaving")}
				onintrostart={(event) =>
					event.currentTarget.parentElement?.classList.remove("leaving")}
			>
				{#if depth === 0}
					<NoticeCard
						kind={notice.kind}
						message={notice.issue !== undefined
							? noticeText(notice.issue)
							: notice.message}
						ondismiss={() => dismissFront(notice.id)}
					/>
				{/if}
			</div>
		</div>
	{/each}
</div>

<style>
	.command-toasts {
		position: fixed;
		right: 24px;
		bottom: 24px;
		display: grid;
		width: min(360px, calc(100% - 48px));
		z-index: 100;
	}

	.stack-card {
		grid-area: 1 / 1;
		position: relative;
		transform-origin: bottom center;
	}

	.front-card {
		z-index: 1;
	}

	/* The outgoing layer can fade without covering the incoming front card. */
	.stack-card:global(.leaving) {
		z-index: 0;
		pointer-events: none;
	}

	/* Use layout offsets so FLIP can measure each card's resting position.
	   The front card supplies the height and covers the shaded cards. */
	.back-card {
		top: -5px;
		margin-inline: 5px;
		display: grid;
		pointer-events: none;
	}

	.back-card .card-surface {
		border: 2px solid #241916;
		background: #59443a;
	}

	.deeper-card {
		top: -10px;
		margin-inline: 10px;
	}

	.deeper-card .card-surface {
		background: #3d302a;
	}

	@media (max-width: 600px) {
		.command-toasts {
			inset-inline: 12px;
			bottom: max(12px, env(safe-area-inset-bottom));
			width: auto;
		}
	}
</style>
