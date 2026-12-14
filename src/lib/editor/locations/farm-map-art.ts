import type { FarmMapArt } from "$farm-map-art-schema";

import type { FarmMap } from "./map-rules.ts";

export type { FarmMapArt } from "$farm-map-art-schema";

// Literal imports give each layout an independent module. Check the keys
// against the saved layout names so adding a layout also requires its art.
const layouts = {
	Farm: () => import("$resources/farm-map-art-Farm"),
	Farm_Combat: () => import("$resources/farm-map-art-Farm_Combat"),
	Farm_Combat_GreenhouseMoved: () =>
		import("$resources/farm-map-art-Farm_Combat_GreenhouseMoved"),
	Farm_Fishing: () => import("$resources/farm-map-art-Farm_Fishing"),
	Farm_Foraging: () => import("$resources/farm-map-art-Farm_Foraging"),
	Farm_FourCorners: () => import("$resources/farm-map-art-Farm_FourCorners"),
	Farm_FourCorners_GreenhouseMoved: () =>
		import("$resources/farm-map-art-Farm_FourCorners_GreenhouseMoved"),
	Farm_GreenhouseMoved: () =>
		import("$resources/farm-map-art-Farm_GreenhouseMoved"),
	Farm_Island: () => import("$resources/farm-map-art-Farm_Island"),
	Farm_Mining: () => import("$resources/farm-map-art-Farm_Mining"),
	Farm_Mining_GreenhouseMoved: () =>
		import("$resources/farm-map-art-Farm_Mining_GreenhouseMoved"),
	Farm_Ranching: () => import("$resources/farm-map-art-Farm_Ranching"),
} satisfies Record<FarmMap, () => Promise<{ default: FarmMapArt }>>;

class FarmMapArtResource {
	readonly #requests = new Map<FarmMap, Promise<FarmMapArt>>();

	load(name: FarmMap) {
		const existing = this.#requests.get(name);
		if (existing !== undefined) return existing;
		// A viewport may abandon a load while another consumer still awaits the
		// same module. Keep cancellation out of this shared request.
		const request = layouts[name]()
			.then(({ default: layout }) => layout)
			.catch((cause: unknown) => {
				// Allow another attempt if the module request failed.
				this.#requests.delete(name);
				throw cause;
			});
		this.#requests.set(name, request);
		return request;
	}
}

export const farmMapArtResource = new FarmMapArtResource();
