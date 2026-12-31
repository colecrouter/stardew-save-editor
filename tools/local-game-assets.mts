import { copyFileSync, readdirSync, statSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";

import { resourceInputs } from "./resource-inputs.mts";
import { stageAssets } from "./staged-assets.mts";

export function loadLocalGameAssets(path: string | undefined) {
	// Match the exporter's default destination. Check the catalog list up front
	// so dev starts with a complete set of catalogs paired with their textures.
	const root = resolve(
		path === undefined || path.trim() === ""
			? ".cache/xnbhack/resources"
			: path,
	);
	const generated = join(root, "generated");
	const textures = join(root, "static", "assets");
	if (statSync(textures, { throwIfNoEntry: false })?.isDirectory() !== true) {
		throw new Error(
			`Missing exported texture directory: ${textures}. Run vpr dump or set STARDEW_RESOURCE_PATH to an existing export. To use synthetic resources, run vp dev --mode fixtures.`,
		);
	}
	for (const [name, input] of resourceInputs) {
		if (input.optional === true) continue;
		const catalog = join(generated, `${name}.json`);
		if (statSync(catalog, { throwIfNoEntry: false })?.isFile() !== true) {
			throw new Error(`Missing exported catalog: ${catalog}`);
		}
	}

	// Kit uses a single directory for asset URLs and manifest membership. Keep
	// checkout-only images and site files, and source the entire texture tree
	// from the export so older checkout textures cannot mask missing art.
	const assets = stageAssets(".svelte-kit/game-assets", (directory) => {
		// Link directories inside Kit's private root. Windows junctions need
		// no symlink privileges. Copy only loose site files such as robots.txt.
		for (const entry of readdirSync("static", { withFileTypes: true })) {
			if (entry.name === "assets") continue;
			const from = resolve("static", entry.name);
			const to = join(directory, entry.name);
			if (entry.isDirectory()) symlinkSync(from, to, "junction");
			else copyFileSync(from, to);
		}
		symlinkSync(textures, join(directory, "assets"), "junction");
	});
	return { generated, assets };
}
