import { Data, Effect } from "effect";

import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type constructionData from "$resources/item-construction";
import type { ItemInformation } from "$types/items";

import { immutableView } from "../session/immutable-view.ts";
import { searchCatalogChoices } from "./catalog-search.ts";
import { itemDescriptionKey } from "./item-description-key.ts";
import { type ItemMetadata, itemMetadataResource } from "./item-metadata.ts";
import {
	type ItemVisual,
	readCatalogChoiceVisual,
} from "./item-presentation.ts";

export type ItemConstructionData = ReadonlyMap<
	string,
	(typeof constructionData)[string]
>;

export interface IndoorItemConstruction {
	readonly bigCraftables: ItemMetadata["bigCraftables"];
	readonly defaults: ItemConstructionData;
}

/** A picker row contains game identity and drawing data, with no save instance. */
export interface CatalogChoice {
	readonly id: string;
	readonly name: string;
	readonly qualifiedId: string;
	readonly kind: ItemInformation["_type"];
	readonly descriptionKey: string;
	readonly visual?: ItemVisual | undefined;
	readonly hideHair?: boolean;
}

const prefixes = {
	Object: "O",
	BigCraftable: "BC",
	Boots: "B",
	Furniture: "F",
	Hat: "H",
	Mannequin: "M",
	Pants: "P",
	Shirt: "S",
	Tool: "T",
	Trinket: "TR",
	Weapon: "W",
} satisfies Record<ItemInformation["_type"], string>;

/** Build the resource's browse index without constructing or validating save records. */
export function buildItemCatalog(
	metadata: ItemMetadata,
	defaults: ItemConstructionData,
	factory: typeof import("./item-factory.ts"),
) {
	const supported = new Map(
		[...metadata.byName].filter(([id, item]) =>
			factory.supportsConstruction(item, defaults.get(id)),
		),
	);
	const catalogChoices: readonly CatalogChoice[] = Object.freeze(
		[...supported].map(([id, item]) => {
			// Compute visuals only for displayed choices. Cache missing sprites
			// too, so repeated searches can reuse each result.
			let visual: { value: ItemVisual | undefined } | undefined;
			return Object.freeze({
				id,
				name: id,
				qualifiedId: `(${prefixes[item._type]})${item._key}`,
				kind: item._type,
				descriptionKey: itemDescriptionKey(item),
				...(item._type === "Hat" ? { hideHair: !item.showRealHair } : {}),
				get visual() {
					visual ??= {
						value: immutableView(readCatalogChoiceVisual(item, metadata)),
					};
					return visual.value;
				},
			});
		}),
	);
	return {
		catalogChoices,
		createCatalogItem(this: void, id: string) {
			// The UI supplies a choice key. Only trusted catalog rows reach the writer.
			const item = supported.get(id);
			return item === undefined
				? undefined
				: factory.constructCatalogItem(item, defaults.get(id));
		},
		searchCatalog(
			this: void,
			query: string,
			kind = "all",
			entries: readonly CatalogChoice[] = catalogChoices,
		) {
			return searchCatalogChoices(query, kind, entries);
		},
	};
}

export type ItemCatalog = ReturnType<typeof buildItemCatalog>;

class ItemConstructionLoadError extends Data.TaggedError(
	"ItemConstructionLoadError",
)<{
	cause: unknown;
}> {}

class ItemConstructionResource {
	// Defaults are shared independently so construction commands can load them
	// without pulling in the picker factory.
	#defaults = new ResourceRequest(() =>
		import("$resources/item-construction").then(
			({ default: defaults }) => new Map(Object.entries(defaults)),
		),
	);
	// A rejection clears the shared request for the next read. The counter
	// also makes explicit retries visible to mounted pickers.
	#catalogAttempt = $state(0);
	#catalog = new ResourceRequest(() => {
		// Request the picker factory and its two inputs together. Preview and
		// creation share the resolved metadata for this catalog generation.
		return Promise.all([
			itemMetadataResource.promise,
			this.#defaults.promise,
			import("./item-factory.ts"),
		]).then(([metadata, defaults, factory]) =>
			buildItemCatalog(metadata, defaults, factory),
		);
	});
	// Building changes use the same inputs without loading the picker factory.
	#indoorItems = new ResourceRequest(() =>
		Promise.all([itemMetadataResource.promise, this.#defaults.promise]).then(
			([metadata, defaults]): IndoorItemConstruction => ({
				bigCraftables: metadata.bigCraftables,
				defaults,
			}),
		),
	);

	get indoorItemsPromise() {
		return this.#indoorItems.promise;
	}

	get catalogPromise() {
		// The UI reacts to explicit retries while commands share the same request.
		// oxlint-disable-next-line typescript/no-meaningless-void-operator -- Reading the rune registers the dependency even though the attempt count is discarded.
		void this.#catalogAttempt;
		return this.#catalog.promise;
	}

	// Selection events refer to choices already rendered from this catalog.
	get readyCatalog() {
		return this.#catalog.ready;
	}

	// Read the active promise when the command runs so a retry can replace
	// the catalog for later commands without changing an in-flight lookup.
	readonly loadIndoorItems = Effect.tryPromise({
		try: () => this.indoorItemsPromise,
		catch: (cause) => new ItemConstructionLoadError({ cause }),
	});

	readonly loadCatalog = Effect.tryPromise({
		try: () => this.catalogPromise,
		catch: (cause) => new ItemConstructionLoadError({ cause }),
	});

	retryCatalog() {
		this.#catalog.reset();
		this.#catalogAttempt += 1;
		itemMetadataResource.retry();
	}
}

export const itemConstructionResource = new ItemConstructionResource();
