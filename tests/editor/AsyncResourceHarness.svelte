<script lang="ts">
	import { untrack } from "svelte";
	import type { Readable } from "svelte/store";

	import { provideResources } from "$lib/editor/resources.svelte.ts";
	import {
		HistoryLabels,
		setHistoryLabels,
	} from "$lib/editor/review/history-label.ts";
	import type { EditorLocale } from "$lib/i18n/languages.ts";

	import ResourceReader from "./ResourceReader.svelte";

	let { language }: { language: Readable<EditorLocale> } = $props();
	// Mirror the layout and workspace boundaries for each independent mount.
	const resources = provideResources(untrack(() => language));
	setHistoryLabels(new HistoryLabels(resources));
</script>

<ResourceReader parent={resources} />
