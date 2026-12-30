<script lang="ts">
	import { Effect, type Layer, Result } from "effect";
	import { RegistryProvider } from "effect-atom-svelte";
	import { type ComponentProps, onDestroy, type Snippet, tick } from "svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import {
		runBackupCommand,
		writeOriginalBackup,
	} from "../files/backup-operations.ts";
	import {
		type ExportFeedback,
		type ExportMode,
		startEditorExport,
	} from "../files/export-workflow.ts";
	import { diagnosticMessage } from "../files/i18n/diagnostics.svelte.ts";
	import { describeImportError } from "../files/i18n/import.svelte.ts";
	import {
		SaveExportFailed,
		SaveExportRejected,
		type SaveProcessor,
	} from "../files/save-processing.ts";
	import { SaveReadError } from "../files/save-service.ts";
	import UploadPanel from "../files/UploadPanel.svelte";
	import { openEditorBlob } from "../session/editor-model.ts";
	import EditorWorkspace from "./EditorWorkspace.svelte";

	// Apply theme refinements after EditorWorkspace registers native control styles.
	import "../../ui/frame/study-theme.css";

	interface Props {
		languagePicker?: Snippet | undefined;
		includeProofs?: boolean;
		children?: Snippet<
			[Omit<ComponentProps<typeof EditorWorkspace>, "children">]
		>;
		showBackups?: boolean;
		backupOriginal?: (file: File) => Promise<void>;
		processingLayer: Layer.Layer<SaveProcessor>;
	}
	let {
		languagePicker,
		includeProofs = false,
		showBackups = false,
		backupOriginal,
		processingLayer,
		children,
	}: Props = $props();
	let active = $state.raw<Awaited<ReturnType<typeof openEditorBlob>>>();
	let filename = $state("");
	let opening = $state(false);
	// Keep the phase independent of the language while an import is in flight.
	let phase = $state<"reading" | "opening" | "backup">("opening");
	const openingStatus = $derived(
		phase === "reading"
			? "Reading save…"
			: phase === "backup"
				? "Backing up original save…"
				: "Opening save…",
	);
	let importController: AbortController | undefined;
	// Retain the typed failure so changing languages can redraw recovery advice.
	let readError = $state<SaveReadError>();
	let error = $state("");
	let downloading = false;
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
		downloading = false;
		downloadController.abort();
		downloadController = new AbortController();
		await tick();
		await previous?.close();
	}
	async function close() {
		generation++;
		opening = false;
		readError = undefined;
		error = "";
		await detach();
	}
	// Replacement releases the previous file before acquiring the next one.
	// If the result is stale, close the newly acquired session immediately.
	async function load(file: File, saveBackup = true) {
		const token = ++generation;
		opening = true;
		phase = "reading";
		readError = undefined;
		error = "";
		await detach();
		if (token !== generation) return;
		const controller = new AbortController();
		importController = controller;
		try {
			// Send the original file to the processing worker; it opens a byte stream.
			if (token !== generation) return;
			phase = "opening";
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
			// Back up only a successfully decoded import. Failure must not block
			// editing; retain the original selected file and surface the warning.
			if (saveBackup && backupOriginal) {
				phase = "backup";
				const result = await runBackupCommand(
					writeOriginalBackup(file, backupOriginal),
					() => {
						if (token === generation)
							error =
								"The backup action could not be completed. Please try again.";
					},
				);
				if (token === generation && result && Result.isFailure(result))
					error =
						"The original file could not be backed up. Keep a separate copy before exporting.";
			}
		} catch (cause) {
			if (token === generation) {
				if (cause instanceof SaveReadError) readError = cause;
				else {
					console.error(/* @wc-ignore */ "Save import failed", cause);
					error = "The save could not be opened. Please try again.";
				}
			}
		} finally {
			if (importController === controller) importController = undefined;
			if (token === generation) opening = false;
		}
	}
	// The file owner guards browser work and cancellation. The dialog receives
	// an outcome only from the session that started the attempt.
	async function download(
		mode: ExportMode,
		onProgress: (status: string) => void,
	): Promise<ExportFeedback> {
		const current = active;
		if (!current || downloading) return { outcome: "abandoned" };
		downloading = true;
		try {
			const result = await Effect.runPromise(
				startEditorExport(
					filename,
					mode,
					downloadController.signal,
					current.model.commands.export,
					(status) => {
						if (active === current)
							onProgress(
								status === "writing" ? "Writing save…" : "Preparing save…",
							);
					},
				),
			);
			if (active !== current) return { outcome: "abandoned" };
			if (result.outcome === "export_rejected") {
				// Translate known worker failures while keeping the original diagnostic
				// for unrelated failures and individual validation rules.
				const failure = result.result.failure;
				if (failure instanceof SaveExportFailed) {
					const message =
						failure.stage === "worker"
							? "The save export worker is unavailable. Please try again or reopen the save."
							: failure.stage === "readback"
								? "The exported save could not be read back. No file was written."
								: "The save could not be prepared for download. Please try again.";
					return { outcome: "failed", message };
				}
				if (failure instanceof SaveExportRejected) {
					// Keep the report available to the dialog if the locale changes.
					return {
						outcome: "failed",
						message: failure.message,
						issues: failure.validation.errors,
					};
				}
				return {
					outcome: "failed",
					message: failure.message,
				};
			}
			if (result.outcome !== "failed") return { outcome: result.outcome };

			const message =
				result.stage === "picker"
					? "The save picker couldn't open."
					: result.stage === "export"
						? "The edited save couldn't be prepared."
						: result.stage === "download"
							? "The browser couldn't start the download."
							: "The edited save couldn't be written to the selected file.";
			return {
				outcome: "failed",
				message,
			};
		} finally {
			if (active === current) downloading = false;
		}
	}

	onDestroy(() => {
		generation++;
		void detach();
	});
</script>

<div class={["editor-application", { "has-session": !!active }]}>
	{#if active}
		{#if opening}
			<p role="status">{openingStatus}</p>
		{/if}
		{#if error}
			<StudyAlert
				tone="danger"
				live="assertive"
				compact
			>
				<p>{error}</p>
			</StudyAlert>
		{/if}
		{#if active.model.loadValidation.errors.length || active.model.loadValidation.warnings.length}
			<details class="validation">
				<summary>Imported save has existing problems</summary>
				<ul>
					<!-- Diagnostic positions preserve repeated messages within this immutable load report. -->
					{#each [...active.model.loadValidation.errors, ...active.model.loadValidation.warnings] as problem, index (index)}
						<li>
							{diagnosticMessage(problem)}
						</li>
					{/each}
				</ul>
				<p>
					Viewing does not change these fields. Export is blocked if definite
					errors remain.
				</p>
			</details>
		{/if}
		<!-- Each keyed mount retains its own session until Svelte removes it.
		     Clearing active must not invalidate the old workspace's props. -->
		{#each [active] as session (session)}
			<RegistryProvider registry={session.model.atomBindings.registry}>
				{const workspace = $derived({
					languagePicker,
					model: session.model,
					includeProofs,
					filename,
					onclose: () => void close(),
					ondownload: download,
				})}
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
			{languagePicker}
			{opening}
			status={openingStatus}
			error={readError ? describeImportError(readError) : error}
			{showBackups}
			onfile={(file) => load(file)}
			onoriginal={(file) => load(file, false)}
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
</style>
