<script lang="ts">
	import StudyAlert from "../../../ui/kit/StudyAlert.svelte";
	import StudyButton from "../../../ui/kit/StudyButton.svelte";
	import { entriesFromDrop, entriesFromFiles } from "./playstation-files.ts";
	import {
		analysePlayStationFiles,
		type PlayStationAnalysis,
		type PlayStationEntry,
		type PlayStationFarm,
	} from "./playstation-save.ts";

	type Decrypted = Extract<PlayStationAnalysis, { kind: "decrypted" }>;

	interface Props {
		/** True while the editor is opening a save; the panel stays inert meanwhile. */
		disabled: boolean;
		/** Open one farm's main save in the editor, remembering where it came from. */
		onopen: (
			file: File,
			source: { analysis: Decrypted; folder: string },
		) => void;
	}
	let { disabled, onopen }: Props = $props();

	// The panel walks the user through three states: nothing dropped yet, an
	// encrypted export that needs a decryption tool first, or a decrypted container
	// whose farms can be picked. Reading and errors overlay whichever state applies.
	let analysis = $state.raw<PlayStationAnalysis>();
	let reading = $state(false);
	let readError = $state("");
	let dragging = $state(false);

	async function analyse(read: () => Promise<PlayStationEntry[]>) {
		reading = true;
		readError = "";
		try {
			const result = analysePlayStationFiles(await read());
			// Unrecognised drops keep the previous result so a mistaken drop doesn't
			// lose a farm list the user has already loaded.
			if (result.kind === "unrecognised") readError = result.reason;
			else analysis = result;
		} catch (cause) {
			console.error("PlayStation save could not be read", cause);
			readError =
				"These files could not be read. If it's a ZIP, check it opens on your computer and try again.";
		} finally {
			reading = false;
		}
	}

	// Only react to drags that carry files, like the main save drop zone.
	function hasFiles(event: DragEvent): boolean {
		return event.dataTransfer?.types.includes("Files") ?? false;
	}
	function handleDragOver(event: DragEvent) {
		if (!hasFiles(event)) return;
		// Always cancel file dragover so a drop can't navigate away from the editor.
		event.preventDefault();
		dragging = !disabled && !reading;
		if (!dragging && event.dataTransfer) event.dataTransfer.dropEffect = "none";
	}
	function handleDragLeave(event: DragEvent) {
		const zone = event.currentTarget as HTMLElement;
		if (
			event.relatedTarget instanceof Node &&
			zone.contains(event.relatedTarget)
		)
			return;
		dragging = false;
	}
	function handleDrop(event: DragEvent) {
		if (!hasFiles(event) || !event.dataTransfer) return;
		event.preventDefault();
		dragging = false;
		if (disabled || reading) return;
		// entriesFromDrop captures the dropped items synchronously before awaiting.
		const transfer = event.dataTransfer;
		void analyse(() => entriesFromDrop(transfer));
	}
	function handlePick(event: Event & { currentTarget: HTMLInputElement }) {
		const files = [...(event.currentTarget.files ?? [])];
		// Clear the selection so picking the same folder or ZIP again re-reads it.
		event.currentTarget.value = "";
		if (files.length) void analyse(() => entriesFromFiles(files));
	}

	function openFarm(decrypted: Decrypted, farm: PlayStationFarm) {
		const main = decrypted.entries.find(
			(entry) =>
				entry.path === `${decrypted.root}${farm.folder}/${farm.folder}`,
		);
		if (!main) return;
		// The editor's normal import already inflates zlib-compressed saves, so the
		// console's main save goes in as-is, named like a PC save file.
		// Copy into a plain ArrayBuffer-backed array, which Blob parts require.
		onopen(new File([new Uint8Array(main.bytes)], farm.folder), {
			analysis: decrypted,
			folder: farm.folder,
		});
	}

	const gold = new Intl.NumberFormat();
	const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
</script>

<!-- PlayStation saves can't be decrypted in a browser. This panel recognises an
     encrypted export, points to the tools that decrypt it, and opens farms from the
     decrypted container. EditorApp owns the session and the PS4 download. -->
<section
	class="playstation"
	aria-labelledby="playstation-title"
>
	<h2 id="playstation-title">PlayStation 4 save</h2>

	<ol class="steps">
		<li>
			<strong>Decrypt.</strong>
			Copy the save to USB from your console, then decrypt it with
			<a
				href="https://garlicsaves.com"
				rel="noreferrer"
				target="_blank"
			>
				GarlicSaves
			</a>
			, Save Wizard or Apollo Save Tool.
		</li>

		<li>
			<strong>Choose a farm.</strong>
			Drop the decrypted folder or ZIP here and pick the farm to edit.
		</li>

		<li>
			<strong>Re-encrypt.</strong>
			After editing, use
			<em>Download for PS4</em>
			and encrypt that ZIP with the same tool, using your account ID.
		</li>
	</ol>

	<div
		class="drop-zone"
		class:dragging
		aria-busy={reading}
		role="presentation"
		ondragover={handleDragOver}
		ondragleave={handleDragLeave}
		ondrop={handleDrop}
	>
		<p class="drop-hint">
			Drag the PS4 folder or its ZIP here, or choose one below.
		</p>

		<div class="pickers">
			<label class="picker">
				<span>Choose ZIP</span>

				<input
					type="file"
					accept=".zip,application/zip"
					disabled={disabled || reading}
					onchange={handlePick}
				/>
			</label>

			<label class="picker">
				<span>Choose folder</span>

				<input
					type="file"
					webkitdirectory
					disabled={disabled || reading}
					onchange={handlePick}
				/>
			</label>
		</div>

		{#if reading}
			<p role="status">Reading PlayStation save…</p>
		{/if}
	</div>

	{#if readError}
		<StudyAlert
			title="Could not use these files"
			tone="danger"
			live="assertive"
		>
			{readError}
		</StudyAlert>
	{/if}

	{#if analysis?.kind === "encrypted"}
		<StudyAlert
			title="This save is still encrypted"
			tone="warning"
		>
			<p>
				Decrypt it first with GarlicSaves, Save Wizard or Apollo Save Tool, then
				drop the decrypted folder or ZIP here. Upload both files below to the
				decryption tool.
			</p>

			<ul class="encrypted">
				{#each analysis.saves as save (`${save.titleId}/${save.saveName}`)}
					<li>
						<code>{save.saveName}</code>
						and
						<code>{save.saveName}.bin</code>
						· {save.titleId || "Unknown title"} · key set {save.keyset}
						{#if save.accountId}
							· account ID <code>{save.accountId}</code>
						{/if}
					</li>
				{/each}
			</ul>
		</StudyAlert>
	{:else if analysis?.kind === "decrypted"}
		{@const decrypted = analysis}
		<div class="farms">
			<p class="farm-source">
				{decrypted.farms.length === 1
					? "1 farm"
					: `${decrypted.farms.length} farms`}
				found
				{#if decrypted.titleId}
					in <code>{decrypted.titleId}</code>
				{/if}
				{#if decrypted.accountId}
					· account ID <code>{decrypted.accountId}</code>
				{/if}
			</p>

			<table>
				<thead>
					<tr>
						<th scope="col">Farm</th>

						<th scope="col">Created</th>

						<th scope="col">Gold</th>

						<th scope="col">Date</th>

						<th scope="col"><span class="visually-hidden">Action</span></th>
					</tr>
				</thead>

				<tbody>
					{#each decrypted.farms as farm (farm.folder)}
						<tr>
							<th scope="row">
								{farm.farmName ?? farm.folder} Farm
								{#if farm.farmerName}
									<span class="farmer">{farm.farmerName}</span>
								{/if}
							</th>

							<td>{farm.created ? date.format(farm.created) : "—"}</td>

							<td>
								{farm.money === undefined ? "—" : `${gold.format(farm.money)}g`}
							</td>

							<td>
								{#if farm.season && farm.day !== undefined}
									{farm.season}
									{farm.day}{#if farm.year !== undefined}, Year {farm.year}{/if}
								{:else}
									—
								{/if}
							</td>

							<td>
								<StudyButton
									intent="constructive"
									variant="filled"
									{disabled}
									aria-label={`Edit ${farm.farmName ?? farm.folder} Farm (${farm.farmerName ?? farm.folder})`}
									onclick={() => openFarm(decrypted, farm)}
								>
									Edit
								</StudyButton>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style>
	.playstation {
		border-top: 2px solid #c5a16d;
		padding-block: 20px;
		display: grid;
		gap: 14px;
	}
	h2 {
		margin: 0;
	}
	.steps {
		margin: 0;
		padding-left: 28px;
		display: grid;
		gap: 6px;
		color: #735436;
		font-size: 19px;
	}
	.steps strong {
		color: inherit;
	}
	a {
		color: #285f30;
		text-underline-offset: 4px;
	}
	/* Same dashed drop-zone language as the main save picker. */
	.drop-zone {
		background: #fff1cf;
		border: 2px dashed #ba8e53;
		padding: 16px 20px;
		display: grid;
		gap: 12px;
	}
	.drop-zone.dragging {
		border-style: solid;
		border-color: #285f30;
		background: #e6f0c8;
	}
	.drop-hint {
		margin: 0;
		color: #735436;
		font-size: 19px;
	}
	.pickers {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
	}
	/* Show each native input as a labelled button; the label keeps it clickable. */
	.picker {
		position: relative;
		background: #35763a;
		color: #fff8e8;
		border: 2px solid #234e28;
		padding: 10px 14px;
		min-height: 44px;
		cursor: pointer;
	}
	.picker:focus-within {
		outline: 3px solid #176fb4;
		outline-offset: 4px;
	}
	.picker input {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: pointer;
	}
	.picker:has(input:disabled) {
		opacity: 0.6;
		cursor: default;
	}
	.encrypted {
		margin: 8px 0 0;
		padding-left: 20px;
	}
	code {
		overflow-wrap: anywhere;
		user-select: text;
	}
	.farm-source {
		margin: 0 0 8px;
		color: #735436;
		font-size: 19px;
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th,
	td {
		text-align: left;
		padding: 8px 10px;
		border-bottom: 1px solid #d9b98a;
		vertical-align: middle;
	}
	thead th {
		color: #735436;
		font-size: 18px;
	}
	.farmer {
		display: block;
		color: #735436;
		font-size: 18px;
	}
	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	@media (max-width: 600px) {
		/* Stack each farm as a card so five columns fit a phone. */
		thead {
			display: none;
		}
		table,
		tbody,
		tr,
		th,
		td {
			display: block;
		}
		tr {
			border-bottom: 1px solid #d9b98a;
			padding-block: 8px;
		}
		th,
		td {
			border: 0;
			padding: 2px 0;
		}
	}
</style>
