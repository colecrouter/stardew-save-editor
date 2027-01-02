import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import { stageAssets } from "../tools/staged-assets.mts";

it("shares unchanged trees across config loads and isolates changed or failed writes", () => {
	const root = mkdtempSync(join(tmpdir(), "stage-"));
	try {
		const stage = (value: string) =>
			stageAssets(root, (dir) => writeFileSync(join(dir, "asset"), value));
		const first = stage("one");
		expect(stage("one")).toBe(first);
		expect(readdirSync(root)).toHaveLength(1);
		// Same size, different contents. An existing server must keep its old view.
		expect(stage("two")).not.toBe(first);
		expect(readFileSync(join(first, "asset"), "utf8")).toBe("one");
		expect(() =>
			stageAssets(root, (dir) => {
				writeFileSync(join(dir, "partial"), "unfinished");
				throw new Error("copy failed");
			}),
		).toThrow("copy failed");
		expect(readdirSync(root)).toHaveLength(2);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

it("shares live texture links by destination without freezing or mixing exports", () => {
	const root = mkdtempSync(join(tmpdir(), "texture-links-"));
	try {
		const link = (target: string) =>
			stageAssets(join(root, "cache"), (dir) =>
				symlinkSync(target, join(dir, "assets"), "junction"),
			);
		const first = join(root, "first");
		const second = join(root, "second");
		mkdirSync(first);
		mkdirSync(second);
		const linked = link(first);
		// New content at the same destination should be visible without restaging.
		writeFileSync(join(first, "texture"), "new");
		expect(link(first)).toBe(linked);
		expect(readFileSync(join(linked, "assets", "texture"), "utf8")).toBe("new");
		expect(link(second)).not.toBe(linked);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
