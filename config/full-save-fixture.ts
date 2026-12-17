import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { stringify } from "devalue";
import type { Plugin } from "vite";

import { testWorkspace } from "./test-workspace.ts";

const fixtureId = "virtual:full-save-snapshot";
const resolvedId = "\0" + fixtureId;

// Keep the production decoder in the runner and load it only when a test imports
// the public-save helper. Vitest's browser file command can then read the same
// bigint-preserving representation as a Node worker.
export function fullSaveFixturePlugin(): Plugin {
	let snapshot: Promise<string> | undefined;
	return {
		name: "test-full-save-fixture",
		resolveId(id) {
			return id === fixtureId ? resolvedId : undefined;
		},
		async load(id) {
			if (id !== resolvedId) return;
			snapshot ??= prepareSnapshot();
			return `export default ${JSON.stringify(await snapshot)};`;
		},
	};
}

async function prepareSnapshot(): Promise<string> {
	// Strip the BOM exactly as production byte decoding does. Keep modified XML
	// on the codec path by associating the baseline with this exact input.
	const xml = new TextDecoder().decode(
		await readFile(new URL("../tests/TestSave", import.meta.url)),
	);
	const [{ Schema }, { XmlSchema }] = await Promise.all([
		import("effect"),
		import("../generated/save-format/save.ts"),
	]);
	const document = { SaveGame: Schema.decodeSync(XmlSchema)(xml) };
	const parent = testWorkspace();
	await mkdir(parent, { recursive: true });
	const directory = await mkdtemp(join(parent, "full-save-"));
	const path = join(directory, "baseline.json");
	await writeFile(path, stringify({ xml, document }));
	return path;
}
