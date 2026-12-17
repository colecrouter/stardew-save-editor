import { Schema } from "effect";

import { FurnitureType } from "$lib/game/item-constants.ts";
import type { ItemInformation } from "$types/items";

import {
	type T_StardewValley_Object,
	ValueSchema,
} from "../../../../generated/save-format/save.ts";
import { packRgba, readCatalogColor } from "../../shared/color.ts";
import { writeOptionalField } from "../../shared/optional-field.ts";
import { Sprite } from "../../ui/art/Sprite.svelte.ts";
import type { Item, KnownFields } from "../session/domain.ts";
import { savedType, savedTypeId } from "../session/saved-types.ts";
import type { ItemConstructionData } from "./item-construction.svelte.ts";
// Furniture saves encode each catalog category as a numeric field.
const FurnitureTypeToNumber = new Map<FurnitureType, number>([
	[FurnitureType.Chair, 0],
	[FurnitureType.Bench, 1],
	[FurnitureType.Couch, 2],
	[FurnitureType.Armchair, 3],
	[FurnitureType.Dresser, 4],
	[FurnitureType.LongTable, 5],
	[FurnitureType.Painting, 6],
	[FurnitureType.Lamp, 7],
	[FurnitureType.Decor, 8],
	[FurnitureType.Other, 9],
	[FurnitureType.Bookcase, 10],
	[FurnitureType.Table, 11],
	[FurnitureType.Rug, 12],
	[FurnitureType.Window, 13],
	[FurnitureType.Fireplace, 14],
	[FurnitureType.Bed, 15],
	[FurnitureType.Torch, 16],
	[FurnitureType.Sconce, 17],
]);

// Construction selects the class after accumulating shared and family defaults.
// Retain every known field's generated value type, but exclude extension keys so
// a misspelled default cannot silently become opaque saved data.
type KnownItem = Exclude<Item, { $type: "$unknown" }>;
type ItemKeys<T> = T extends unknown ? keyof KnownFields<T> : never;
type ItemField<T, K> = T extends unknown
	? K extends keyof T
		? T[K]
		: never
	: never;
type ItemDraft = {
	[K in Exclude<ItemKeys<KnownItem>, "$type">]?: Exclude<
		ItemField<KnownItem, K>,
		undefined
	>;
} & {
	$type?: string;
	// Existing new-furniture defaults are retained as extension fields; the
	// generated serializer does not declare them as persisted Furniture members.
	sourceIndexOffset?: number;
	drawPosition?: { X: number; Y: number };
	// 1.6.15 no longer saves a ring's uniqueID, so it is an extension field. It
	// is a string because that is how decoding represents unknown elements.
	uniqueID?: string;
};

const categories: Partial<Record<ItemInformation["_type"], number>> = {
	BigCraftable: -9,
	Boots: -97,
	Pants: -100,
	Shirt: -100,
	Furniture: -24,
	Hat: -95,
	Weapon: -98,
	Tool: -99,
	Trinket: -101,
	Mannequin: -24,
};
const saveTypes: Partial<Record<ItemInformation["_type"], string>> = {
	Object: "Object",
	BigCraftable: "Object",
	Furniture: "Furniture",
	Weapon: "MeleeWeapon",
	Hat: "Hat",
	Shirt: "Clothing",
	Pants: "Clothing",
	Boots: "Boots",
	Trinket: "Trinket",
	Mannequin: "Mannequin",
};
const preserves: Record<string, T_StardewValley_Object["preserve"]> = {
	Pickles: "Pickle",
	"Aged Roe": "AgedRoe",
	Smoked: "SmokedFish",
	Wine: "Wine",
	Jelly: "Jelly",
	Juice: "Juice",
	Roe: "Roe",
	Honey: "Honey",
	Bait: "Bait",
};

// Construction applies only to new records from trusted generated metadata. Never
// run imported items through this factory: their opaque fields remain authoritative.
function savedCatalogColor(value: string) {
	const [R, G, B, A] = readCatalogColor(value);
	return { R, G, B, A, PackedValue: packRgba(R, G, B, A) };
}
function rectangle(x: number, y: number, width: number, height: number) {
	return {
		X: x,
		Y: y,
		Width: width,
		Height: height,
		Size: { X: width, Y: height },
		Location: { X: x, Y: y },
	};
}

// These catalog families need specialized serialized subclasses or game defaults
// beyond this factory. Do not silently create a base Object/Furniture stand-in.
const specializedObjects = new Set(["93", "710", "880"]); // Torch, Crab Pot, Combined Ring.
const specializedCraftables = new Set([
	// Signs and indoor planting carry their own specialized saved state.
	"37",
	"38",
	"39",
	"TextSign",
	"62",
	// Lit torches/braziers and campfires are not generic machine records.
	"72",
	"74",
	"143",
	"144",
	"145",
	"146",
	"147",
	"148",
	"149",
	"150",
	"151",
	"152",
	"153",
	"278",
	// Storage variants include refrigerators, shipping bins and auto-loaders.
	"130",
	"216",
	"232",
	"248",
	"256",
	"275",
	"BigChest",
	"BigStoneChest",
	// Casks, workbenches, mini-jukeboxes and item pedestals need subclass defaults.
	"163",
	"208",
	"209",
	"221",
]);
// The picker module uses the same defaults that building commands load.
type ItemConstructionLookupResult = ReturnType<ItemConstructionData["get"]>;

export function supportsConstruction(
	data: ItemInformation,
	defaults: ItemConstructionLookupResult,
) {
	if (data._type === "Object") return !specializedObjects.has(data._key);
	if (data._type === "BigCraftable")
		return !specializedCraftables.has(data._key);
	if (data._type === "Tool")
		return data.class !== "GenericTool" && data.class !== "Lantern";
	// Slingshots are their own saved class with an ammunition slot, not melee
	// weapons. Built here, one would be saved as a MeleeWeapon of type 4, which
	// the game cannot use. Every slingshot is excluded by its type (4), so the
	// Galaxy Slingshot is caught along with the Slingshot and Master Slingshot.
	if (data._type === "Weapon") return data.type !== 4;
	if (data._type === "Furniture") {
		return (
			![
				"dresser",
				"fishtank",
				"bed",
				"bed double",
				"bed child",
				"randomized_plant",
			].includes(data.type) &&
			data.tilesheetSize !== undefined &&
			defaults?.boundingBoxSize !== undefined
		);
	}
	return true;
}

/** Materialize a new save record only after a command has selected an item. */
export function constructCatalogItem(
	data: ItemInformation,
	defaults: ItemConstructionLookupResult,
): Item | undefined {
	if (!supportsConstruction(data, defaults)) return;
	const type = saveTypes[data._type];
	const item: ItemDraft = {
		name: data.name,
		itemId: data._key,
		stack: 1,
		quality: 0,
		isRecipe: false,
		price: defaults?.price ?? 0,

		hasBeenInInventory: true,
		SpecialVariable: 0,
		isLostItem: false,
		specialItem: false,
		tileLocation: { X: 0, Y: 0 },
		boundingBox: rectangle(0, 0, 64, 64),
		canBeSetDown: true,
		canBeGrabbed: true,
		bigCraftable: data._type === "BigCraftable",
	};
	// Unavailable constructor metadata leaves a field absent in the saved record.
	writeOptionalField(
		item,
		"$type",
		type != null && type !== "" ? savedTypeId(type) : undefined,
	);
	writeOptionalField(item, "parentSheetIndex", data.spriteIndex ?? undefined);
	writeOptionalField(item, "indexInTileSheet", data.spriteIndex ?? undefined);
	writeOptionalField(
		item,
		"category",
		"category" in data ? data.category : categories[data._type],
	);
	// Each family contributes its actual saved representation rather than inheriting
	// proxy initialization effects or depending on a mounted component/effect root.
	if (data._type === "Object") item.type = data.type;
	if (data._type === "BigCraftable") item.type = "Crafting";
	if (data._type === "Tool") {
		// Metadata owns the tool class and level. Name suffixes confuse shop-only
		// Trash Can upgrades with WateringCan, and old rod maps omit advanced rods.
		item.$type = savedTypeId(data.class);
		item.upgradeLevel = data.upgradeLevel ?? 0;
		item.numAttachmentSlots = defaults?.attachmentSlots ?? 0;
		const menuIndex =
			data.menuSpriteIndex != null && data.menuSpriteIndex >= 0
				? data.menuSpriteIndex
				: data.spriteIndex;
		item.initialParentTileIndex = data.spriteIndex;
		item.currentParentTileIndex = data.spriteIndex;
		item.indexOfMenuItemView = menuIndex;
		if (data.class === "FishingRod") {
			// The game's rod representation retains two empty attachment positions
			// even for Bamboo; advanced rods extend that list to three positions.
			item.attachments = Array.from(
				{ length: Math.max(2, defaults?.attachmentSlots ?? 0) },
				() => null,
			);
		}
		if (data.class === "WateringCan") {
			item.IsBottomless = false;
			item.isBottomless = false;
		}
	}
	// The game persists weapon and boots stats on each instance. Seed those
	// explicit fields from metadata instead of depending on proxy construction.
	if (data._type === "Weapon") {
		Object.assign(item, {
			// The swing animation is chosen by the saved type, so it must be written.
			// A missing element loads as 0, the stabbing-sword type. The game has no
			// animation for that type, so a farmer who swings it freezes in place.
			// Weapon data still lists many swords as 0 (Dragontooth Cutlass,
			// Tempered Broadsword, Scythe), but the game turns those into slashing
			// swords (3) when it creates them. Saves made by the game show 3 for
			// these swords, so a new sword matches that. The other types (1 dagger,
			// 2 club or hammer) are saved exactly as the data lists them.
			type: data.type === 0 ? 3 : data.type,
			minDamage: defaults?.minDamage,
			maxDamage: defaults?.maxDamage,
			speed: defaults?.speed,
			addedPrecision: defaults?.precision,
			addedDefense: defaults?.defense,
			addedAreaOfEffect: defaults?.areaOfEffect,
			knockback: defaults?.knockback,
			critChance: defaults?.critChance,
			critMultiplier: defaults?.critMultiplier,
		} satisfies ItemDraft);
	}
	// Seeds belong to the new saved instance.
	if (data._type === "Trinket")
		item.generationSeed = Math.floor(Math.random() * 9999999);
	// Rings are their own saved class. 1.6.15 stopped saving uniqueID, but before
	// 1.6.9 the game keyed ring light sources on it, and the editor still accepts
	// those saves: two glow rings sharing one ID would share one light. The old
	// game varied the ID per ring, so each placed ring gets its own random ID
	// rather than one fixed number per kind. Newer games skip the element.
	if (data._type === "Object" && data.type === "Ring") {
		item.$type = savedTypeId("Ring");
		// Any non-negative Int32 is valid; the game only adds it to a player ID.
		item.uniqueID = String(Math.floor(Math.random() * 2 ** 31));
	}
	// Preserve the legacy new-hat representation and its hair-rendering flags;
	// none of these defaults are applied to existing imported hats.
	if (data._type === "Hat")
		Object.assign(item, {
			which: null,
			skipHairDraw: data.showRealHair,
			ignoreHairstyleOffset: data.skipHairstyleOffset,
		} satisfies ItemDraft);
	if (data._type === "Furniture") {
		// Furniture stores a numeric subtype separately from Object.type. New
		// records materialize tile geometry at the game's 64-pixel world scale.
		item.furniture_type = FurnitureTypeToNumber.get(data.type);
		item.rotations = defaults?.rotations ?? 1;
		item.currentRotation = 0;
		item.sourceIndexOffset = 0;
		item.drawPosition = { X: 0, Y: 0 };
		const sprite = new Sprite(data);
		if (data.tilesheetSize) {
			item.sourceRect = rectangle(
				sprite.sourceRect.x,
				sprite.sourceRect.y,
				data.tilesheetSize.width * 16,
				data.tilesheetSize.height * 16,
			);
			item.defaultSourceRect = structuredClone(item.sourceRect);
		}
		if (defaults?.boundingBoxSize) {
			item.boundingBox = rectangle(
				0,
				0,
				defaults.boundingBoxSize.width * 64,
				defaults.boundingBoxSize.height * 64,
			);
			item.defaultBoundingBox = structuredClone(item.boundingBox);
		}
		if (data.type === FurnitureType.Lamp) item.isLamp = true;
	}
	if ("canBeDyed" in data && data.canBeDyed)
		item.clothesColor = savedCatalogColor("#FFFFFF");
	writeOptionalField(item, "edibility", defaults?.edibility);
	if (data._type === "Shirt" || data._type === "Pants")
		item.clothesType = data._type === "Shirt" ? "SHIRT" : "PANTS";
	if (data._type === "Boots")
		Object.assign(item, {
			defenseBonus: defaults?.defense,
			immunityBonus: defaults?.immunity,
			indexInColorSheet: data.colorIndex,
		} satisfies ItemDraft);
	if (
		"unpreservedItemId" in data &&
		data.unpreservedItemId != null &&
		data.unpreservedItemId !== "" &&
		data.preservedItemName !== undefined
	) {
		// Version 1.6 ingredients also have string IDs such as Goby and Carrot.
		// Keep numeric legacy IDs numeric while preserving these string IDs.
		item.preservedParentSheetIndex = data.unpreservedItemId;
		item.preserve =
			data.preservedItemName === "Dried"
				? data._key === "DriedMushrooms"
					? "DriedMushroom"
					: "DriedFruit"
				: preserves[data.preservedItemName];
	}
	if (data.color != null && data.color !== "") {
		item.color = savedCatalogColor(data.color);
		if (data._type === "Object") item.$type = savedTypeId("ColoredObject");
	}
	if (!((savedType(item) ?? "") !== "")) return;
	// Generated metadata has optional fields. Omit those absent defaults deliberately;
	// unlike imported saves, these new records contain no opaque data to preserve.
	const clean: unknown = JSON.parse(JSON.stringify(item));
	// Resolve the selected family against the codec once at construction, rather
	// than asserting a dynamically selected discriminator matches its payload.
	const result = Schema.decodeUnknownSync(ValueSchema)({
		player: { items: [clean] },
	}).player?.items?.[0];
	if (!result) throw new Error("Constructed catalog item is missing");
	return result;
}
