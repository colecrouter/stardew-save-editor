import type { MapTile } from "../../ui/viewport/tile-camera.ts";

export type { MapTile } from "../../ui/viewport/tile-camera.ts";

/**
 * The existing inspection path and object index identify records within one
 * projection. Revalidate the saved identity before carrying them across projections.
 */
export type MapSelection =
	| {
			readonly kind: "tile";
			readonly locationId: string;
			readonly tile: MapTile;
	  }
	| {
			readonly kind: "object";
			readonly locationId: string;
			readonly objectIndex: number;
	  }
	| {
			readonly kind: "building";
			readonly locationId: string;
			readonly buildingIndex: number;
			/** The tapped tile may differ from the footprint anchor used by Move. */
			readonly tile?: MapTile;
	  };

/**
 * Contents can replace the inspector on phones while the camera and map
 * selection remain available for the return trip.
 */
export type LocationPanel =
	| { readonly kind: "inspector" }
	| {
			readonly kind: "contents";
			readonly container: Extract<
				MapSelection,
				{ kind: "object" | "building" }
			>;
			readonly ownerId: string;
	  };

/**
 * Keep a proposed placement apart from the saved object. Drag and tap can
 * supply the same candidate, and a missing tile means picking is in progress.
 */
export interface PlacementDraft {
	readonly source: Exclude<MapSelection, { kind: "tile" }>;
	readonly candidate: MapTile | null;
}

export interface LocationInteraction {
	readonly selection: MapSelection | null;
	readonly panel: LocationPanel;
	readonly placement: PlacementDraft | null;
}
