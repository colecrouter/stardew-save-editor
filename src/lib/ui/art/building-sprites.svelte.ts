import type sprites from "$resources/building-sprites";

export type BuildingSprites = ReadonlyMap<string, (typeof sprites)[number]>;

class BuildingSpritesResource {
	// Artwork is optional. Map and palette geometry can render from saved or
	// placement rules while these thumbnails and source rectangles load.
	#request: Promise<BuildingSprites> | undefined;
	#promise = $derived.by(
		() =>
			(this.#request ??= import("$resources/building-sprites").then(
				({ default: entries }) =>
					new Map(entries.map((row) => [row.name, row])),
			)),
	);

	get promise() {
		return this.#promise;
	}
}

export const buildingSpritesResource = new BuildingSpritesResource();
