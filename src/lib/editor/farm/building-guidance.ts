import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type guidance from "$resources/building-guidance";

export type BuildingGuidance = (typeof guidance)[number];

class BuildingGuidanceResource {
	// Only the selected building's reference information needs this export.
	// Share the imported lookup across building selection and save sessions.
	#request = new ResourceRequest<ReadonlyMap<string, BuildingGuidance>>(() =>
		import("$resources/building-guidance").then(
			({ default: entries }) =>
				new Map(entries.map((entry) => [entry.name, entry])),
		),
	);

	get promise() {
		return this.#request.promise;
	}
}

export const buildingGuidanceResource = new BuildingGuidanceResource();
