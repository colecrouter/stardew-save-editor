import { asset } from "$app/paths";

type FarmAssetPath = Extract<
	Parameters<typeof asset>[0],
	`assets/farm-maps/${string}`
>;

/** Resolve filenames selected from the published farm maps and sprite tables. */
export function farmAsset(filename: string) {
	// TMX supplies sheet names at runtime. The asset dump validates and copies
	// those dependencies beside the map, and the loader checks their names.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Dynamic names come from the staged map dependencies or the fixed sprite tables.
	return asset(`assets/farm-maps/${filename}` as FarmAssetPath);
}
