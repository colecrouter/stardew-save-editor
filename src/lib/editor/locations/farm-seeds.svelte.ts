import { Data, Effect } from "effect";

import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type seeds from "$resources/farm-seeds";

export type FarmSeed = (typeof seeds)[number];
export type FarmSeedChoice = Pick<
	FarmSeed,
	"id" | "name" | "sprite" | "sheet" | "seasons" | "paddy"
>;
export interface FarmSeedCatalog {
	readonly choices: readonly FarmSeedChoice[];
	readonly crops: ReadonlyMap<string, FarmSeed>;
}

function indexFarmSeeds(entries: typeof seeds): FarmSeedCatalog {
	// Mixed seeds have their own picker sprites. The command resolves their
	// planted crop from the ordinary crop entries using its saved seed roll.
	const choices: FarmSeedChoice[] = [
		...entries,
		{
			id: "770",
			name: "Mixed Seeds",
			sprite: 770,
			sheet: "objects",
			seasons: ["Spring", "Summer", "Fall"],
			paddy: false,
		},
		{
			id: "MixedFlowerSeeds",
			name: "Mixed Flower Seeds",
			sprite: 8,
			sheet: "objects2",
			seasons: ["Spring", "Summer", "Fall"],
			paddy: false,
		},
	];
	return {
		choices: choices.sort((left, right) => left.name.localeCompare(right.name)),
		crops: new Map(entries.map((seed) => [seed.id, seed])),
	};
}

class FarmSeedsLoadError extends Data.TaggedError("FarmSeedsLoadError")<{
	cause: unknown;
}> {}

class FarmSeedsResource {
	// The two palettes and planting commands share the same loaded choices
	// and crop definitions. Other soil actions do not need this request.
	#request = new ResourceRequest<FarmSeedCatalog>(() =>
		import("$resources/farm-seeds").then(({ default: entries }) =>
			indexFarmSeeds(entries),
		),
	);

	get promise() {
		return this.#request.promise;
	}

	readonly load = Effect.tryPromise({
		try: () => this.promise,
		catch: (cause) => new FarmSeedsLoadError({ cause }),
	});
}

export const farmSeedsResource = new FarmSeedsResource();
