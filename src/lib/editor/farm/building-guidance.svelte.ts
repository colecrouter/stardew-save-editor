import type guidance from "$resources/building-guidance";

export type BuildingGuidance = (typeof guidance)[number];

class BuildingGuidanceResource {
	// Only the selected building's reference information needs this export.
	// Share the imported lookup across building selection and save sessions.
	#request: Promise<ReadonlyMap<string, BuildingGuidance>> | undefined;
	#promise = $derived.by(
		() =>
			(this.#request ??= import("$resources/building-guidance").then(
				({ default: entries }) =>
					new Map(entries.map((entry) => [entry.name, entry])),
			)),
	);

	get promise() {
		return this.#promise;
	}
}

export const buildingGuidanceResource = new BuildingGuidanceResource();
