import { Data, Effect } from "effect";

import type itemEntries from "$resources/iteminfo";
import type { BigCraftable, Pants, RegularObject, Shirt } from "$types/items";

function indexItemMetadata(entries: typeof itemEntries) {
	// Name lookups retain the generator's last-entry-wins behavior. Keep the
	// original order for qualified IDs, which can be shared by flavored variants.
	const byName = new Map(entries);
	const bigCraftables = new Map<string, BigCraftable>();
	const objects = new Map<string, RegularObject>();
	const shirts = new Map<string, Shirt>();
	const pants = new Map<string, Pants>();

	for (const [, item] of entries) {
		// Ingredient lookups use the base object; clothing overrides use shirt IDs.
		if (
			item._type === "Object" &&
			(item.unpreservedItemId == null || item.unpreservedItemId === "")
		)
			objects.set(item._key, item);
		if (item._type === "BigCraftable") bigCraftables.set(item._key, item);
		if (item._type === "Shirt") shirts.set(item._key, item);
	}
	// Use the same name-deduplicated rows as the other appearance lookups.
	for (const item of byName.values())
		if (item._type === "Pants") pants.set(item._key, item);
	return { entries, byName, objects, bigCraftables, shirts, pants };
}

export type ItemMetadata = ReturnType<typeof indexItemMetadata>;

export class ItemMetadataLoadError extends Data.TaggedError(
	"ItemMetadataLoadError",
)<{ cause: unknown }> {
	override get message() {
		return "Could not load game item data. Reload the editor and try again.";
	}
}

class ItemMetadataResource {
	#current: ItemMetadata | undefined;
	#promise: Promise<ItemMetadata> | undefined;

	get promise() {
		// Opening a save starts the same request for every session. Once it
		// resolves, synchronous views and mutation planning share its indexes.
		return (this.#promise ??= import("$resources/iteminfo").then(
			({ default: entries }) => {
				const metadata = indexItemMetadata(entries);
				this.#current = metadata;
				return metadata;
			},
		));
	}

	// Capture the same request that a Svelte consumer awaits, when the Effect runs.
	readonly load = Effect.tryPromise({
		try: () => this.promise,
		catch: (cause) => new ItemMetadataLoadError({ cause }),
	});

	get current() {
		// An early lookup is a composition error, not an unknown game item.
		if (!this.#current) throw new Error("Item metadata has not been loaded.");
		return this.#current;
	}
}

export const itemMetadataResource = new ItemMetadataResource();
