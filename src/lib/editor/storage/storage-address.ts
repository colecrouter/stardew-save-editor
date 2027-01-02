import { Schema } from "effect";

// A saved uniqueName can contain a path separator or equal a vanilla ID.
// Keep each literal intact and distinguish a missing location from saved text.
export const storageAddress = Schema.Struct({
	parts: Schema.Array(
		Schema.Union([
			Schema.Struct({ id: Schema.String }),
			Schema.Struct({ custom: Schema.String }),
			Schema.Struct({ missing: Schema.Literal("location") }),
		]),
	),
	name: Schema.String,
	tile: Schema.String,
});
export type StorageAddress = typeof storageAddress.Type;

// Use the full tagged path for filtering and cache reuse. A flat string would
// collapse a custom "Farm" and a vanilla Farm into the same option.
export function storageLocationKey(address: StorageAddress | undefined) {
	return JSON.stringify(address?.parts ?? []);
}
