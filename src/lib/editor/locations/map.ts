import { farmAsset } from "./assets.ts";
import { farmMapRulesResource } from "./farm-map-rules.svelte.ts";
import type { FarmMap, FarmMapRules } from "./map-rules.ts";

/** Rendered map artwork paired with the authoritative layout rules. */
export interface LocationMap extends FarmMapRules {
	readonly canvas: HTMLCanvasElement;
	readonly tileSize: number;
}

/** Load a farm and its tilesheets from the published asset export. */
export async function loadFarmMap(
	name: FarmMap,
	signal: AbortSignal,
): Promise<LocationMap> {
	// The staged asset dump keeps each layout beside its sheets. Resolve both
	// through Kit so the same files load under the production base path.
	async function readAsset(filename: string, requestSignal = signal) {
		const response = await fetch(farmAsset(encodeURIComponent(filename)), {
			signal: requestSignal,
		});
		if (!response.ok) throw new Error(`Map asset unavailable: ${filename}.`);
		return response;
	}

	// The artwork and masks can load together. The viewport may abandon its
	// artwork request while commands and other maps still use the shared masks.
	const [mapFile, rules] = await Promise.all([
		readAsset(`${name}.tmx`),
		farmMapRulesResource.promise.then((rulesForMap) => rulesForMap(name)),
	]);
	if (signal.aborted) throw new DOMException("Map load aborted.", "AbortError");
	const document = new DOMParser().parseFromString(
		await mapFile.text(),
		"text/xml",
	);
	const map = document.documentElement;
	// The vanilla exports have different dimensions. Read their tile bounds
	// directly and cap the raster at the largest supported vanilla farm.
	const width = Number(map.getAttribute("width"));
	const height = Number(map.getAttribute("height"));
	const tileSize = 16;
	if (
		map.tagName !== "map" ||
		map.getAttribute("orientation") !== "orthogonal" ||
		width !== rules.width ||
		height !== rules.height ||
		Number(map.getAttribute("tilewidth")) !== tileSize ||
		Number(map.getAttribute("tileheight")) !== tileSize
	)
		throw new Error("The published map does not match this farm preview.");

	const canvas = window.document.createElement("canvas");
	canvas.width = width * tileSize;
	canvas.height = height * tileSize;
	const context = canvas.getContext("2d");
	if (!context) throw new Error("Map drawing is unavailable.");

	// Paths stores spawn hints. Actual spawned objects and terrain are checked
	// against the save, so an empty spawn tile stays eligible after Reclaim.
	const layers = [...map.querySelectorAll(":scope > layer")].filter(
		(layer) => layer.getAttribute("name") !== "Paths",
	);
	if (layers.length === 0) throw new Error("The map has no scenery layers.");

	// Validate every reference before making requests. A composed farm may
	// assign several GID ranges to the same sheet, so keep the ranges separate.
	const tilesets = [...map.querySelectorAll(":scope > tileset")].map(
		(sheet) => {
			const source = sheet.querySelector("image")?.getAttribute("source");
			const first = Number(sheet.getAttribute("firstgid"));
			const count = Number(sheet.getAttribute("tilecount"));
			const columns = Number(sheet.getAttribute("columns"));
			if (
				source == null ||
				!/^[a-z0-9_]+(?:\.png)?$/i.test(source) ||
				![first, count, columns].every(
					(value) => Number.isInteger(value) && value > 0,
				)
			)
				throw new Error(
					`Missing or unsupported tilesheet: ${source ?? "unknown"}.`,
				);
			// The validated filename stays within the exported map directory.
			const filename = source.endsWith(".png") ? source : `${source}.png`;
			return { first, count, columns, filename };
		},
	);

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
				const sheetFile = await readAsset(filename, batch.signal);
				const image = await createImageBitmap(await sheetFile.blob());

				// Bitmap decoding cannot be cancelled. Close late results
				// here if the batch already failed or the selection changed.
				if (batch.signal.aborted) image.close();
				else images.set(filename, image);
			}),
		);
		if (batch.signal.aborted)
			throw new DOMException("Map load aborted.", "AbortError");
		for (const layer of layers) {
			const data = layer.querySelector("data");
			const gids = data?.textContent?.trim().split(",").map(Number);
			if (
				data?.getAttribute("encoding") !== "csv" ||
				gids?.length !== width * height
			)
				throw new Error("This export uses an unsupported tile layer.");
			for (const [index, gid] of gids.entries()) {
				if (gid === 0) continue;
				const set = tilesets.find(
					({ first, count }) => gid >= first && gid < first + count,
				);
				// Flagged or unknown tiles cannot be drawn faithfully by this preview.
				const image = set && images.get(set.filename);
				if (!set || !image || !Number.isInteger(gid))
					throw new Error("The map contains an unsupported tile.");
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
