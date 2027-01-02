import { Data } from "effect";

import { CommandResource } from "$lib/shared/command-resource.ts";
import type animals from "$resources/farmanimals";

export type FarmAnimalData = (typeof animals)[number];
export type FarmAnimals = ReadonlyMap<string, FarmAnimalData>;

class FarmAnimalsLoadError extends Data.TaggedError("FarmAnimalsLoadError")<{
	cause: unknown;
}> {}

// The adoption picker, animal capabilities, and validated commands share
// one index keyed by the type stored in the save.
export const farmAnimalsResource = new CommandResource<
	FarmAnimals,
	FarmAnimalsLoadError
>(
	() =>
		import("$resources/farmanimals").then(
			({ default: entries }) => new Map(entries.map((row) => [row.name, row])),
		),
	(cause) => new FarmAnimalsLoadError({ cause }),
);
