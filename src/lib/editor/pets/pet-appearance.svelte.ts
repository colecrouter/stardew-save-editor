import { Data, Effect } from "effect";

import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type data from "$resources/pets";

export type PetAppearanceData = (typeof data)[number];

// Use the complete pair as a selector value. One discrete choice updates both
// saved fields atomically, so changing species cannot leave an invalid breed.
export const petAppearanceKey = (petType: string, breedId: string) =>
	JSON.stringify([petType, breedId]);

function indexPetAppearances(entries: typeof data) {
	// Map insertion order preserves the exporter's picker order, while lookup
	// by the full pair keeps identical breed IDs for different species distinct.
	return new Map(
		entries.map((entry) => {
			const value = petAppearanceKey(entry.petType, entry.breedId);
			return [
				value,
				{ ...entry, value, label: `${entry.petType} — breed ${entry.breedId}` },
			];
		}),
	);
}

export type PetAppearances = ReadonlyMap<
	string,
	PetAppearanceData & { readonly value: string; readonly label: string }
>;

class PetAppearanceLoadError extends Data.TaggedError(
	"PetAppearanceLoadError",
)<{
	cause: unknown;
}> {}

class PetAppearanceResource {
	// Icons, pickers and appearance commands share the import and lookup.
	#request = new ResourceRequest<PetAppearances>(() =>
		import("$resources/pets").then(({ default: entries }) =>
			indexPetAppearances(entries),
		),
	);

	get promise() {
		return this.#request.promise;
	}

	readonly load = Effect.tryPromise({
		try: () => this.promise,
		catch: (cause) => new PetAppearanceLoadError({ cause }),
	});
}

export const petAppearanceResource = new PetAppearanceResource();
