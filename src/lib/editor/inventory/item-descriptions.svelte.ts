import { Data, Effect } from "effect";

class ItemDescriptionsLoadError extends Data.TaggedError(
	"ItemDescriptionsLoadError",
)<{ cause: unknown }> {}

/** Own the optional English descriptions for every editor view that needs them. */
class ItemDescriptions {
	// Demand starts when a description region first awaits the text. Every
	// consumer shares the same import and decoded lookup for this build.
	// Keep the request cached even where Svelte does not memoize derived reads.
	#request: Promise<ReadonlyMap<string, string>> | undefined;
	#promise = $derived.by(
		() =>
			(this.#request ??= import("$resources/item-descriptions").then(
				({ default: descriptions }) => new Map(Object.entries(descriptions)),
			)),
	);

	get promise() {
		return this.#promise;
	}

	// A later command can await the same optional data at its own boundary.
	readonly load = Effect.tryPromise({
		try: () => this.promise,
		catch: (cause) => new ItemDescriptionsLoadError({ cause }),
	});
}

export const itemDescriptionsResource = new ItemDescriptions();
