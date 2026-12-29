<script lang="ts">
	import type { Snippet } from "svelte";

	import { resolve } from "$app/paths";
	import { page } from "$app/state";
	import { withEditorLocale } from "$lib/i18n/locale.ts";

	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import type { EditorPanelPath } from "../session/panel-context.ts";

	let {
		section,
		onselect,
		children,
	}: {
		section: string;
		onselect?: ((section: string) => void) | undefined;
		children: Snippet;
	} = $props();
</script>

{#if onselect}
	<!-- The standalone editor selects panels locally. -->
	<StudyButton onclick={() => onselect?.(section)}>
		{@render children()}
	</StudyButton>
{:else}
	<!-- Resolve Kit’s base path before preserving the explicit locale. -->
	<!-- eslint-disable svelte/no-navigation-without-resolve -->
	<a
		href={withEditorLocale(
			resolve(`/editor/${section}` as EditorPanelPath),
			page.shallow?.url ?? page.url,
		)}
		class="study-kit study-button study-button--neutral study-button--plain"
		data-sveltekit-reset="false"
	>
		{@render children()}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/if}

<style>
	a {
		text-decoration: none;
	}
</style>
