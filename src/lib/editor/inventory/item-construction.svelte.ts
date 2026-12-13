import { Data, Effect } from "effect";

import type constructionData from "$resources/item-construction";

import type { buildItemCatalog } from "./item-catalog.ts";

export type ItemConstructionData = ReadonlyMap<
	string,
	(typeof constructionData)[string]
>;

export type ItemCatalog = ReturnType<typeof buildItemCatalog>;

class ItemConstructionLoadError extends Data.TaggedError(
	"ItemConstructionLoadError",
)<{ cause: unknown }> {}

class ItemConstructionResource {
	// Defaults are shared independently so construction commands can load them
	// without pulling in the picker factory.
	#defaultsPromise = $derived(
		import("$resources/item-construction").then(
			({ default: defaults }) => new Map(Object.entries(defaults)),
		),
	);
	// Each read shares the same lazy request until an explicit retry invalidates it.
	#catalogAttempt = $state(0);
	#catalogPromise = $derived.by(() => {
		void this.#catalogAttempt;
		// Only picker workflows need the factory. Its inputs share the defaults
		// already used by construction commands.
		return Promise.all([
			this.#defaultsPromise,
			import("./item-catalog.ts"),
		]).then(([defaults, { buildItemCatalog }]) => buildItemCatalog(defaults));
	});
	get defaultsPromise() {
		return this.#defaultsPromise;
	}

	get catalogPromise() {
		return this.#catalogPromise;
	}

	// Read the active promise when the command runs so a retry can replace
	// the catalog for later commands without changing an in-flight lookup.
	readonly loadDefaults = Effect.tryPromise({
		try: () => this.defaultsPromise,
		catch: (cause) => new ItemConstructionLoadError({ cause }),
	});

	readonly loadCatalog = Effect.tryPromise({
		try: () => this.catalogPromise,
		catch: (cause) => new ItemConstructionLoadError({ cause }),
	});

	retryCatalog() {
		this.#catalogAttempt += 1;
	}
}

export const itemConstructionResource = new ItemConstructionResource();
