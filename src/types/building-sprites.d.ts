// Artwork coordinates are source pixels, independent of saved tile footprints.
declare module "$resources/building-sprites" {
	const sprites: readonly {
		readonly name: string;
		readonly texture?: string;
		readonly textureSize?: { readonly X: number; readonly Y: number };
		readonly sourceRect?: {
			readonly X: number;
			readonly Y: number;
			readonly Width: number;
			readonly Height: number;
		};
	}[];
	export default sprites;
}
