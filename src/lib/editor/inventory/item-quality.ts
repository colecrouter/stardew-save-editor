import { ObjectCategory } from "$lib/game/item-constants.ts";

// These categories inform quality controls; they are not a complete
// classification of every item the game allows to have quality.
export const CategoriesWithQuality = new Set([
	ObjectCategory.Fish,
	ObjectCategory.Egg,
	ObjectCategory.Milk,
	ObjectCategory.Cooking,
	ObjectCategory.SellAtPierres,
	ObjectCategory.SellAtPierresAndMarnies,
	ObjectCategory.ArtisanGoods,
	ObjectCategory.Syrup,
	ObjectCategory.Vegetable,
	ObjectCategory.Fruit,
	ObjectCategory.Flower,
	ObjectCategory.Forage,
]);
