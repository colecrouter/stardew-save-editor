import { Data, Effect } from "effect";

import type ruleSources from "$resources/farm-map-rules";

import { type FarmMap, indexFarmMapRules } from "./map-rules.ts";

export type FarmMapRuleSources = typeof ruleSources;

class FarmMapRulesLoadError extends Data.TaggedError("FarmMapRulesLoadError")<{
	cause: unknown;
}> {}

class FarmMapRulesResource {
	// A map preview or placement command starts the shared request. Decoding
	// stays lazy per layout, independent of any viewport's abort signal.
	#request: Promise<ReturnType<typeof indexFarmMapRules>> | undefined;
	#promise = $derived.by(
		() =>
			(this.#request ??= import("$resources/farm-map-rules").then(
				({ default: sources }) => indexFarmMapRules(sources),
			)),
	);

	get promise() {
		return this.#promise;
	}

	load(name: FarmMap) {
		return Effect.tryPromise({
			try: () => this.promise.then((rulesForMap) => rulesForMap(name)),
			catch: (cause) => new FarmMapRulesLoadError({ cause }),
		});
	}
}

export const farmMapRulesResource = new FarmMapRulesResource();
