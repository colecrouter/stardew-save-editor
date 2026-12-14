import generatedGifts from "$generated/gifttastes.json";

import { guidanceItem, type GuidanceItem } from "../inventory/item-guidance.ts";
import type { ItemMetadata } from "../inventory/item-metadata.svelte.ts";
import { immutableView } from "../session/immutable-view.ts";

interface GeneratedGift {
	name: string;
	item: string;
	items?: string[];
}
interface GeneratedTastes {
	loves: GeneratedGift[];
	universalLoves: GeneratedGift[];
}
const tastes: Readonly<Record<string, GeneratedTastes>> = generatedGifts;
export interface LovedGift extends GuidanceItem {
	/** A grouped recommendation still searches every item it represents. */
	readonly matchingNames: readonly string[];
	readonly tooltip: string;
}
const caches = new WeakMap<
	ItemMetadata,
	Map<string, ReturnType<typeof projectGifts>>
>();
function projectGifts(name: string, catalog: ItemMetadata) {
	const project = (gifts: readonly GeneratedGift[]) =>
		gifts.map((gift): LovedGift => ({
			...guidanceItem(gift.item, catalog),
			name: gift.name,
			matchingNames: [...(gift.items ?? [gift.name])],
			tooltip: gift.items
				? `${gift.name}: ${gift.items.join(", ")}`
				: gift.name,
		}));
	return immutableView({
		loves: project(tastes[name]?.loves ?? []),
		universalLoves: project(tastes[name]?.universalLoves ?? []),
	});
}
const unknownGifts: ReturnType<typeof projectGifts> = immutableView({
	loves: [],
	universalLoves: [],
});
/** Personal and universal recommendations already include the game's taste overrides. */
export function relationshipGifts(name: string, catalog: ItemMetadata) {
	// Only the fixed game catalog belongs in this process-lifetime cache. Modded
	// names from successive saves must not accumulate as retained cache keys.
	if (!Object.hasOwn(tastes, name)) return unknownGifts;
	let cache = caches.get(catalog);
	if (!cache) {
		cache = new Map();
		caches.set(catalog, cache);
	}
	const existing = cache.get(name);
	if (existing) return existing;
	const projected = projectGifts(name, catalog);
	cache.set(name, projected);
	return projected;
}
/** Gift search is read-only and does not add a missing villager to the save. */
export function relationshipMatches(name: string, query: string) {
	const needle = query.trim().toLocaleLowerCase();
	if (name.toLocaleLowerCase().includes(needle)) return true;
	// Searching recommendations needs only the generated names, without artwork.
	const gifts = Object.hasOwn(tastes, name) ? tastes[name] : undefined;
	return [...(gifts?.loves ?? []), ...(gifts?.universalLoves ?? [])].some(
		(gift) =>
			[gift.name, ...(gift.items ?? [gift.name])].some((item) =>
				item.toLocaleLowerCase().includes(needle),
			),
	);
}
