// Each compiled layout keeps row-major tile IDs and its inline PNG ranges.
// The shape also types the synthetic layout modules without importing art.
declare module "$farm-map-art-schema" {
	export interface FarmMapArt {
		readonly width: number;
		readonly height: number;
		readonly tileSize: number;
		readonly tilesets: readonly {
			readonly first: number;
			readonly count: number;
			readonly columns: number;
			readonly filename: string;
		}[];
		readonly layers: readonly (readonly number[])[];
	}
}

declare module "$resources/farm-map-art-*" {
	const art: import("$farm-map-art-schema").FarmMapArt;
	export default art;
}
