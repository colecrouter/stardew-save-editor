<script lang="ts">
	import { dev } from "$app/env";
	import { beforeNavigate } from "$app/navigation";
	import { page } from "$app/state";
	import { originalBackupsAnchor } from "$lib/editor/files/backup-link.ts";
	import { SaveProcessingBrowser } from "$lib/editor/files/save-processing-browser.ts";
	import { saveOriginalBackup } from "$lib/editor/files/saveBackups";
	import { getResources } from "$lib/editor/resources.svelte.ts";
	import {
		createPanelDrafts,
		setPanelDrafts,
	} from "$lib/editor/session/panel-context.ts";
	import EditorApp from "$lib/editor/workspace/EditorApp.svelte";
	import EditorWorkspace from "$lib/editor/workspace/EditorWorkspace.svelte";
	import LanguagePicker from "$lib/i18n/LanguagePicker.svelte";

	let { children: panel } = $props();
	const resources = getResources();

	// Each form owns its draft predicate. Ask once for the current panel even
	// when it contains several independently editable forms.
	const drafts = createPanelDrafts();
	setPanelDrafts(drafts);

	beforeNavigate(({ to, from, type, willUnload, cancel }) => {
		if (!drafts.dirty || (!willUnload && to?.route.id === from?.route.id))
			return;
		// Only Kit’s native unload hook can request the browser warning. A
		// full-page link still needs an explicit confirmation before the click.
		if (
			type === "leave" ||
			!window.confirm("Leave this panel and discard its unapplied changes?")
		)
			cancel();
	});
</script>

<svelte:head><title>Stardew Save Editor</title></svelte:head>

<EditorApp
	showBackups={page.url.hash === originalBackupsAnchor}
	backupOriginal={saveOriginalBackup}
	processingLayer={SaveProcessingBrowser}
	includeProofs={dev}
>
	<!-- Keep URL navigation in the route while each screen places the control. -->
	{#snippet languagePicker()}
		<LanguagePicker />
	{/snippet}

	{#snippet children(workspace)}
		<EditorWorkspace {...workspace}>
			<!-- A panel data or render failure must leave the open save and workspace controls available. -->
			{#key page.route.id}
				<svelte:boundary>
					{@render panel()}
					{#snippet failed(_error, reset)}
						<p role="alert">This editor panel could not be loaded.</p>

						<button
							class="study-button"
							type="button"
							onclick={() => {
								resources.retryPanel();
								reset();
							}}
						>
							Try loading the panel again
						</button>
					{/snippet}
				</svelte:boundary>
			{/key}
		</EditorWorkspace>
	{/snippet}
</EditorApp>
