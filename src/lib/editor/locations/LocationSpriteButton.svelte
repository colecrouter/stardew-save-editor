<script lang="ts">
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";
	import StudyTooltip from "$lib/ui/kit/StudyTooltip.svelte";

	type Sprite = {
		url: string;
		x: number;
		y: number;
		width: number;
		height: number;
	};

	let {
		name,
		pressed,
		disabled = false,
		sprite,
		spritePromise,
		fallback,
		choose,
	}: {
		name: string;
		pressed: boolean;
		disabled?: boolean;
		sprite?: Sprite | undefined;
		spritePromise?: Promise<Sprite | undefined> | undefined;
		fallback: string;
		choose: () => void;
	} = $props();
</script>

<StudyTooltip
	text={name}
	aria-label={name}
	aria-pressed={pressed}
	{disabled}
	type="button"
	class="location-sprite-choice"
	onclick={choose}
>
	<!-- Animate the art alone so the hit target stays under the pointer. -->
	<span
		class={["art", { pressed }]}
		aria-hidden="true"
	>
		<!-- Keep the same button focused while optional artwork arrives. -->
		{#if spritePromise}
			<ResourceView request={spritePromise}>
				{#snippet loading()}
					{@render tileArt(undefined)}
				{/snippet}
				{#snippet ready(loaded)}
					{@render tileArt(loaded)}
				{/snippet}
				{#snippet rejected()}
					{@render tileArt(undefined)}
				{/snippet}
			</ResourceView>
		{:else}
			{@render tileArt(sprite)}
		{/if}
	</span>
</StudyTooltip>

{#snippet tileArt(frame: Sprite | undefined)}
	<!-- Scale small tiles up slightly and fit taller art in the same hit area. -->
	{const scale = $derived(
		frame ? Math.min(1.5, 28 / Math.max(frame.width, frame.height)) : 1,
	)}
	{#if frame}
		<span
			class="sprite"
			style:width={`${frame.width}px`}
			style:height={`${frame.height}px`}
			style:--sprite-scale={scale}
			style:--sprite={`url("${frame.url}")`}
			style:--sprite-position={`${-frame.x}px ${-frame.y}px`}
		></span>
	{:else}
		<span class="fallback">{fallback}</span>
	{/if}
{/snippet}

<style>
	:global(.study-kit.study-button.location-sprite-choice) {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		min-height: 44px;
		padding: 0;
	}

	:global(.location-sprite-choice[aria-pressed="true"]) {
		outline: 2px solid #37797c;
		outline-offset: -3px;
	}

	:global(.location-sprite-choice:focus-visible) {
		outline: 2px solid var(--study-focus, #234f75);
		outline-offset: 2px;
	}

	.art {
		display: grid;
		place-items: center;
		grid-template: minmax(0, 1fr) / minmax(0, 1fr);
		width: 30px;
		height: 30px;
		opacity: 0.62;
		transition:
			opacity 120ms ease,
			transform 120ms ease,
			filter 120ms ease;
	}

	.art.pressed {
		opacity: 1;
		transform: translateY(-2px);
		filter: drop-shadow(0 2px 1px #38241270);
	}

	.sprite {
		background: var(--sprite) no-repeat var(--sprite-position);
		image-rendering: pixelated;
		transform: scale(var(--sprite-scale));
	}

	.fallback {
		font-size: 0.75rem;
	}

	@media (prefers-reduced-motion: reduce) {
		.art {
			transition: none;
		}
	}
</style>
