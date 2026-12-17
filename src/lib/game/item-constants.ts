/*
	Runtime names for the coded values in the exported item catalog.

	The catalog is JSON, so these fields arrive as plain numbers or strings.
	Each constant is an `as const` object paired with a same-named union type:
	call sites read `ObjectCategory.Fish`, while catalog types accept the raw JSON
	literals without casts. (A TypeScript `enum` would reject a bare "chair"
	string and cannot be erased by type stripping.)
*/

/** How the game lets players clear a placed big craftable. */
export const Fragility = {
	PickUpWithAnyTool: 0,
	DestroyedIfHitWithAxeHoeOrPickaxe: 1,
	Indestructible: 2,
} as const;
export type Fragility = (typeof Fragility)[keyof typeof Fragility];

/** Furniture kinds, using the lowercase labels stored in the catalog. */
export const FurnitureType = {
	Chair: "chair",
	Bench: "bench",
	Couch: "couch",
	Armchair: "armchair",
	Dresser: "dresser",
	LongTable: "long table",
	Painting: "painting",
	Lamp: "lamp",
	Decor: "decor",
	Other: "other",
	Bookcase: "bookcase",
	Table: "table",
	Rug: "rug",
	Window: "window",
	Fireplace: "fireplace",
	Bed: "bed",
	Torch: "torch",
	Sconce: "sconce",
} as const;
export type FurnitureType = (typeof FurnitureType)[keyof typeof FurnitureType];

/** The game's negative object category IDs, as stored in object records. */
export const ObjectCategory = {
	Gem: -2,
	Fish: -4,
	Egg: -5,
	Milk: -6,
	Cooking: -7,
	Crafting: -8,
	BigCraftable: -9,
	Mineral: -12,
	Meat: -14,
	MetalResources: -15,
	BuildingResources: -16,
	SellAtPierres: -17,
	SellAtPierresAndMarnies: -18,
	Fertilizer: -19,
	Junk: -20,
	Bait: -21,
	Tackle: -22,
	SellAtFishShop: -23,
	Furniture: -24,
	Ingredients: -25,
	ArtisanGoods: -26,
	Syrup: -27,
	MonsterLoot: -28,
	Equipment: -29,
	Seeds: -74,
	Vegetable: -75,
	Fruit: -79,
	Flower: -80,
	Forage: -81,
	Hat: -95,
	Ring: -96,
	Boots: -97,
	Weapon: -98,
	Tool: -99,
	Clothing: -100,
	Trinket: -101,
} as const;
export type ObjectCategory =
	(typeof ObjectCategory)[keyof typeof ObjectCategory];

// Reverse index for labelling raw category IDs. TypeScript enums built this map
// implicitly; an `as const` object needs it spelled out. Keys are the numeric
// IDs and values are the PascalCase member names above.
const objectCategoryNames = new Map<number, string>(
	Object.entries(ObjectCategory).map(([name, id]) => [id, name]),
);

/**
 * The member name for a raw category ID, or undefined when the game (or a data
 * pack) uses an ID this editor doesn't name.
 */
export function objectCategoryName(id: number): string | undefined {
	return objectCategoryNames.get(id);
}
