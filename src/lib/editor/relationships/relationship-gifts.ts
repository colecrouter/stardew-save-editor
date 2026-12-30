import { guidanceItem, type GuidanceItem } from "../inventory/item-guidance.ts";
import type { ItemMetadata } from "../inventory/item-metadata.ts";
import { immutableView } from "../session/immutable-view.ts";
import type { GiftTastes } from "./gift-tastes.ts";

type VillagerTastes = GiftTastes[string];
export interface LovedGift extends GuidanceItem {
	/** A grouped recommendation still searches every item it represents. */
	readonly matchingNames: readonly string[];
	readonly grouped: boolean;
}
const caches = new WeakMap<
	ItemMetadata,
	WeakMap<VillagerTastes, ReturnType<typeof projectGifts>>
>();
function projectGifts(tastes: VillagerTastes, catalog: ItemMetadata) {
	const project = (gifts: VillagerTastes["loves"]) =>
		gifts.map((gift): LovedGift => ({
			...guidanceItem(gift.item, catalog),
			name: gift.name,
			matchingNames: [...(gift.items ?? [gift.name])],
			grouped: gift.items !== undefined,
		}));
	return immutableView({
		loves: project(tastes.loves),
		universalLoves: project(tastes.universalLoves),
	});
}
const unknownGifts: ReturnType<typeof projectGifts> = immutableView({
	loves: [],
	universalLoves: [],
});
/** Personal and universal recommendations already include the game's taste overrides. */
export function relationshipGifts(
	name: string,
	catalog: ItemMetadata,
	tastes: GiftTastes,
) {
	// Cache the projection by its two input snapshots. Modded names without
	// generated tastes share the empty result.
	const villager = Object.hasOwn(tastes, name) ? tastes[name] : undefined;
	if (!villager) return unknownGifts;
	let cache = caches.get(catalog);
	if (!cache) {
		cache = new WeakMap();
		caches.set(catalog, cache);
	}
	const existing = cache.get(villager);
	if (existing) return existing;
	const projected = projectGifts(villager, catalog);
	cache.set(villager, projected);
	return projected;
}
/** Gift search is read-only and does not add a missing villager to the save. */
export function relationshipMatches(
	name: string,
	query: string,
	tastes?: GiftTastes,
	matchesTranslation?: (item: string) => boolean,
) {
	// Keep source names searchable while the localized catalog is loading.
	const needle = query.trim().toLowerCase();
	if (name.toLowerCase().includes(needle)) return true;
	// Searching recommendations needs only the generated names, without artwork.
	const gifts =
		tastes && Object.hasOwn(tastes, name) ? tastes[name] : undefined;
	return [...(gifts?.loves ?? []), ...(gifts?.universalLoves ?? [])].some(
		(gift) =>
			[gift.name, ...(gift.items ?? [gift.name])].some(
				(item) =>
					item.toLowerCase().includes(needle) ||
					matchesTranslation?.(item) === true,
			),
	);
}
