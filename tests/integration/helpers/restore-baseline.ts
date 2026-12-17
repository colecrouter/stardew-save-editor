import { parse } from "devalue";
import snapshotPath from "virtual:full-save-snapshot";

import { setFixtureBaseline } from "../../helpers/fixture-context.ts";

// Each isolated consumer restores its own baseline. Chromium delegates the disk
// read to the Vitest server so the browser bundle needs no filesystem APIs.
export async function restoreFullSaveBaseline(): Promise<void> {
	const baseline = import.meta.env.SSR
		? await (await import("node:fs/promises")).readFile(snapshotPath, "utf8")
		: await (
				await import("vitest/browser")
			).commands.readFile(snapshotPath, "utf8");

	setFixtureBaseline(parse(baseline));
}
