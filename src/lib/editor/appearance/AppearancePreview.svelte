<script lang="ts">
	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import type { AppearancePreviewView } from "./appearance-preview.ts";
	import AppearanceFigure from "./AppearanceFigure.svelte";

	interface Props {
		preview: AppearancePreviewView;
	}
	let { preview }: Props = $props();

	// Preview warnings describe the projection, not a change to the save.
	const warnings = $derived({
		appearance: "This saved appearance cannot be previewed.",
		skin: "This custom skin cannot be previewed.",
		equipment:
			"Some imported equipment cannot be previewed; clothing stand-ins may be shown.",
		hair: "This custom hairstyle cannot be previewed.",
	} satisfies Record<NonNullable<AppearancePreviewView["notice"]>, string>);
</script>

<div
	class="preview"
	role="img"
	aria-label="Character appearance preview"
>
	<AppearanceFigure {preview} />
</div>
{#if preview.notice}
	<StudyAlert
		tone="warning"
		compact
	>
		<p>{warnings[preview.notice]}</p>
	</StudyAlert>
{/if}

<style>
	.preview {
		display: grid;
		place-items: center;
		min-height: 260px;
		padding: 24px;
		/* The pale diagonal reflection distinguishes the dresser's mirror from
		   an outdoor scene; the reserved stage still owns all sprite geometry. */
		background: linear-gradient(
			135deg,
			#d9e9df 0 46%,
			#f2f5e8 46% 51%,
			#d9e9df 51% 100%
		);
		border: 2px solid #a57542;
		box-shadow: inset 0 0 0 4px #f0d3a1;
		image-rendering: pixelated;
	}
</style>
