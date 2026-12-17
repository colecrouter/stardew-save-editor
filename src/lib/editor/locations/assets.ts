import { asset } from "$app/paths";

type FarmAssetPath = Extract<
	Parameters<typeof asset>[0],
	`assets/farm-maps/${string}`
>;

/** Resolve filenames selected from the published farm maps and sprite tables. */
export function farmAsset(filename: string) {
	// The asset dump validates the sheet names in the render catalog and
	// publishes their PNGs under this shared directory.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Dynamic names come from the staged map dependencies or the fixed sprite tables.
	return asset(`assets/farm-maps/${filename}` as FarmAssetPath);
}
