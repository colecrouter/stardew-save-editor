<script lang="ts">
	import { Effect, type Layer, Result } from "effect";
	import { RegistryProvider } from "effect-atom-svelte";
	import { type ComponentProps, onDestroy, type Snippet, tick } from "svelte";

	import {
		runBackupCommand,
		writeOriginalBackup,
	} from "../files/backup-operations.ts";
	import { chooseSaveDestination } from "../files/downloadSave.ts";
	import { startEditorExport } from "../files/export-workflow.ts";
	import {
		buildPlayStationZip,
		type PlayStationAnalysis,
		playStationZipName,
	} from "../files/playstation/playstation-save.ts";
	import type { SaveProcessor } from "../files/save-processing.ts";
	import { describeImportError, SaveReadError } from "../files/save-service.ts";
	import UploadPanel from "../files/UploadPanel.svelte";
	import { openEditorBlob } from "../session/editor-model.ts";
	import EditorWorkspace from "./EditorWorkspace.svelte";

	// Apply theme refinements after EditorWorkspace registers native control styles.
	import "../../ui/frame/study-theme.css";

	interface Props {
		includeProofs?: boolean;
		children?: Snippet<
			[Omit<ComponentProps<typeof EditorWorkspace>, "children">]
		>;
		showBackups?: boolean;
		backupOriginal?: (file: File) => Promise<void>;
		processingLayer: Layer.Layer<SaveProcessor>;
	}
	let {
		includeProofs = false,
		showBackups = false,
		backupOriginal,
		processingLayer,
		children,
	}: Props = $props();
	let active = $state.raw<Awaited<ReturnType<typeof openEditorBlob>>>();
	let filename = $state("");
	let opening = $state(false);
	let openingStatus = $state("Opening save…");
	let importController: AbortController | undefined;
	let error = $state("");
	let downloadError = $state("");
	let offerDownloadCopy = $state(false);
	let downloading = $state(false);
	let downloadStatus = $state("");
	// Set when the open save is a farm from a decrypted PlayStation container. The
	// container is kept so the edited farm can be put back alongside the others.
	let playstation = $state.raw<{
		analysis: Extract<PlayStationAnalysis, { kind: "decrypted" }>;
		folder: string;
	}>();
	// Name of the last PS4 ZIP handed to the browser, to show the encryption step.
	let playstationDownloaded = $state("");
	// File reads cannot be canceled reliably. A generation token prevents an older
	// import from installing its session after replacement, cancellation or unmount.
	let generation = 0;
	// A closing screen cancels a pending picker/export. Download URLs have their
	// own bounded timer so a just-started Safari stream is not revoked on close.
	let downloadController = new AbortController();
	// All release paths detach consumers before disposing their borrowed registry.
	// Keeping this ordering in one helper avoids drift between close/replacement.
	async function detach() {
		// Import owns a worker before active exists. Cancel that acquisition too;
		// its rejected openEditorBlob promise closes the not-yet-installed file scope.
		importController?.abort();
		importController = undefined;
		const previous = active;
		previous?.model.stopAcceptingCommands();
		active = undefined;
		// The PlayStation source belongs to the session being released.
		playstation = undefined;
		playstationDownloaded = "";
		downloadController.abort();
		downloadController = new AbortController();
		await tick();
		await previous?.close();
	}
	async function close() {
		generation++;
		opening = false;
		downloading = false;
		error = "";
		downloadError = "";
		offerDownloadCopy = false;
		await detach();
	}
	// Replacement releases the previous file before acquiring the next one.
	// If the result is stale, close the newly acquired session immediately.
	async function load(
		file: File,
		saveBackup = true,
		source?: typeof playstation,
	) {
		const token = ++generation;
		opening = true;
		openingStatus = "Reading save…";
		error = "";
		downloadError = "";
		offerDownloadCopy = false;
		await detach();
		if (token !== generation) return;
		const controller = new AbortController();
		importController = controller;
		try {
			// Send the original file to the processing worker; it opens a byte stream.
			if (token !== generation) return;
			openingStatus = "Opening save…";
			const opened = await openEditorBlob(
				processingLayer,
				file,
				{},
				{ includeProofs, signal: controller.signal },
			);
			if (token !== generation) {
				await opened.close();
				return;
			}
			active = opened;
			filename = file.name;
			playstation = source;
			// Back up only a successfully decoded import. Failure must not block
			// editing; retain the original selected file and surface the warning.
			if (saveBackup && backupOriginal) {
				openingStatus = "Backing up original save…";
				const result = await runBackupCommand(
					writeOriginalBackup(file, backupOriginal),
					(message) => {
						if (token === generation) error = message;
					},
				);
				if (token === generation && result && Result.isFailure(result))
					error = result.failure.message;
			}
		} catch (cause) {
			if (token === generation) {
				if (cause instanceof SaveReadError) error = describeImportError(cause);
				else {
					console.error("Save import failed", cause);
					error = "The save could not be opened. Please try again.";
				}
			}
		} finally {
			if (importController === controller) importController = undefined;
			if (token === generation) opening = false;
		}
	}
	// Keep feedback owned by the same session, even if a browser operation
	// settles after the user closes or replaces the save.
	async function download(mode: "picker" | "download" = "picker") {
		const current = active;
		if (!current || downloading) return;
		downloading = true;
		downloadStatus =
			mode === "picker" ? "Choose where to save…" : "Preparing save…";
		try {
			const result = await Effect.runPromise(
				startEditorExport(
					filename,
					mode,
					downloadController.signal,
					current.model.commands.export,
					(status) => {
						if (active === current) downloadStatus = status;
					},
				),
			);
			if (active !== current) return;
			switch (result.outcome) {
				case "export_rejected":
					// The workspace renders command failures. Copy runs outside
					// its action handler, so publish its validation failure here.
					if (mode === "download")
						downloadError = result.result.failure.message;
					return result.result;
				case "written":
				case "download_started":
					downloadError = "";
					offerDownloadCopy = false;
					return;
				case "failed":
					// A browser download is an alternate route for native file failures.
					offerDownloadCopy =
						result.stage !== "export" && result.stage !== "download";
					switch (result.stage) {
						case "picker":
							downloadError = "The save picker couldn't open.";
							break;
						case "export":
							downloadError = "The edited save couldn't be prepared.";
							break;
						case "download":
							downloadError = "The browser couldn't start the download.";
							break;
						default:
							downloadError =
								"The edited save couldn't be written to the selected file.";
					}
					return;
				// Leave existing recovery visible if the user cancels a retry.
				case "cancelled":
				case "abandoned":
					return;
			}
		} finally {
			if (active === current) downloading = false;
		}
	}

	// Export the edited farm and put it back into its PlayStation container as a
	// ZIP, ready for the same tool to encrypt. It shares the export button's busy
	// state and recovery messages so the two can't run at once.
	async function downloadPlayStation() {
		const current = active;
		const source = playstation;
		if (!current || !source || downloading) return;
		downloading = true;
		downloadStatus = "Preparing PS4 save…";
		try {
			const result = await current.model.commands.export();
			// null means the session handled cancellation or a defect itself.
			if (!result || active !== current) return;
			if (Result.isFailure(result)) {
				downloadError = result.failure.message;
				return;
			}
			const name = playStationZipName(source.analysis, source.folder);
			const zip = buildPlayStationZip(
				source.analysis,
				source.folder,
				result.success,
			);
			// A plain download: the save picker only offers save-file types, and the
			// ZIP is a new file next to the user's original export, not a replacement.
			const destination = await chooseSaveDestination(
				name,
				downloadController.signal,
				"download",
			);
			const started = await destination?.write(
				new Blob([new Uint8Array(zip)], {
					type: "application/zip",
				}),
			);
			if (started && active === current) {
				downloadError = "";
				offerDownloadCopy = false;
				playstationDownloaded = name;
			}
		} catch (cause) {
			console.error("PlayStation download failed", cause);
			if (active === current)
				downloadError = "The PS4 save couldn't be prepared.";
		} finally {
			if (active === current) downloading = false;
		}
	}

	onDestroy(() => {
		generation++;
		void detach();
	});
</script>

<div
	class="editor-application"
	class:has-session={!!active}
>
	{#if active}
		{#if opening}
			<p role="status">{openingStatus}</p>
		{/if}
		{#if error}
			<p role="alert">{error}</p>
		{/if}
		{#if active.model.loadValidation.errors.length || active.model.loadValidation.warnings.length}
			<details class="validation">
				<summary>Imported save has existing problems</summary>
				<ul>
					<!-- Diagnostic positions preserve repeated messages within this immutable load report. -->
					{#each [...active.model.loadValidation.errors, ...active.model.loadValidation.warnings] as problem, index (index)}
						<li>
							{problem}
						</li>
					{/each}
				</ul>
				<p>
					Viewing does not change these fields. Export is blocked if definite
					errors remain.
				</p>
			</details>
		{/if}
		{#if playstation}
			<!-- The PlayStation route ends outside the editor: the ZIP goes back to
			     the decryption tool for encryption, so the next step is spelled out. -->
			<section
				class="playstation-export study-theme"
				aria-label="PlayStation 4 save"
			>
				<p>
					<strong>PlayStation 4 save.</strong>
					When you're done, download the edited container and encrypt it with the
					tool that decrypted it.
				</p>

				<button
					type="button"
					class="study-button study-button--constructive study-button--filled"
					disabled={downloading}
					aria-busy={downloading}
					onclick={() => void downloadPlayStation()}
				>
					Download for PS4
				</button>

				{#if playstationDownloaded}
					<p
						class="playstation-next"
						role="status"
					>
						Downloaded <code>{playstationDownloaded}</code>
						. Next, encrypt it
						{#if playstation.analysis.accountId}
							with account ID <code>{playstation.analysis.accountId}</code>
						{/if}
						and copy the result back to your console from USB.
					</p>
				{/if}
			</section>
		{/if}
		<!-- Each keyed mount retains its own session until Svelte removes it.
		     Clearing active must not invalidate the old workspace's props. -->
		{#each [active] as session (session)}
			<RegistryProvider registry={session.model.atomBindings.registry}>
				{@const workspace = {
					model: session.model,
					includeProofs,
					downloading,
					downloadStatus,
					downloadError,
					offerDownloadCopy,
					filename,
					onclose: () => void close(),
					ondownload: download,
					ondismissdownloaderror: () => {
						// Dismiss only the feedback so the user can keep editing.
						downloadError = "";
						offerDownloadCopy = false;
					},
				}}
				<!-- The route supplies the shell and outlet inside this save's registry.
				     Standalone callers use the workspace's local panel controls. -->
				{#if children}
					{@render children(workspace)}
				{:else}
					<EditorWorkspace {...workspace} />
				{/if}
			</RegistryProvider>
		{/each}
	{:else}
		<UploadPanel
			{opening}
			status={openingStatus}
			{error}
			{showBackups}
			onfile={(file) => load(file)}
			onoriginal={(file) => load(file, false)}
			onplaystation={(file, source) => void load(file, true, source)}
			oncancel={() => void close()}
		/>
	{/if}
</div>

<style>
	.editor-application {
		/* The flex parent's centered children otherwise shrink to intrinsic content.
		   Opening a catalog must not resize the frame or move every slot. */
		width: 100%;
		min-width: 0;
		padding: 8px;
	}
	@media (min-width: 901px) {
		/* Alerts and validation keep their natural height; the frame takes the rest. */
		.has-session {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-height: 0;
		}
	}
	[role="alert"] {
		color: #8a1c19;
	}
	.playstation-export {
		/* Clear the repository ribbon fixed in the page's top-left corner. */
		padding-inline-start: calc(14px + 3rem);
		font-family: "VT323", "Trebuchet MS", sans-serif;
		font-size: 20px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 16px;
		margin-bottom: 8px;
		padding-block: 6px;
		padding-inline-end: 14px;
		background: #fff1cf;
		border: 2px solid #ba8e53;
		color: #5b3b1c;
	}
	.playstation-export p {
		margin: 0;
		flex: 1 1 320px;
	}
	/* The next step names a long file; give it the full row under the button. */
	.playstation-export .playstation-next {
		flex-basis: 100%;
	}
	.playstation-export code {
		overflow-wrap: anywhere;
		user-select: text;
	}
</style>
