import { farmAsset } from "./assets.ts";
import { type FarmMap, type FarmMapRules, rulesForMap } from "./map-rules.ts";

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
	async function readAsset(filename: string) {
		const response = await fetch(farmAsset(encodeURIComponent(filename)), {
			signal,
		});
		if (!response.ok) throw new Error(`Map asset unavailable: ${filename}.`);
		return response;
	}

	const mapFile = await readAsset(`${name}.tmx`);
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
	const rules = rulesForMap(name);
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
	const sheets = [...map.querySelectorAll(":scope > tileset")];
	const images = new Map<string, ImageBitmap>();
	try {
		const tilesets = [];
		for (const sheet of sheets) {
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
			// Tilesheet names are confined to the exported Maps directory.
			const filename = source.endsWith(".png") ? source : `${source}.png`;
			// A composed map can assign multiple GID ranges to one image.
			// Reuse its decoded pixels even when those ranges carry different rules.
			let image = images.get(filename);
			if (!image) {
				const sheetFile = await readAsset(filename);
				image = await createImageBitmap(await sheetFile.blob());
				images.set(filename, image);
			}
			tilesets.push({ first, count, columns, image });
		}
		if (layers.length === 0) throw new Error("The map has no scenery layers.");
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
				if (!set || !Number.isInteger(gid))
					throw new Error("The map contains an unsupported tile.");
				const tile = gid - set.first;
				context.drawImage(
					set.image,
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
		// The raster retains the pixels after the temporary decoded sheets close.
		for (const image of images.values()) image.close();
	}
	return { ...rules, canvas, tileSize };
}
