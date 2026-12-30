import { Data, Effect } from "effect";
import { readonly, writable } from "svelte/store";

import { ResourceRequest } from "$lib/shared/resource-request.ts";
import type itemEntries from "$resources/iteminfo";
import type { BigCraftable, Pants, RegularObject, Shirt } from "$types/items";

import { spriteDimensions } from "../../ui/art/Sprite.svelte.ts";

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
)<{
	cause: unknown;
}> {
	override get message() {
		return "Could not load game item data. Export any edits before reloading the editor.";
	}
}

class ItemMetadataResource {
	#request = new ResourceRequest(() =>
		Promise.all([import("$resources/iteminfo"), spriteDimensions.promise]).then(
			([{ default: entries }]) => indexItemMetadata(entries),
		),
	);

	// Consumers with a failed view can observe an explicit retry without
	// invalidating a successful catalog or restarting an in-flight request.
	#retryVersion = writable(0);
	readonly retries = readonly(this.#retryVersion);

	retry() {
		this.#retryVersion.update((version) => version + 1);
	}

	get promise() {
		// The first UI region or command that needs metadata starts the request.
		// Later consumers share the same indexes, including across save sessions.
		return this.#request.promise;
	}

	// Capture the same request that a Svelte consumer awaits, when the Effect runs.
	readonly load = Effect.tryPromise({
		try: () => this.promise,
		catch: (cause) => new ItemMetadataLoadError({ cause }),
	});
}

export const itemMetadataResource = new ItemMetadataResource();
