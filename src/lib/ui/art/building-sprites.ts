import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type sprites from "$resources/building-sprites";

export type BuildingSprites = ReadonlyMap<string, (typeof sprites)[number]>;

class BuildingSpritesResource {
	// Artwork is optional. Map and palette geometry can render from saved or
	// placement rules while these thumbnails and source rectangles load.
	#request = new ResourceRequest<BuildingSprites>(() =>
		import("$resources/building-sprites").then(
			({ default: entries }) => new Map(entries.map((row) => [row.name, row])),
		),
	);

	// Hit testing reads available art without starting or waiting on a load.
	get ready() {
		return this.#request.ready;
	}

	get promise() {
		return this.#request.promise;
	}
}

export const buildingSpritesResource = new BuildingSpritesResource();
