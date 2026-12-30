import { Data } from "effect";

import { CommandResource } from "$lib/shared/command-resource.ts";
import { ResourceRequest } from "$lib/shared/resource-request.ts";

class ItemDescriptionsLoadError extends Data.TaggedError(
	"ItemDescriptionsLoadError",
)<{
	cause: unknown;
}> {}

/** Own the optional localized descriptions for every editor view that needs them. */
class ItemDescriptions extends CommandResource<
	ReadonlyMap<string, string>,
	ItemDescriptionsLoadError
> {
	constructor() {
		// Demand starts when a description region first awaits the text. Every
		// consumer shares the same import and decoded lookup for this build.
		// Keep the request cached even where Svelte does not memoize derived reads.
		super(
			() =>
				import("$resources/item-descriptions").then(
					({ default: descriptions }) => new Map(Object.entries(descriptions)),
				),
			(cause) => new ItemDescriptionsLoadError({ cause }),
		);
	}

	// Merge per key so incomplete French catalogs retain English coverage.
	#french = new ResourceRequest<ReadonlyMap<string, string>>(async () => {
		const [english, translated] = await Promise.all([
			this.promise,
			import("$resources/item-descriptions-fr"),
		]);
		return new Map([...english, ...Object.entries(translated.default)]);
	});

	forLanguage(language: string) {
		return language === "fr"
			? this.#french.promise.catch(() => this.promise)
			: this.promise;
	}
}

export const itemDescriptionsResource = new ItemDescriptions();
