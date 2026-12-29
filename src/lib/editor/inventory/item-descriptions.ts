import { Data, Effect } from "effect";

import { ResourceRequest } from "$lib/shared/resource-request.ts";

class ItemDescriptionsLoadError extends Data.TaggedError(
	"ItemDescriptionsLoadError",
)<{
	cause: unknown;
}> {}

/** Own the optional localized descriptions for every editor view that needs them. */
class ItemDescriptions {
	// Demand starts when a description region first awaits the text. Every
	// consumer shares the same import and decoded lookup for this build.
	// Keep the request cached even where Svelte does not memoize derived reads.
	#request = new ResourceRequest<ReadonlyMap<string, string>>(() =>
		import("$resources/item-descriptions").then(
			({ default: descriptions }) => new Map(Object.entries(descriptions)),
		),
	);

	// Merge per key so incomplete French catalogs retain English coverage.
	#french = new ResourceRequest<ReadonlyMap<string, string>>(async () => {
		const [english, translated] = await Promise.all([
			this.#request.promise,
			import("$resources/item-descriptions-fr"),
		]);
		return new Map([...english, ...Object.entries(translated.default)]);
	});

	forLanguage(language: string) {
		return language === "fr"
			? this.#french.promise.catch(() => this.promise)
			: this.promise;
	}

	get promise() {
		return this.#request.promise;
	}

	// A later command can await the same optional data at its own boundary.
	readonly load = Effect.tryPromise({
		try: () => this.promise,
		catch: (cause) => new ItemDescriptionsLoadError({ cause }),
	});
}

export const itemDescriptionsResource = new ItemDescriptions();
