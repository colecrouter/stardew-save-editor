import { farmAsset } from "./assets.ts";
import { farmMapArtResource } from "./farm-map-art.ts";
import { farmMapRulesResource } from "./farm-map-rules.ts";
import { MapLoadError } from "./map-load-error.ts";
import type { FarmMap, FarmMapRules } from "./map-rules.ts";

/** Rendered map artwork paired with the authoritative layout rules. */
export interface LocationMap extends FarmMapRules {
	readonly canvas: HTMLCanvasElement;
	readonly tileSize: number;
}

/** Cancel this viewport's wait without cancelling the shared module imports. */
async function loadMapData(name: FarmMap, signal: AbortSignal) {
	if (signal.aborted) throw new DOMException("Map load aborted.", "AbortError");
	let cancel: (() => void) | undefined;
	const abandoned = new Promise<never>((_, reject) => {
		cancel = () => reject(new DOMException("Map load aborted.", "AbortError"));
		signal.addEventListener("abort", cancel, { once: true });
	});
	try {
		// Rules and art share a layout key but can begin independently.
		return await Promise.race([
			Promise.all([
				farmMapArtResource.load(name),
				farmMapRulesResource.promise.then((rulesForMap) => rulesForMap(name)),
			]),
			abandoned,
		]);
	} finally {
		if (cancel !== undefined) signal.removeEventListener("abort", cancel);
	}
}

/** Load a farm and its tilesheets from the published asset export. */
export async function loadFarmMap(
	name: FarmMap,
	signal: AbortSignal,
): Promise<LocationMap> {
	const [art, rules] = await loadMapData(name, signal);
	if (signal.aborted) throw new DOMException("Map load aborted.", "AbortError");
	const { width, height, tileSize, tilesets, layers } = art;
	// The exporter validates the scenery. Check that its tile bounds match
	// the collision masks before drawing or loading any PNGs.
	if (width !== rules.width || height !== rules.height || tileSize !== 16)
		throw new MapLoadError(
			"layout",
			"The published map does not match this farm preview.",
		);

	const canvas = window.document.createElement("canvas");
	canvas.width = width * tileSize;
	canvas.height = height * tileSize;
	const context = canvas.getContext("2d");
	if (!context)
		throw new MapLoadError("drawing", "Map drawing is unavailable.");

	// Give the batch its own cancellation so a failed sheet cancels sibling
	// requests without cancelling the caller's selection or masking the error.
	const batch = new AbortController();
	const cancelBatch = () => batch.abort();
	signal.addEventListener("abort", cancelBatch, { once: true });
	if (signal.aborted) cancelBatch();

	const images = new Map<string, ImageBitmap>();
	try {
		// Start all distinct sheets together. Rendering waits for the full
		// batch so the viewport appears with a complete background.
		const filenames = new Set(tilesets.map(({ filename }) => filename));
		await Promise.all(
			[...filenames].map(async (filename) => {
				const sheetFile = await fetch(farmAsset(encodeURIComponent(filename)), {
					signal: batch.signal,
				});
				if (!sheetFile.ok)
					throw new MapLoadError(
						"asset",
						`Map asset unavailable: ${filename}.`,
						filename,
					);
				const image = await createImageBitmap(await sheetFile.blob());

				// Bitmap decoding cannot be cancelled. Close late results
				// here if the batch already failed or the selection changed.
				if (batch.signal.aborted) image.close();
				else images.set(filename, image);
			}),
		);
		if (batch.signal.aborted)
			throw new DOMException("Map load aborted.", "AbortError");
		// Layers arrive in draw order with plain row-major GIDs. The exporter
		// already removed spawn hints and checked every referenced tile.
		for (const gids of layers) {
			for (const [index, gid] of gids.entries()) {
				if (gid === 0) continue;
				const set = tilesets.find(
					({ first, count }) => gid >= first && gid < first + count,
				);
				// Refuse an inconsistent module rather than drawing a different tile.
				const image = set && images.get(set.filename);
				if (!set || !image || !Number.isInteger(gid))
					throw new MapLoadError(
						"tile",
						"The map contains an unsupported tile.",
					);
				const tile = gid - set.first;
				context.drawImage(
					image,
					(tile % set.columns) * tileSize,
					Math.floor(tile / set.columns) * tileSize,
					tileSize,
					tileSize,
					(index % width) * tileSize,
					Math.floor(index / width) * tileSize,
					tileSize,
					tileSize,
				);
			}
		}
	} finally {
		signal.removeEventListener("abort", cancelBatch);
		cancelBatch();
		// The raster retains the pixels after the temporary decoded sheets close.
		for (const image of images.values()) image.close();
	}
	return { ...rules, canvas, tileSize };
}
