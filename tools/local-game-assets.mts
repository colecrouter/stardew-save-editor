import { cpSync, existsSync, mkdirSync, mkdtempSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { resourceInputs } from "./resource-inputs.mjs";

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
	for (const name of resourceInputs.keys()) {
		const catalog = join(generated, `${name}.json`);
		if (statSync(catalog, { throwIfNoEntry: false })?.isFile() !== true) {
			throw new Error(`Missing exported catalog: ${catalog}`);
		}
	}

	// Kit uses a single directory for asset URLs and manifest membership. Keep
	// checkout-only images and site files, and source the entire texture tree
	// from the export so older checkout textures cannot mask missing art.
	const parent = ".svelte-kit/game-assets";
	mkdirSync(parent, { recursive: true });
	const assets = mkdtempSync(join(parent, `${process.pid}-`));
	const checkoutTextures = resolve("static/assets");
	cpSync("static", assets, {
		recursive: true,
		filter: (source) => resolve(source) !== checkoutTextures,
	});
	cpSync(textures, join(assets, "assets"), { recursive: true });

	// Achievement JPEGs are still maintained independently of the game dump.
	const achievements = join(checkoutTextures, "achievements");
	if (existsSync(achievements)) {
		cpSync(achievements, join(assets, "assets/achievements"), {
			recursive: true,
		});
	}
	return { generated, assets };
}
