// Catalog shapes for the exporter's item records. The record values are JSON,
// so these types only describe them; runtime names for the coded fields live in
// $lib/game/item-constants.ts.
import type {
	Fragility,
	FurnitureType,
	ObjectCategory,
} from "$lib/game/item-constants.ts";

/** The base product labels stored alongside flavored artisan goods. */
export type PreserveLabel =
	| "Wine"
	| "Jelly"
	| "Pickles"
	| "Juice"
	| "Roe"
	| "Aged Roe"
	| "Honey"
	| "Bait"
	| "Dried"
	| "Smoked";

export interface ItemBase {
	_type: unknown;
	_key: string;
	// Basic info
	name: string;
	// Appearance
	texture?: string;
	spriteIndex?: number | null;
	color?: string;
}

export interface RegularObject extends ItemBase {
	_type: "Object";
	// Basic info
	// The catalog keeps the game's object type label, including labels added by data packs.
	type: string;
	category: ObjectCategory;
	// Edibility
	isDrink?: boolean;
	tags?: string[];
	color?: string;
	unpreservedItemId?: string;
	preservedItemName?: PreserveLabel;
}

export interface BigCraftable extends ItemBase {
	_type: "BigCraftable";
	_key: string;
	// Behavior
	fragility?: Fragility;
	canBePlacedIndoors?: boolean;
	canBePlacedOutdoors?: boolean;
	isLamp?: boolean;
}

export interface Boots extends ItemBase {
	_type: "Boots";
	colorIndex: number;
	colorTexture?: string;
}

export interface Pants extends ItemBase {
	_type: "Pants";
	// Appearance
	defaultColor?: string;
	canBeDyed?: boolean;
	isPrismatic?: boolean;
}

export interface Shirt extends ItemBase {
	_type: "Shirt";
	// Appearance
	defaultColor?: string;
	canBeDyed?: boolean;
	isPrismatic?: boolean;
	hasSleeves?: boolean;
}

export interface Furniture extends ItemBase {
	_type: "Furniture";
	type: FurnitureType;
	tilesheetSize?: Size;
	placementRestriction: PlacementRestriction;
	offLimitsForRandomSale?: boolean;
}

export interface Hat extends ItemBase {
	_type: "Hat";
	showRealHair: boolean;
	hidesHair?: boolean;
	skipHairstyleOffset: boolean;
}

export interface Tool extends ItemBase {
	_type: "Tool";
	class: ToolClass;
	salePrice?: number;
	// Appearance
	texture: string;
	spriteIndex: number;
	menuSpriteIndex?: number;
	upgradeLevel?: number;
}

export interface Weapon extends ItemBase {
	_type: "Weapon";
	// Basic info
	type: MeleeWeaponType;
	// Appearance
	texture: string;
	spriteIndex: number;
	// Game logic
	canBeLostOnDeath: boolean;
	mineBaseLevel: number;
	mineMinLevel: number;
}

export interface Trinket extends ItemBase {
	_type: "Trinket";
	trinketEffectClass: string;
	dropsNaturally: boolean;
	canBeReforged: boolean;
}

export interface Mannequin extends ItemBase {
	_type: "Mannequin";
	farmerTexture: string;
	displaysClothingAsMale: boolean;
	cursed: boolean;
}

export type ItemInformation =
	| RegularObject
	| BigCraftable
	| Boots
	| Pants
	| Shirt
	| Furniture
	| Hat
	| Tool
	| Weapon
	| Trinket
	| Mannequin;

/**
 * Where the game allows a piece of furniture to be placed. Only the catalog
 * (not editor logic) reads this, so it stays a type-only union:
 * -1 default, 0 indoors only, 1 outdoors only, 2 either.
 */
export type PlacementRestriction = -1 | 0 | 1 | 2;

/**
 * The game's melee weapon kinds: 0 stabbing sword, 1 dagger,
 * 2 club or hammer, 3 slashing sword. Weapon data also files slingshots
 * under weapons, as type 4. Catalog-only, so type-only.
 */
export type MeleeWeaponType = 0 | 1 | 2 | 3 | 4;

export type Size = { width: number; height: number };

export type Coordinates = { x: number; y: number };

export type ToolClass =
	| "Axe"
	| "FishingRod"
	| "Hoe"
	| "Lantern"
	| "MilkPail"
	| "Pan"
	| "Pickaxe"
	| "Wand"
	| "Shears"
	| "WateringCan"
	| "GenericTool";
