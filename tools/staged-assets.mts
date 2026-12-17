import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

// Vite can evaluate more than one config in a process. Use one exit handler
// across those evaluations, and keep each live config's tree independent.
const stagingKey = Symbol.for("stardew-save-editor.staged-assets");
const stagingGlobal = globalThis as typeof globalThis & {
	[stagingKey]?: Set<string>;
};

export function stageAssets(parent: string, populate: (root: string) => void) {
	const directory = resolve(parent);
	mkdirSync(directory, { recursive: true });
	// Reap staging trees from interrupted processes. Keep living owners and
	// directories we cannot prove belong to an exited process.
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		const ownerPid = Number(/^(\d+)-[a-zA-Z0-9]+$/.exec(entry.name)?.[1]);
		if (
			!entry.isDirectory() ||
			!Number.isSafeInteger(ownerPid) ||
			ownerPid <= 0
		)
			continue;
		try {
			// Signal zero probes for the owner without delivering a signal.
			process.kill(ownerPid, 0);
		} catch (error) {
			if (error instanceof Error && "code" in error && error.code === "ESRCH")
				removeStagingTree(join(directory, entry.name));
		}
	}

	if (!stagingGlobal[stagingKey]) {
		const owned = new Set<string>();
		stagingGlobal[stagingKey] = owned;
		process.once("exit", () => {
			for (const path of owned) removeStagingTree(path);
		});
	}
	const root = mkdtempSync(join(directory, `${process.pid}-`));
	stagingGlobal[stagingKey].add(root);
	// Publish a path only after the whole tree is ready. Copy or validation
	// failures release the partial tree immediately, even inside a restart.
	try {
		populate(root);
		return root;
	} catch (error) {
		releaseStagedAssets(root);
		throw error;
	}
}

// Cleanup is best effort. A locked tree must not prevent a new tree from
// starting or stop the remaining trees from being reclaimed.
function removeStagingTree(path: string) {
	try {
		rmSync(path, { recursive: true, force: true });
		return true;
	} catch {
		// Keep a failed removal eligible for another cleanup attempt.
		return false;
	}
}

export function releaseStagedAssets(path: string) {
	// Close hooks may run per Vite environment. Only release an owned tree.
	const owned = stagingGlobal[stagingKey];
	if (owned?.has(path) === true && removeStagingTree(path)) owned.delete(path);
}
