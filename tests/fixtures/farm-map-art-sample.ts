import type { FarmMapArt } from "../../src/lib/editor/locations/farm-map-art.ts";

export function sampleFarmMap(width: number, height: number): FarmMapArt {
	// Two ranges share one PNG, as in a composed greenhouse layout. Sparse
	// scenery keeps these fixtures small while exercising the real raster path.
	return {
		width,
		height,
		tileSize: 16,
		tilesets: ["one", "two", "one", "three", "four"].map((sheet, index) => ({
			first: index + 1,
			count: 1,
			columns: 1,
			filename: `${sheet}.png`,
		})),
		layers: [
			Array.from({ length: width * height }, (_, index) =>
				index < 5 ? index + 1 : 0,
			),
			Array.from({ length: width * height }, (_, index) =>
				index === 0 ? 5 : 0,
			),
		],
	};
}
