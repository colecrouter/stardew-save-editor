import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { isRecord } from "../src/lib/shared/unknown.ts";

const workspaceRoot = resolve(".svelte-kit/vitest");
const ownedDirectory = /^(?<pid>[1-9]\d*)-[a-f\d-]{36}$/u;

// Vite can resolve its config more than once in one process. Keep the same Kit
// modules, optimizer cache and fixture snapshot for all of those resolutions.
const processState = globalThis as typeof globalThis & {
	stardewTestWorkspace?: string;
};

export function testWorkspace(): string {
	if (processState.stardewTestWorkspace !== undefined)
		return processState.stardewTestWorkspace;

	mkdirSync(workspaceRoot, { recursive: true });
	for (const entry of readdirSync(workspaceRoot, { withFileTypes: true })) {
		const pid = ownedDirectory.exec(entry.name)?.groups?.["pid"];
		if (!entry.isDirectory() || pid === undefined) continue;
		try {
			// A reused PID or inaccessible process must be treated as active.
			process.kill(Number(pid), 0);
		} catch (error) {
			if (isRecord(error) && error["code"] === "ESRCH")
				rmSync(join(workspaceRoot, entry.name), {
					recursive: true,
					force: true,
				});
		}
	}

	// Include a per-run suffix so an interrupted directory can never collide
	// with a newly started runner, even when the operating system recycles a PID.
	const path = join(workspaceRoot, `${process.pid}-${randomUUID()}`);
	processState.stardewTestWorkspace = path;
	process.once("exit", () => rmSync(path, { recursive: true, force: true }));
	return path;
}
