<script lang="ts">
	import { Result } from "effect";
	import { onDestroy, type Snippet } from "svelte";

	import AppMark from "../../ui/frame/AppMark.svelte";
	import ParchmentPane from "../../ui/frame/ParchmentPane.svelte";
	import StudyFrame from "../../ui/frame/StudyFrame.svelte";
	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../ui/kit/StudyButton.svelte";
	import {
		copySaveLocation,
		runEntryCommand,
	} from "../session/entry-operations.ts";
	import { originalBackupsId } from "./backup-link.ts";
	import BackupPanel from "./BackupPanel.svelte";

	interface Props {
		languagePicker?: Snippet | undefined;
		opening: boolean;
		status?: string;
		error: string;
		showBackups?: boolean;
		onfile: (file: File) => Promise<void>;
		onoriginal: (file: File) => Promise<void>;
		oncancel: () => void;
	}
	let {
		languagePicker,
		opening,
		status = "Opening save…",
		error,
		showBackups = false,
		onfile,
		onoriginal,
		oncancel,
	}: Props = $props();
	let backupsOpen = $state(false);
	// The old archive bookmark opens the disclosure. After opening, users
	// can close it normally because only the navigation request is tracked.
	$effect(() => {
		if (showBackups) backupsOpen = true;
	});
	let fileInput = $state<HTMLInputElement>();
	// Retain the chosen filename while loading, then clear the native selection
	// after cancellation/failure so choosing the same file can trigger change again.
	$effect(() => {
		if (!opening && fileInput) fileInput.value = "";
	});
	// True while a file is being dragged over the drop zone, for highlighting.
	let dragging = $state(false);
	// Only react to drags that carry files (not dragged text or links).
	function hasFiles(event: DragEvent): boolean {
		return (
			event.dataTransfer?.types.includes(/* @wc-ignore */ "Files") ?? false
		);
	}
	function handleDragOver(event: DragEvent) {
		// Other drags (text, links) keep their default behavior.
		if (!hasFiles(event)) return;
		// Always cancel dragover for file drags, even while an import is running:
		// an uncancelled drop would let the browser navigate to the dropped file
		// and abandon the import. handleDrop ignores the file while opening.
		event.preventDefault();
		// Show the "can drop" highlight and cursor only when a drop will be used.
		if (opening) {
			if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
			dragging = false;
			return;
		}
		dragging = true;
	}
	function handleDragLeave(event: DragEvent) {
		// dragleave also fires when moving onto a child element; only clear the
		// highlight when the pointer really leaves the zone.
		const zone = event.currentTarget as HTMLElement;
		if (
			event.relatedTarget instanceof Node &&
			zone.contains(event.relatedTarget)
		)
			return;
		dragging = false;
	}
	function handleDrop(event: DragEvent) {
		if (!hasFiles(event)) return;
		// Stop the browser from navigating to the dropped file.
		event.preventDefault();
		dragging = false;
		if (opening) return;
		// Like the picker, hand the first original File to the owner unchanged;
		// the owner validates it before backing it up.
		const file = event.dataTransfer?.files[0];
		if (file) void onfile(file);
	}
	let copying = $state(false);
	// Keep the outcome rather than its sentence so it follows a language change.
	// "denied" means the browser refused. "defect" is an unexpected failure.
	let copyOutcome = $state<"denied" | "defect" | { readonly os: string }>();
	const copyFailed = $derived(typeof copyOutcome === "string");
	const copyFeedback = $derived(
		copyOutcome === undefined
			? ""
			: copyOutcome === "denied"
				? "The path could not be copied. Select it and copy it manually."
				: copyOutcome === "defect"
					? "The path could not be copied. Please try again."
					: `Copied ${copyOutcome.os} save location.`,
	);
	let mounted = true;
	const locations = /* @wc-ignore */ [
		{ os: "Windows", path: String.raw`%appdata%\StardewValley\Saves` },
		{ os: "macOS", path: "~/Library/Application Support/StardewValley/Saves" },
		{ os: "Linux", path: "~/.config/StardewValley/Saves" },
		{
			os: "Android",
			path: "/Android/data/com.chucklefish.stardewvalley/files/Saves",
		},
	] as const;
	async function copyPath(os: string, path: string) {
		if (copying) return;
		copying = true;
		copyOutcome = undefined;
		const result = await runEntryCommand(
			copySaveLocation(path),
			() => {
				if (mounted) copyOutcome = "defect";
			},
			{
				context: "clipboard",
				message: /* @wc-ignore */ "The save location could not be copied.",
			},
		);
		// Clipboard promises cannot be canceled. A departed upload screen must not
		// install feedback into a later screen or acquire another browser action.
		if (!mounted) return;
		if (result) copyOutcome = Result.isFailure(result) ? "denied" : { os };
		copying = false;
	}
	onDestroy(() => {
		mounted = false;
	});
</script>

<!-- This is presentation for the existing file lifecycle. EditorApp continues
     to own import cancellation, validation, backup writes and session disposal. -->
<div class="entry study-theme">
	<header class="brand">
		<AppMark size={144} />

		<h1>Stardew Save Editor</h1>

		{#if languagePicker}
			<div class="language">{@render languagePicker()}</div>
		{/if}
	</header>

	<StudyFrame>
		<ParchmentPane>
			<div class="welcome">
				<section
					class="open-save"
					aria-labelledby="open-save-title"
				>
					<h2 id="open-save-title">Open your farm</h2>
					<p class="intro">
						Make yourself at home. Edit your farmer, tend to your inventory, or
						give the farm a new beginning.
					</p>

					<div
						class={["file-picker", { dragging }]}
						aria-busy={opening}
						role="presentation"
						ondragover={handleDragOver}
						ondragleave={handleDragLeave}
						ondrop={handleDrop}
					>
						<label for="farm-save">Save file</label>
						<p class="drop-hint">
							Drag your save file here, or choose it below.
						</p>
						<input
							bind:this={fileInput}
							id="farm-save"
							type="file"
							disabled={opening}
							aria-describedby="save-file-help"
							onchange={(event) => {
								// Pass the browser's original File through unchanged; the owner
								// validates it before preserving an exact original backup.
								const file = event.currentTarget.files?.[0];
								if (file) void onfile(file);
							}}
						/>
						<p id="save-file-help">
							Choose the main save from your farm’s folder, usually named like
							<code>FarmName_123456789</code>
							(not
							<code>SaveGameInfo</code>
							or a ZIP). Supports Stardew Valley 1.6.x saves; older versions cannot
							be opened.
						</p>
					</div>

					{#if opening}
						<!-- Keep the live status outside the busy controls so assistive
						     technology can announce it before import has finished. -->
						<div class="import-status">
							<p role="status">
								<span
									class="loading-mark"
									aria-hidden="true"
								></span>
								{status}
							</p>
							<StudyButton onclick={oncancel}>Cancel import</StudyButton>
						</div>
					{/if}
					{#if error}
						<StudyAlert
							title="Could not open this save"
							tone="danger"
							live="assertive"
						>
							{error}
						</StudyAlert>
					{/if}
					<details class="lost-save">
						<summary>Lost your save?</summary>

						<p>
							Check Original save backups below for a copy of your old farm. If
							you can’t find one, start a new farm in Stardew Valley and save
							your game. Open that save here, then choose <strong>
								Rebuild lost progress
							</strong>
							in the editor menu.
						</p>
					</details>
				</section>

				<aside
					class="guide"
					aria-labelledby="before-you-begin"
				>
					<h2 id="before-you-begin">Before you begin</h2>
					<ol>
						<li>
							<strong>Keep your original.</strong>
							<span>
								Up to five distinct originals are backed up in this browser.
								Keep a separate copy too.
							</span>
						</li>
						<li>
							<strong>Make it yours.</strong>
							<span>Review your changes and use Undo as you edit.</span>
						</li>
						<li>
							<strong>Take it back to the farm.</strong>
							<span>
								Export, close the game, then replace the main save. Check the
								filename for a duplicate suffix.
							</span>
						</li>
					</ol>
					<a
						href="https://github.com/colecrouter/stardew-save-editor/blob/main/SUPPORT.md"
					>
						Save locations &amp; replacement guide ↗
					</a>
				</aside>
			</div>

			<!-- Paths need the full frame width: keep system, selectable path and Copy
                 together without stretching the instruction column vertically. -->
			<details class="locations">
				<summary>Default save locations</summary>
				<p>
					Copy a path, then use the Save file picker above. Platform access
					restrictions can vary; see the guide for details.
				</p>
				<ul>
					{#each locations as location (location.os)}
						<li>
							<strong>{location.os}</strong>
							<code>{location.path}</code>
							<StudyButton
								disabled={opening || copying}
								aria-label={`Copy ${location.os} save location`}
								onclick={() => void copyPath(location.os, location.path)}
							>
								Copy path
							</StudyButton>
						</li>
					{/each}
					<li>
						<strong>iOS / iPadOS</strong>
						<span class="platform-note">
							Files → On My iPhone/iPad → Stardew Valley
						</span>
					</li>
				</ul>
				<p
					role={copyFailed ? "alert" : "status"}
					class="copy-feedback"
				>
					{copyFeedback}
				</p>
			</details>

			<!-- Load the browser archive only when requested. Archived originals
                 reopen through the same import path without creating another copy. -->
			<details
				id={originalBackupsId}
				class="archive"
				bind:open={backupsOpen}
			>
				<summary>
					Original save backups <span>
						Reopen or download an imported original
					</span>
				</summary>
				{#if backupsOpen}
					<BackupPanel
						disabled={opening}
						onopen={onoriginal}
					/>
				{/if}
			</details>
		</ParchmentPane>
	</StudyFrame>
</div>

<style>
	/* Indeterminate feedback stays honest: worker work has no reliable percent.
	   Reduced-motion users retain the text and a static visual marker. */
	.loading-mark {
		display: inline-block;
		width: 1em;
		height: 1em;
		margin-right: 0.5em;
		border: 3px solid #c5a16d;
		border-top-color: #285f30;
		border-radius: 50%;
		animation: loading-turn 1s linear infinite;
		vertical-align: middle;
	}
	@keyframes loading-turn {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.loading-mark {
			animation: none;
		}
	}
	/* Match the space above the other disclosures without adding a divider
	   inside the file picker section. */
	.lost-save {
		margin-block-start: 20px;
	}
	.locations {
		border-top: 2px solid #c5a16d;
		padding-block: 20px;
	}
	.locations summary {
		color: #285f30;
	}
	.locations p {
		color: #735436;
		font-size: 19px;
		line-height: 1.35;
	}
	.locations ul {
		list-style: none;
		padding: 0;
		margin: 16px 0;
		display: grid;
		gap: 10px;
	}
	.locations li {
		display: grid;
		grid-template-columns: 112px minmax(0, 1fr) max-content;
		align-items: center;
		gap: 16px;
		padding: 0;
	}
	.locations code {
		min-width: 0;
		max-width: 100%;
		overflow-wrap: anywhere;
		user-select: text;
	}
	.locations :global(button) {
		font-size: 17px;
		padding: 6px 10px;
	}
	.locations .platform-note {
		grid-column: 2 / -1;
		margin: 0;
	}
	.copy-feedback {
		min-height: 1.5em;
	}
	@media (max-width: 600px) {
		.locations li {
			grid-template-columns: minmax(0, 1fr) max-content;
			gap: 6px 12px;
		}
		.locations strong {
			grid-column: 1;
			grid-row: 1;
		}
		.locations :global(button) {
			grid-column: 2;
			grid-row: 1;
		}
		.locations code,
		.locations .platform-note {
			grid-column: 1 / -1;
			grid-row: 2;
		}
	}

	.entry {
		max-width: 1100px;
		margin: 20px auto 24px;
	}
	.brand {
		display: flex;
		/* Share a line on laptops so the file picker stays above the fold. */
		justify-content: center;
		gap: 16px;
		align-items: center;
		text-align: center;
		margin: 0 24px 16px;
		color: #fff1d0;
		text-shadow: 2px 3px #362811;
	}
	.brand :global(.app-mark) {
		width: 96px;
		height: 96px;
	}
	/* Balance the picker with space on the left so the brand stays centered. */
	.brand:has(.language) {
		position: relative;
		padding-inline: 140px;
	}
	.language {
		position: absolute;
		right: 0;
		text-shadow: none;
	}
	/* Over the sky, echo the title's cream lettering and let the scenery
	   show through. Keep the open native menu on opaque parchment. */
	.language :global(select.study-input) {
		background: rgb(14 40 62 / 72%);
		border-color: rgb(255 241 208 / 45%);
		color: #fff1d0;
	}
	.language :global(select.study-input:is(:hover, :focus-visible)) {
		background: rgb(14 40 62 / 90%);
		border-color: #fff1d0;
		outline-color: #fff1d0;
	}
	.language :global(option) {
		background: var(--study-paper-light);
		color: var(--study-ink);
	}
	@media (max-width: 900px) {
		.brand:has(.language) {
			padding-inline: 52px;
		}
	}
	.brand h1 {
		margin: 0;
		font-size: clamp(26px, 5vw, 42px);
	}
	.welcome {
		display: grid;
		grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
		gap: 36px;
		padding: 4px 4px 28px;
	}
	h2 {
		margin: 0 0 16px;
	}
	p {
		margin: 0;
	}
	.intro {
		font-size: 21px;
		margin-bottom: 16px;
	}
	.file-picker {
		background: #fff1cf;
		border: 2px solid #ba8e53;
		padding: 20px;
		display: grid;
		gap: 12px;
	}
	/* Dashed border signals a drop zone; it turns solid green while a file hovers. */
	.file-picker {
		border-style: dashed;
	}
	.file-picker.dragging {
		border-style: solid;
		border-color: #285f30;
		background: #e6f0c8;
	}
	.drop-hint {
		color: #735436;
		font-size: 19px;
	}
	label {
		font-size: 24px;
	}
	input {
		width: 100%;
		min-width: 0;
		font: inherit;
		color: #694621;
	}
	input::file-selector-button {
		font: inherit;
		background: #35763a;
		color: #fff8e8;
		border: 2px solid #234e28;
		border-radius: 0;
		padding: 10px 14px;
		margin: 0 12px 8px 0;
		min-height: 44px;
		cursor: pointer;
	}
	input:focus-visible {
		outline: 3px solid #176fb4;
		outline-offset: 4px;
	}
	input:disabled {
		opacity: 0.6;
	}
	#save-file-help {
		color: #735436;
		font-size: 19px;
		line-height: 1.35;
	}
	.guide {
		padding-left: 28px;
		border-left: 2px solid #c5a16d;
	}
	.guide h2 {
		font-size: 23px;
	}
	ol {
		margin: 0 0 20px;
		padding-left: 28px;
		display: grid;
		gap: 18px;
	}
	li {
		padding-left: 4px;
	}
	li strong,
	li span {
		display: block;
	}
	li span {
		color: #735436;
		font-size: 19px;
		margin-top: 4px;
	}
	a {
		color: #285f30;
		text-underline-offset: 4px;
	}
	a:focus-visible,
	summary:focus-visible {
		outline: 3px solid #176fb4;
		outline-offset: 4px;
	}
	.import-status {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 16px 0;
	}
	.archive {
		border-top: 2px solid #c5a16d;
		padding-top: 20px;
	}
	summary {
		cursor: pointer;
		font-size: 24px;
		min-height: 44px;
	}
	summary span {
		font-size: 19px;
		color: #735436;
		margin-left: 12px;
	}
	@media (max-width: 750px) {
		.entry {
			margin-top: 12px;
		}
		.brand {
			flex-direction: column;
			gap: 6px;
		}
		/* Align with the mark above the full-width title on phones. */
		.brand:has(.language) {
			padding-inline: 0;
		}
		.language {
			top: 10px;
		}
		.brand :global(.app-mark) {
			width: 64px;
			height: 64px;
		}
		.welcome {
			grid-template-columns: minmax(0, 1fr);
			gap: 24px;
		}
		.guide {
			border-left: 0;
			border-top: 2px solid #c5a16d;
			padding: 24px 0 0;
		}
		.file-picker {
			padding: 14px;
		}
		summary span {
			display: block;
			margin: 6px 0 0 20px;
		}
		.intro {
			font-size: 19px;
		}
	}
</style>
