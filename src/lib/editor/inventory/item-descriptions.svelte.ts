import { untrack } from "svelte";

/** Own the optional English descriptions for every editor view that needs them. */
class ItemDescriptions {
	#promise = $state.raw<Promise<ReadonlyMap<string, string>>>();

	get promise() {
		return this.#promise;
	}

	load() {
		// Demand can come from several views. Reading this field while starting
		// the request must not subscribe the caller's effect to our own write.
		return untrack(() => {
			if (this.#promise) return this.#promise;

			// The build selects the backing data. Decode it once for every view.
			const promise = import("$resources/item-descriptions").then(
				({ default: descriptions }) => new Map(Object.entries(descriptions)),
			);
			// A requesting view may close before it observes the promise. Keep
			// the same rejection available to await blocks without an unhandled error.
			void promise.catch(() => {});
			this.#promise = promise;
			return promise;
		});
	}
}

export const itemDescriptionsResource = new ItemDescriptions();
