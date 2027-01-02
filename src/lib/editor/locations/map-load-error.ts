// Keep map diagnostics available to the inspector without importing the
// canvas renderer before a location with a supported map is selected.
export class MapLoadError extends Error {
	constructor(
		readonly reason: "layout" | "drawing" | "tile" | "asset",
		message: string,
		readonly filename?: string,
	) {
		super(message);
	}
}
