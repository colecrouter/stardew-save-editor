import { Data, Effect } from "effect";

import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type animals from "$resources/farmanimals";

export type FarmAnimalData = (typeof animals)[number];
export type FarmAnimals = ReadonlyMap<string, FarmAnimalData>;

class FarmAnimalsLoadError extends Data.TaggedError("FarmAnimalsLoadError")<{
	cause: unknown;
}> {}

class FarmAnimalsResource {
	// The adoption picker, animal capabilities, and validated commands share
	// one index keyed by the type stored in the save.
	#request = new ResourceRequest<FarmAnimals>(() =>
		import("$resources/farmanimals").then(
			({ default: entries }) => new Map(entries.map((row) => [row.name, row])),
		),
	);

	get promise() {
		return this.#request.promise;
	}

	readonly load = Effect.tryPromise({
		try: () => this.promise,
		catch: (cause) => new FarmAnimalsLoadError({ cause }),
	});
}

export const farmAnimalsResource = new FarmAnimalsResource();
