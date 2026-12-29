<script lang="ts">
	import { goto } from "$app/navigation";
	import { asset } from "$app/paths";
	import { page } from "$app/state";

	import { languages } from "./languages.ts";
	import { editorLocale } from "./locale.ts";

	let failed = $state(false);
	let busy = $state(false);
	const currentUrl = $derived(page.shallow?.url ?? page.url);

	const active = $derived(editorLocale(currentUrl, navigator.languages));

	// Keep language names recognizable even after a mistaken selection.
	const options = languages.map((code) => ({
		code,
		label: new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code,
	}));

	async function choose(event: Event) {
		const select = event.currentTarget as HTMLSelectElement;
		const locale = select.value;
		busy = true;
		failed = false;
		try {
			// Replace the current entry so Back returns to the previous panel.
			// Shallow navigation keeps the open editor session in place.
			const url = new URL(currentUrl.href);
			url.searchParams.set("lang", locale);
			// The URL already comes from Kit and includes the deployment base path.
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			await goto(url, { shallow: true, replace: true, state: page.state });
		} catch {
			select.value = active;
			failed = true;
		} finally {
			busy = false;
		}
	}
</script>

<div class="language-picker study-kit">
	<label>
		<span class="sr-only">Language</span>

		<!-- Keep the sprite at native size. The label names the control. -->
		<img src={asset("img/ui/brand/globe.png")} alt="" width="32" height="32" />

		<select
			class="study-input"
			value={active}
			disabled={busy}
			onchange={choose}
		>
			{#each options as option (option.code)}
				<option value={option.code} lang={option.code}>{option.label}</option>
			{/each}
		</select>
	</label>

	{#if failed}
		<p role="status">Could not load the selected language.</p>
	{/if}
</div>

<style>
	.language-picker {
		position: relative;
	}
	label {
		display: flex;
		align-items: center;
	}
	img {
		position: absolute;
		left: 6px;
		image-rendering: pixelated;
		pointer-events: none;
	}
	/* Reserve the leading edge for the globe in both header layouts. */
	select.study-input {
		width: auto;
		height: 44px;
		padding-left: 44px;
		text-transform: capitalize;
	}
	select:enabled {
		cursor: pointer;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	p {
		position: absolute;
		z-index: 5;
		right: 0;
		top: 100%;
		background: #fff0ce;
		width: min(252px, 70vw);
		padding: 8px;
	}
	@media (max-width: 900px) {
		/* Hide only the closed caption and arrow. The native menu still
		   presents the language names and retains the shared focus ring. */
		select.study-input {
			appearance: none;
			width: 44px;
			padding-inline: 0;
			text-indent: 100%;
		}
		option {
			text-indent: 0;
		}
	}
</style>
