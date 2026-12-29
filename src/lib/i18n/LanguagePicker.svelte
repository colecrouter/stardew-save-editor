<script lang="ts">
	import { goto } from "$app/navigation";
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

<div class="language-picker">
	<label>
		<span>Language</span>

		<select value={active} disabled={busy} onchange={choose}>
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
		flex: none;
		align-self: flex-end;
		margin-inline-end: 1rem;
		padding: 0.25rem;
	}
	select {
		font: inherit;
		text-transform: capitalize;
		padding: 0.25rem 0.5rem;
		border: 1px solid #835028;
		border-radius: 4px;
		background: #fff0ce;
		color: #422914;
	}
</style>
