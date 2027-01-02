<script lang="ts">
	import { SvelteSet } from "svelte/reactivity";

	import { afterNavigate, onNavigate } from "$app/navigation";
	import { resolve } from "$app/paths";
	import { page } from "$app/state";
	import { activeLanguage } from "$lib/i18n/language.svelte.ts";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import AppMark from "../../ui/frame/AppMark.svelte";
	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import StudyDialog from "../../ui/kit/StudyDialog.svelte";
	import {
		calendarTitle,
		formatDate,
	} from "../calendar/i18n/calendar.svelte.ts";
	import { diagnosticMessage } from "../files/i18n/diagnostics.svelte.ts";
	import { inventoryTitle } from "../inventory/i18n/index.ts";

	// Native action controls need their base styles even when no legacy UI
	// component has been loaded in this session. Theme rules refine these tokens.
	import "../../ui/controls/controls.css";
	// Keep component dependencies after base controls; EditorApp applies the theme
	// after loading this workspace. This partition preserves stylesheet registration.
	import { Result } from "effect";
	import { useAtomValue } from "effect-atom-svelte";
	import { onMount, type Snippet, untrack } from "svelte";

	import StudyIcon from "../../ui/art/StudyIcon.svelte";
	import EditorShell from "../../ui/frame/EditorShell.svelte";
	import SectionLink from "../../ui/frame/SectionLink.svelte";
	import CalendarPanel from "../calendar/CalendarPanel.svelte";
	import CharacterPanel from "../character/CharacterPanel.svelte";
	import BundlePanel from "../community/BundlePanel.svelte";
	import EventsPanel from "../events/EventsPanel.svelte";
	import FarmPanel from "../farm/FarmPanel.svelte";
	import FarmerRosterPanel from "../farmers/FarmerRosterPanel.svelte";
	import { createRuneDraft } from "../fields/field.svelte.ts";
	import type {
		ExportFeedback,
		ExportMode,
		ExportProblem,
		ExportProgress,
	} from "../files/export-workflow.ts";
	import {
		SaveExportFailed,
		SaveExportRejected,
	} from "../files/save-processing.ts";
	import LocationInspector from "../locations/LocationInspector.svelte";
	import PetsPanel from "../pets/PetsPanel.svelte";
	import ProgressPanel from "../progress/ProgressPanel.svelte";
	import RecipesPanel from "../progress/RecipesPanel.svelte";
	import QiOrdersPanel from "../quests/QiOrdersPanel.svelte";
	import QuestJournalPanel from "../quests/QuestJournalPanel.svelte";
	import RelationshipPanel from "../relationships/RelationshipPanel.svelte";
	import { getResources } from "../resources.svelte.ts";
	import { HistoryLabels, setHistoryLabels } from "../review/history-label.ts";
	import ReconstructionPanel from "../review/ReconstructionPanel.svelte";
	import ReviewPanel from "../review/ReviewPanel.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import {
		historyShortcut,
		usesAppleShortcuts,
	} from "../session/history-shortcuts.ts";
	import { sessionFeedback } from "../session/i18n/errors.svelte.ts";
	import {
		type EditorPanelPath,
		getPanelDrafts,
		setEditorPanel,
	} from "../session/panel-context.ts";
	import CommandToasts from "./CommandToasts.svelte";

	// Undo and Redo are the only consumers here. Opening the workspace alone
	// should not fetch the inventory catalogs.
	const history = setHistoryLabels(new HistoryLabels(getResources()));

	interface Props {
		languagePicker?: Snippet | undefined;
		includeProofs?: boolean;
		children?: Snippet;
		model: EditorModel;
		filename: string;
		onclose: () => void;
		ondownload: (
			mode: ExportMode,
			onProgress: (status: ExportProgress) => void,
		) => Promise<ExportFeedback>;
	}
	let {
		languagePicker,
		model,
		filename,
		onclose,
		ondownload,
		includeProofs = false,
		children,
	}: Props = $props();

	// Hooks subscribe through the nearest file provider. Keep the accessor object:
	// destructuring .current would capture a stale non-reactive value.
	const view = useAtomValue(() => model.atomBindings.view);
	// This keyed workspace mounts once per imported file. Capture the original
	// values from its initial domain view so edits and farmer selection cannot
	// rewrite the identity used to recognize the original save.
	const importedIdentity = untrack(() => {
		const initial = view.current;
		if (!initial) return undefined;
		return {
			farm: initial.farm.name,
			farmer: initial.farmerChoices[0]?.name,
			// Format on display so a language change preserves the imported date.
			date: { ...initial.calendar.date },
		};
	});
	// Routed panels follow Kit's active route. Standalone callers keep their
	// own selection and supply an explicit date draft to the Calendar panel.
	const routed = untrack(() => children !== undefined);
	const drafts = getPanelDrafts();
	let localSection = $state("calendar");
	const tab = $derived(
		routed ? (page.route.id?.slice("/editor/".length) ?? "") : localSection,
	);
	// Route IDs remain stable across language changes. The sidebar, mobile
	// menu and standalone picker all name the same sections.
	const sections = $derived({
		pets: "Pets",
		buildings: "Buildings & animals",
		community: "Community Center & Joja",
		farmers: "Farmhands",
		storage: "Storage",
		character: "Character",
		relationships: "Relationships",
		quests: "Quest journal",
		qi: "Qi orders",
		events: "Events",
		recipes: "Recipes",
		progress: "Progress",
		farm: "Farm settings",
		reconstruct: "Rebuild lost progress",
		locations: "Locations",
		review: "Review changes",
		bundles: "Bundles",
	});
	const sectionPickerId = $props.id();
	const dateDraft = routed ? undefined : createRuneDraft(() => model.dateField);
	const exportBlocked = $derived(
		drafts?.exportBlocked ?? dateDraft?.current.dirty ?? false,
	);
	// The guide links take the user away from its panel. Keep checkmarks with
	// this save so returning to the guide shows the steps already completed.
	setEditorPanel({
		reconstructionSteps: new SvelteSet<string>(),
		get model() {
			return model;
		},
	});

	let sectionsOpen = $state(false);
	let sectionsMenu = $state<HTMLDetailsElement>();
	let sectionsTrigger = $state<HTMLElement>();

	function revealCurrentSection(menu: HTMLDetailsElement) {
		if (!menu.open) return;
		const list = menu.querySelector(".section-menu-links");
		const current = list?.querySelector('[aria-current="page"]');
		if (!list || !current) return;
		const item = current.getBoundingClientRect();
		const viewport = list.getBoundingClientRect();
		// Scroll only the menu, so opening it never moves the editor viewport.
		if (item.top < viewport.top) list.scrollTop += item.top - viewport.top;
		else if (item.bottom > viewport.bottom)
			list.scrollTop += item.bottom - viewport.bottom;
	}

	function closeSections() {
		if (!sectionsOpen) return;
		// A focused link would disappear when the disclosure closes.
		if (sectionsMenu?.contains(document.activeElement))
			sectionsTrigger?.focus();
		sectionsOpen = false;
	}

	if (routed) {
		onNavigate(({ to, from }) => {
			// Navigation has passed the draft guard. Finish a field gesture
			// before Kit replaces the panel, even if it never receives blur.
			if (to?.route.id !== from?.route.id) void model.edits.endActive();
		});
		afterNavigate(closeSections);
	}

	function requestClose() {
		if (
			!drafts?.dirty ||
			window.confirm("Close the save and discard its unapplied changes?")
		)
			onclose();
	}

	function chooseSection(section: string) {
		void model.edits.endActive();
		localSection = section;
	}

	// Every step that can stop an export. Opening, writing and closing the chosen
	// file all leave it incomplete when they fail, so they share one message.
	const exportStages = $derived({
		picker: "The save picker couldn't open.",
		export: "The edited save couldn't be prepared.",
		download: "The browser couldn't start the download.",
		file: "The edited save couldn't be written to the selected file.",
	});
	const exportFailures = $derived({
		encode: "The save could not be prepared for download. Please try again.",
		readback: "The exported save could not be read back. No file was written.",
		worker:
			"The save export worker is unavailable. Please try again or reopen the save.",
	} satisfies Record<SaveExportFailed["stage"], string>);

	// The dialog describes its retained problem in the current language. A toast
	// instead takes a snapshot in the language active when the export finishes.
	function exportFailure(problem: ExportProblem) {
		if ("stage" in problem) {
			const { stage } = problem;
			return stage === "picker" || stage === "export" || stage === "download"
				? exportStages[stage]
				: exportStages.file;
		}
		const { failure } = problem;
		if (failure instanceof SaveExportFailed)
			return exportFailures[failure.stage];
		// Name the first thing to fix and count the rest. Without any detail,
		// the rejection falls back to its own diagnostic like other failures.
		const [first, ...rest] =
			failure instanceof SaveExportRejected ? failure.validation.errors : [];
		if (!first) return sessionFeedback(failure);
		const detail = diagnosticMessage(first);
		return rest.length
			? `Save file not downloaded: ${detail} (and ${rest.length} more)`
			: `Save file not downloaded: ${detail}`;
	}
	let exportOpen = $state(false);
	let exporting = $state(false);
	// Keep the step, not its caption, while the browser works on an attempt.
	let exportProgress = $state<ExportProgress>("preparing");
	const exportStatus = $derived(
		exportProgress === "choosing"
			? "Choose where to save…"
			: exportProgress === "writing"
				? "Writing save…"
				: "Preparing save…",
	);
	// Raw state keeps the typed failure recognizable to its formatter.
	let exportFeedback = $state.raw<ExportFeedback>();
	let exportNoticeId: number | undefined;
	let pickerAvailable = $state(false);

	onMount(() => {
		// Browsers without a native picker can still hand off a downloaded copy.
		pickerAvailable = "showSaveFilePicker" in window;
	});

	function showExport(open: boolean) {
		// The dialog takes ownership of its background notification on reopen.
		// Keep a failure available for recovery after closing to edit.
		if (open && exportNoticeId !== undefined) {
			model.dismissNotice(exportNoticeId);
			exportNoticeId = undefined;
		}
		if (!open && exportFeedback?.outcome !== "failed")
			exportFeedback = undefined;
		exportOpen = open;
	}

	async function runExport(mode: ExportMode) {
		if (exporting || exportBlocked) return;
		exporting = true;
		exportProgress = mode === "picker" ? "choosing" : "preparing";
		try {
			// Invoke the native picker within the confirmation click. A cancelled
			// picker restores the prior dialog state, including recovery actions.
			const feedback = await ondownload(
				mode,
				(status) => (exportProgress = status),
			);
			if (feedback.outcome === "cancelled" || feedback.outcome === "abandoned")
				return;
			// Keep failed attempts available for recovery. A background success
			// is announced once and must never stand in for a later export.
			exportFeedback =
				exportOpen || feedback.outcome === "failed" ? feedback : undefined;
			if (!exportOpen) {
				if (feedback.outcome === "failed")
					exportNoticeId = model.showNotice(
						`${exportFailure(feedback.problem)} Your edits are still open.`,
						"error",
					);
				else
					exportNoticeId = model.showNotice(
						feedback.outcome === "written"
							? "Save exported."
							: "Download started.",
						"info",
					);
			}
		} finally {
			exporting = false;
		}
	}

	// The label may wait for a catalog. If the language changes meanwhile, format
	// it again so the edit's name matches the sentence written around it.
	async function currentHistoryLabel(
		entry: Parameters<HistoryLabels["historyLabel"]>[0],
	) {
		let language: string;
		let label: string;
		do {
			language = activeLanguage.current;
			// A catalog that cannot load must not hide that the edit was undone.
			// Fall back to the label recorded with the edit.
			label = await history.historyLabel(entry).catch((cause: unknown) => {
				console.error(/* @wc-ignore */ "History label failed", cause);
				return entry.label;
			});
		} while (language !== activeLanguage.current);
		return label;
	}

	let historyNotices = Promise.resolve();
	// Buttons and shortcuts share the same history feedback. Expected failures
	// need a workspace notice because the affected field may be off-screen.
	async function performHistory(action: "undo" | "redo") {
		const result = await model.commands[action]();
		if (!result) return;
		// Commands finish in the order they were requested. Join the line here,
		// before any label loads, so the newest action's toast always ends up in
		// front even when an earlier label needed a slower catalog.
		const turn = historyNotices.then(async () => {
			if (Result.isFailure(result)) {
				model.showNotice(sessionFeedback(result.failure), "error");
				return;
			}
			if (!result.success) return;
			const label = await currentHistoryLabel(result.success);
			model.showNotice(
				action === "undo" ? `Undid: ${label}` : `Redid: ${label}`,
				"info",
			);
		});
		// One failed announcement must not silence the ones waiting behind it.
		historyNotices = turn.catch(() => {});
		await turn;
	}
	// Resolve platform hints after hydration, without browser globals during SSR.
	let appleShortcuts = $state(false);
	onMount(() => {
		appleShortcuts = usesAppleShortcuts(navigator.platform);
	});
	const undoKeys = $derived(
		appleShortcuts ? /* @wc-ignore */ "Meta+Z" : /* @wc-ignore */ "Control+Z",
	);
	const redoKeys = $derived(
		appleShortcuts
			? /* @wc-ignore */ "Meta+Shift+Z"
			: /* @wc-ignore */ "Control+Y Control+Shift+Z",
	);
	function onHistoryKey(event: KeyboardEvent) {
		const action = historyShortcut(event, appleShortcuts, document);
		if (
			!action ||
			!(action === "undo" ? view.current?.canUndo : view.current?.canRedo)
		)
			return;
		// Consume only an available save-history command. The existing command
		// boundary serializes it with edits and reports expected errors/defects.
		event.preventDefault();
		void performHistory(action);
	}
</script>

<svelte:window
	onkeydown={(event) => {
		if (
			event.key === /* @wc-ignore */ "Escape" &&
			sectionsOpen &&
			sectionsMenu?.contains(document.activeElement)
		) {
			event.preventDefault();
			closeSections();
		} else onHistoryKey(event);
	}}
/>

<div class="editor study-theme">
	{#snippet sectionLinks(mode: "links" | "mobile" | "label" | "icon")}
		{#snippet sectionLink(
			id: string,
			label: string,
			icon: import("../../ui/art/studyIcons").StudyIconName,
		)}
			{#if mode === "label"}
				{#if tab === id}{label}{/if}
			{:else if mode === "icon"}
				{#if tab === id}
					<StudyIcon
						name={icon}
						size={24}
					/>
				{/if}
			{:else}
				<SectionLink
					href={routed ? resolve(`/editor/${id}` as EditorPanelPath) : `#${id}`}
					{label}
					{icon}
					active={tab === id}
					showCurrentMarker={mode === "mobile"}
					onclick={() => {
						if (!routed) chooseSection(id);
					}}
				/>
			{/if}
		{/snippet}

		{@render sectionLink("inventory", inventoryTitle(), "inventory")}
		{@render sectionLink("pets", sections.pets, "pets")}
		{@render sectionLink("buildings", sections.buildings, "buildings")}
		{@render sectionLink("community", sections.community, "community")}
		{@render sectionLink("farmers", sections.farmers, "farmhands")}
		{@render sectionLink("storage", sections.storage, "chests")}
		{@render sectionLink("character", sections.character, "character")}
		{@render sectionLink(
			"relationships",
			sections.relationships,
			"relationships",
		)}
		{@render sectionLink("quests", sections.quests, "quests")}
		{@render sectionLink("qi", sections.qi, "qi")}
		{@render sectionLink("events", sections.events, "events")}
		{@render sectionLink("recipes", sections.recipes, "cooking")}
		{@render sectionLink("progress", sections.progress, "progress")}
		{@render sectionLink("farm", sections.farm, "farm")}
		{@render sectionLink("calendar", calendarTitle(), "calendar")}
		{@render sectionLink("reconstruct", sections.reconstruct, "rebuild")}
		{@render sectionLink("locations", sections.locations, "locations")}
		{@render sectionLink("review", sections.review, "review")}
		{#if includeProofs && !routed}
			{@render sectionLink("bundles", sections.bundles, "community")}
		{/if}
	{/snippet}
	<EditorShell onclose={requestClose}>
		{#snippet header()}
			<header class="toolbar">
				<div class="save-heading">
					<div class="app-identity">
						<AppMark />

						<strong class="study-display-font">Stardew Save Editor</strong>
					</div>

					<!-- Wrap identity parts independently on phones; retain the source
					     filename as secondary text rather than another toolbar control. -->
					{#if importedIdentity}
						<div
							class="save-identity"
							role="group"
							aria-label="Imported save"
						>
							<span>
								<span data-sentry-mask="">
									{importedIdentity.farm || "Unnamed"}
								</span>
								Farm
							</span>

							<span data-sentry-mask="">
								{importedIdentity.farmer || "Unnamed farmer"}
							</span>

							<span>{formatDate(importedIdentity.date)}</span>
						</div>
					{/if}

					<div
						class="source-file"
						data-sentry-mask=""
						title={filename}
					>
						{filename}
					</div>
				</div>
				{#if languagePicker}
					<div class="language">{@render languagePicker()}</div>
				{/if}

				<StudyDialog
					trigger="Export save"
					triggerClass="study-button--constructive study-button--filled export"
					title="Export save"
					largeTitle
					showClose={false}
					description="Save your edited game to a file. Your edits stay open in the editor."
					bind:open={() => exportOpen, showExport}
					disabled={exportBlocked}
				>
					{#if exporting}
						<p role="status">{exportStatus}</p>
					{:else if exportFeedback?.outcome === "failed"}
						<StudyAlert
							title="Export could not finish"
							tone="danger"
							live="assertive"
						>
							<p>
								{exportFailure(exportFeedback.problem)} Your edits are still open.
							</p>
						</StudyAlert>
					{:else if exportFeedback?.outcome === "written"}
						<StudyAlert
							title="Save exported"
							tone="success"
							live="polite"
						>
							<p>The edited save was written to the file you selected.</p>
						</StudyAlert>
					{:else if exportFeedback?.outcome === "download_started"}
						<StudyAlert
							title="Download started"
							tone="success"
							live="polite"
						>
							<p>Find the edited save in your browser’s downloads.</p>
						</StudyAlert>
					{/if}

					{#snippet actions(close)}
						{#if exporting}
							<!-- Closing the dialog leaves the browser attempt owned by the save. -->
							<StudyButton onclick={close}>Close</StudyButton>
						{:else}
							{#if exportFeedback?.outcome === "written" || exportFeedback?.outcome === "download_started"}
								<StudyButton onclick={close}>Done</StudyButton>
							{:else}
								{#if pickerAvailable}
									<StudyButton
										intent="constructive"
										variant="filled"
										disabled={exportBlocked}
										onclick={() => void runExport("picker")}
									>
										{exportFeedback?.outcome === "failed"
											? "Try exporting again"
											: "Choose save location"}
									</StudyButton>
								{/if}
								<StudyButton
									intent="constructive"
									variant={pickerAvailable ? "plain" : "filled"}
									disabled={exportBlocked}
									onclick={() => void runExport("download")}
								>
									Download a copy
								</StudyButton>
								<StudyButton onclick={close}>Cancel</StudyButton>
							{/if}
						{/if}
					{/snippet}
				</StudyDialog>
			</header>
		{/snippet}
		{#snippet navigation()}
			<div class="navigation-content">
				<nav
					aria-label="Editor sections"
					class="section-links"
					data-sveltekit-reset={routed ? "false" : undefined}
				>
					{@render sectionLinks("links")}
				</nav>

				{#if routed}
					<!-- A disclosure keeps the section list out of the way until
					     opened. Only a completed navigation closes it. -->
					<details
						class="section-menu"
						bind:open={sectionsOpen}
						bind:this={sectionsMenu}
						ontoggle={(event) => revealCurrentSection(event.currentTarget)}
					>
						<summary bind:this={sectionsTrigger}>
							<span class="section-menu-label">Sections</span>

							<span class="section-menu-current">
								{@render sectionLinks("label")}
							</span>
						</summary>

						<nav
							class="section-menu-links"
							aria-label="Editor sections"
							data-sveltekit-reset="false"
						>
							{@render sectionLinks("mobile")}
						</nav>
					</details>
				{:else}
					<div class="section-picker">
						<label for={sectionPickerId}>
							{@render sectionLinks("icon")}

							Section
						</label>

						<select
							id={sectionPickerId}
							class="ui-control"
							value={tab}
							onchange={(event) => chooseSection(event.currentTarget.value)}
						>
							<option value="inventory">{inventoryTitle()}</option>
							<option value="pets">{sections.pets}</option>
							<option value="buildings">{sections.buildings}</option>
							<option value="community">{sections.community}</option>
							<option value="farmers">{sections.farmers}</option>
							<option value="storage">{sections.storage}</option>
							<option value="character">{sections.character}</option>
							<option value="relationships">{sections.relationships}</option>
							<option value="quests">{sections.quests}</option>
							<option value="qi">{sections.qi}</option>
							<option value="events">{sections.events}</option>
							<option value="recipes">{sections.recipes}</option>
							<option value="progress">{sections.progress}</option>
							<option value="farm">{sections.farm}</option>
							<option value="calendar">{calendarTitle()}</option>
							<option value="reconstruct">{sections.reconstruct}</option>
							<option value="locations">{sections.locations}</option>
							<option value="review">{sections.review}</option>
							{#if includeProofs}
								<option value="bundles">{sections.bundles}</option>
							{/if}
						</select>
					</div>
				{/if}

				<!-- History belongs to editing, away from file export. Keep these targets
			     enabled through blur commits so the same click queues after the edit. -->
				<div
					class="history"
					role="group"
					aria-label="Edit history"
				>
					<span class="history-label">History</span>

					<div class="history-buttons">
						<button
							type="button"
							class="study-button"
							title={appleShortcuts ? "Undo (⌘Z)" : "Undo (Ctrl+Z)"}
							aria-keyshortcuts={undoKeys}
							disabled={!view.current?.canUndo}
							onclick={() => void performHistory("undo")}
						>
							<StudyIcon
								name="undo"
								size={20}
							/>

							Undo
						</button>

						<button
							type="button"
							class="study-button"
							title={appleShortcuts
								? "Redo (⇧⌘Z)"
								: "Redo (Ctrl+Y or Ctrl+Shift+Z)"}
							aria-keyshortcuts={redoKeys}
							disabled={!view.current?.canRedo}
							onclick={() => void performHistory("redo")}
						>
							<StudyIcon
								name="redo"
								size={20}
							/>

							Redo
						</button>
					</div>
				</div>
			</div>
		{/snippet}
		{#if children}
			<div class={{ "inventory-section": tab === "inventory" }}>
				{@render children()}
			</div>
		{:else}
			{#if tab === "inventory"}
				<div class="inventory-section">
					<ResourceView request={import("../inventory/BackpackPanel.svelte")}>
						{#snippet loading()}
							<p role="status">Loading inventory…</p>
						{/snippet}
						{#snippet ready(panel)}
							<panel.default {model} />
						{/snippet}
						{#snippet rejected()}
							<StudyAlert
								tone="danger"
								live="assertive"
								compact
							>
								<p>
									The inventory view could not be loaded. Reopen the editor to
									try again.
								</p>
							</StudyAlert>
						{/snippet}
					</ResourceView>
				</div>
			{/if}
			{#if tab === "buildings"}
				<div>
					<ResourceView request={import("../farm/BuildingsPanel.svelte")}>
						{#snippet loading()}
							<p role="status">Loading buildings…</p>
						{/snippet}
						{#snippet ready(panel)}
							<panel.default {model} />
						{/snippet}
						{#snippet rejected()}
							<StudyAlert
								tone="danger"
								live="assertive"
								compact
							>
								<p>
									The buildings view could not be loaded. Reopen the editor to
									try again.
								</p>
							</StudyAlert>
						{/snippet}
					</ResourceView>
				</div>
			{/if}

			{#if tab === "farmers" && view.current}
				<div>
					<FarmerRosterPanel
						{model}
						roster={view.current.farmerRoster}
						appearances={view.current.appearances}
					/>
				</div>
			{/if}
			{#if tab === "community"}
				<div>
					<ResourceView request={import("../community/CommunityPanel.svelte")}>
						{#snippet loading()}
							<p role="status">Loading Community Center…</p>
						{/snippet}
						{#snippet ready(panel)}
							<panel.default {model} />
						{/snippet}
						{#snippet rejected()}
							<StudyAlert
								tone="danger"
								live="assertive"
								compact
							>
								<p>
									The Community Center view could not be loaded. Reopen the
									editor to try again.
								</p>
							</StudyAlert>
						{/snippet}
					</ResourceView>
				</div>
			{/if}

			{#if tab === "storage"}
				<div>
					<ResourceView request={import("../storage/StoragePanel.svelte")}>
						{#snippet loading()}
							<p role="status">Loading storage…</p>
						{/snippet}
						{#snippet ready(panel)}
							<panel.default {model} />
						{/snippet}
						{#snippet rejected()}
							<StudyAlert
								tone="danger"
								live="assertive"
								compact
							>
								<p>
									The storage view could not be loaded. Reopen the editor to try
									again.
								</p>
							</StudyAlert>
						{/snippet}
					</ResourceView>
				</div>
			{/if}

			{#if tab === "character"}
				<div>
					<CharacterPanel
						{model}
						oninventory={() => chooseSection("inventory")}
					/>
				</div>
			{/if}
			{#if tab === "relationships"}
				<div>
					<RelationshipPanel {model} />
				</div>
			{/if}
			{#if tab === "progress"}
				<div>
					<ProgressPanel
						{model}
						onsection={chooseSection}
					/>
				</div>
			{/if}
			{#if tab === "recipes"}
				<div>
					<RecipesPanel {model} />
				</div>
			{/if}
			{#if tab === "events"}
				<div>
					<EventsPanel {model} />
				</div>
			{/if}
			{#if tab === "quests"}
				<div>
					<QuestJournalPanel {model} />
				</div>
			{/if}
			{#if tab === "qi"}
				<div>
					<QiOrdersPanel {model} />
				</div>
			{/if}
			{#if tab === "pets"}
				<div>
					<PetsPanel {model} />
				</div>
			{/if}
			{#if tab === "farm"}<div><FarmPanel {model} /></div>{/if}
			{#if tab === "calendar" && dateDraft}<div>
					<CalendarPanel
						{model}
						draft={dateDraft}
					/>
				</div>{/if}

			{#if tab === "locations"}
				<LocationInspector {model} />
			{/if}

			{#if tab === "reconstruct"}
				<div>
					<ReconstructionPanel onsection={chooseSection} />
				</div>
			{/if}
			{#if includeProofs && tab === "bundles"}
				<div>
					<BundlePanel {model} />
				</div>
			{/if}
			{#if tab === "review"}<div>
					<ReviewPanel
						{model}
						{includeProofs}
						active={tab === "review"}
					/>
				</div>{/if}
		{/if}
	</EditorShell>

	<!-- Hold passive notices in the session while the modal owns attention.
	     Keep the region mounted so the front notice can be announced on return. -->
	<CommandToasts
		{model}
		paused={exportOpen}
	/>
</div>

<style>
	/* The desktop workbench receives the parchment's available content height;
       item-specific details must scroll within it rather than resize the page. */
	@media (min-width: 1151px) {
		.inventory-section {
			height: 100%;
			min-height: 0;
		}
	}
	.section-menu,
	.section-picker {
		display: none;
	}

	.editor {
		/* Bound long rows while leaving the inventory inspector beside the grid. */
		width: min(1280px, 100%);
		margin: auto;
		/* The app has already reserved outer spacing and credits. Fill only its remainder. */
		--study-frame-height: 100%;
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
	}
	.toolbar {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 12px 24px;
		min-height: 96px;
		padding: 16px 48px 16px 20px;
	}
	.toolbar strong {
		font-size: 24px;
		line-height: 1.15;
	}
	.save-heading {
		flex: 1 1 340px;
		min-width: 0;
	}
	.app-identity {
		/* Keep the compact mark beside the name while allowing the name itself
		   to wrap on phones; the save identity remains on its own line below. */
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.save-identity {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 14px;
		font-size: 17px;
		line-height: 1.35;
		margin-top: 8px;
		overflow-wrap: anywhere;
	}
	.source-file {
		font-size: 14px;
		color: #694621;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		margin-top: 2px;
	}
	.navigation-content {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.section-links {
		/* Sections scroll independently so History never covers the last link
		   and remains reachable in short desktop windows. */
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		scrollbar-color: #a36a35 #542710;
	}
	.history {
		flex: none;
		margin-top: auto;
		padding: 12px 9px;
		border-top: 1px solid #a36a35;
		background: #542710;
		color: #ffedc9;
	}
	.history-label {
		display: block;
		font-size: 16px;
		margin-bottom: 8px;
	}
	.history-buttons {
		display: flex;
		gap: 8px;
	}
	.history-buttons button {
		flex: 1;
		min-width: 0;
		padding-inline: 8px;
		font-size: 20px;
	}

	/* Keep the save context alongside the brand when there is room. A long
	   farm name can wrap without pushing Export underneath the heading. */
	@media (width > 900px) {
		.save-heading {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr);
			column-gap: 24px;
			align-content: center;
		}
		.app-identity {
			grid-row: 1 / 3;
		}
		.save-identity {
			align-self: end;
		}
		.source-file {
			grid-column: 2;
		}
	}
	@media (width > 900px) and (pointer: fine) {
		:global(:root:has(.editor.study-theme)) {
			/* Set the scale while the editor is open so dialogs and tooltips
			   mounted in the document body inherit it alongside the workspace. */
			--editor-text-size: 18px;
			--editor-small-text-size: 16px;
			--editor-kit-heading-size: 20px;
		}

		/* Return vertical space to the document while keeping wrapped save
		   metadata and the reserved space beside the exit button. */
		.toolbar {
			gap: 8px 18px;
			min-height: 68px;
			padding-block: 6px;
		}
		.toolbar strong {
			font-size: 20px;
		}
		.save-identity {
			margin-top: 0;
			font-size: 17px;
		}
		.history {
			padding-block: 6px;
		}
		.history-label {
			margin-bottom: 4px;
		}
		.history-buttons button {
			font-size: var(--editor-text-size);
		}

		/* Give the smaller text less surrounding space. Multiline controls
		   can grow past their minimum and icon buttons keep their art box. */
		.editor :global(h1) {
			font-size: 27px;
		}
		.editor :global(h2) {
			font-size: 20px;
		}
		.editor :global(.study-button:not(.study-button--icon)),
		.editor :global(.study-input),
		.editor :global(.study-tab),
		.editor :global(.ui-control) {
			min-height: 32px;
			padding-block: 4px;
		}
		.editor :global(.study-panel:not(.study-panel--plain)) {
			padding: 14px;
		}
	}
	@media (max-width: 900px) {
		/* Make kit controls and portaled dialogs match the surrounding phone text.
		   Keep the kit's full touch targets even where desktop uses shorter rows. */
		:global(:root:has(.editor.study-theme)) {
			--editor-text-size: 18px;
			--editor-small-text-size: 17px;
			--editor-kit-heading-size: 21px;
		}
		.editor {
			--study-frame-height: auto;
		}
		.editor :global(h1) {
			font-size: 26px;
		}
		.editor :global(h2) {
			font-size: 21px;
		}
		.editor :global(.study-panel:not(.study-panel--plain)) {
			padding: 12px;
		}
		/* Reserve the top corner for Exit and share the remaining rows between
		   save metadata and Export. The filename may truncate independently. */
		.toolbar {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 2px 8px;
			padding: 8px 12px;
			min-height: 0;
		}
		.save-heading {
			display: contents;
		}
		.app-identity {
			grid-column: 1 / -1;
			padding-right: 34px;
			gap: 8px;
			min-height: 36px;
		}
		/* Keep the language control beside the title and clear of Exit. */

		.toolbar:has(.language) .app-identity {
			grid-column: 1;
			padding-right: 0;
		}
		.language {
			grid-column: 2;
			grid-row: 1;
			justify-self: end;
			margin-right: 34px;
		}
		.app-identity :global(.app-mark) {
			width: 32px;
			height: 32px;
		}
		.toolbar strong {
			font-size: 19px;
		}
		.save-identity {
			margin: 0;
			gap: 0 10px;
			font-size: 16px;
			line-height: 1.15;
		}
		.source-file {
			grid-column: 1;
			margin: 0;
			font-size: 15px;
		}
		.toolbar :global(.export) {
			grid-column: 2;
			grid-row: 2 / 4;
			min-height: 44px;
			padding-inline: 8px;
		}

		/* Keep history beside the closed menu. Give the expanded list and the
		   standalone select their own full-width row for longer section names. */
		.navigation-content {
			height: auto;
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
		}
		.section-menu[open],
		.section-picker {
			grid-column: 1 / -1;
		}
		.section-links {
			/* Only expose the mobile navigation while the sidebar is collapsed. */
			display: none;
		}
		.section-menu {
			display: block;
			color: #ffedc9;
			padding: 6px 0 6px 10px;
		}
		.section-menu[open] {
			padding-right: 10px;
		}
		.section-menu summary {
			cursor: pointer;
			min-height: 44px;
			padding: 9px 10px;
			border: 1px solid #a36a35;
			border-radius: 4px;
			background: #663616;
		}
		.section-menu summary:focus-visible {
			outline: 2px solid #ffedc9;
			outline-offset: 2px;
		}
		.section-menu-current {
			margin-inline-start: 8px;
			font-weight: bold;
		}
		.section-menu-links {
			/* Keep the menu usable in landscape and leave editor content below. */
			max-height: min(40vh, 320px);
			overflow-y: auto;
			overscroll-behavior: contain;
			margin-top: 4px;
			border: 1px solid #a36a35;
		}
		.section-picker {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr);
			align-items: center;
			gap: 12px;
			padding: 8px 12px;
			color: #ffedc9;
		}
		.section-picker label {
			display: flex;
			align-items: center;
			gap: 6px;
			font-size: 18px;
		}
		.history {
			padding: 6px 10px;
			margin: 0;
			border: 0;
			justify-self: end;
		}
		.history-label {
			display: none;
		}
		.history-buttons button {
			min-height: 44px;
			font-size: var(--editor-text-size);
		}
		.section-picker select {
			width: 100%;
			min-width: 0;
		}
	}
	@media (max-width: 600px) {
		/* The page heading identifies the section below the menu. Keep its
		   name available to screen readers and show it again when expanded. */
		.section-menu:not([open]) .section-menu-current {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		.history-buttons {
			gap: 6px;
		}
		.history-buttons button {
			padding-inline: 6px;
		}
		.editor :global(.content) {
			/* Retain the pane's safe top inset: its decorative rim overlays the
			   first 24px, including headings with no default top margin. */
			padding: 30px 20px 20px;
		}
		.editor :global(h1) {
			font-size: 24px;
		}
		.editor :global(h2) {
			font-size: 20px;
		}
		.editor :global(h3) {
			font-size: 18px;
		}
	}
	@media (max-width: 369px) {
		/* Give the title and action labels priority over decorative icons
           when the full brand would push the title onto a second line. */
		.app-identity :global(.app-mark),
		.history-buttons :global(svg) {
			display: none;
		}
		.toolbar strong {
			font-size: 17px;
		}
	}
</style>
