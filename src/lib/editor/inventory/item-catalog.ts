import { Schema } from "effect";

import { FurnitureType, type ItemInformation } from "$types/items";
import { TypeEnum } from "$types/save";

import {
	type T_StardewValley_Object,
	ValueSchema,
} from "../../../../generated/save-format/save.ts";
import {
	FurnitureTypeToNumber,
	ItemData,
	ItemDescription,
} from "../../ItemData.ts";
import { writeOptionalField } from "../../optional-field.ts";
import { Sprite } from "../../Sprite.svelte.ts";
import type { Item, KnownFields } from "../domain.ts";
import { immutableView } from "../immutable-view.ts";
import { type ItemVisual, readItemVisual } from "../item-presentation.ts";
import { nonemptyText } from "../plain-data.ts";
import { savedType, savedTypeId } from "../saved-types.ts";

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

/** One catalog choice. Its ID distinguishes flavored variants sharing a game ID. */
export interface CatalogEntry {
	readonly id: string;
	readonly name: string;
	readonly qualifiedId: string;
	readonly kind: string;
	readonly description: string;
	readonly raw: Item;
}

/** Picker-ready catalog metadata. Item construction stays private to the domain;
 * visual instructions are resolved only for choices the UI actually displays. */
export interface CatalogChoice extends Omit<CatalogEntry, "raw"> {
	// A missing sprite is an unavailable presentation value, not a saved field.
	readonly visual?: ItemVisual | undefined;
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
function color(value: string) {
	const channels = value.startsWith("#")
		? [
				value.slice(1, 3),
				value.slice(3, 5),
				value.slice(5, 7),
				nonemptyText(value.slice(7, 9)) ?? "ff",
			].map((part) => Number.parseInt(part, 16))
		: value
				.replace(/^rgb\(|\)$/g, "")
				.split(/[ ,]+/)
				.map(Number);
	const [R = 0, G = 0, B = 0, A = 255] = channels;
	return {
		B,
		G,
		R,
		A,
		PackedValue: ((A << 24) | (B << 16) | (G << 8) | R) >>> 0,
	};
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
function supportsConstruction(data: ItemInformation) {
	if (data._type === "Object") return !specializedObjects.has(data._key);
	if (data._type === "BigCraftable")
		return !specializedCraftables.has(data._key);
	if (data._type === "Tool")
		return data.class !== "GenericTool" && data.class !== "Lantern";
	if (data._type === "Weapon") return data._key !== "32" && data._key !== "33"; // Slingshots require attachments.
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
			data.boundingBoxSize !== undefined
		);
	}
	return true;
}

// `fresh` marks an item that will actually be placed, as opposed to a catalog
// preview, so per-instance values are only generated when they will be saved.
function construct(
	name: string,
	data: ItemInformation,
	fresh = false,
): Item | undefined {
	if (!supportsConstruction(data)) return;
	const type = saveTypes[data._type];
	const item: ItemDraft = {
		name: data.name,
		itemId: data._key,
		stack: 1,
		quality: 0,
		isRecipe: false,
		price: data.price ?? 0,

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
		item.numAttachmentSlots = data.attachmentSlots ?? 0;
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
				{ length: Math.max(2, data.attachmentSlots ?? 0) },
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
			minDamage: data.minDamage,
			maxDamage: data.maxDamage,
			speed: data.speed,
			addedPrecision: data.precision,
			addedDefense: data.defense,
			addedAreaOfEffect: data.areaOfEffect,
			knockback: data.knockback,
			critChance: data.critChance,
			critMultiplier: data.critMultiplier,
		} satisfies ItemDraft);
	}
	// Preview seeds are deterministic. The committed fresh trinket receives a seed
	// only at creation, so browsing does not generate or mutate an item instance.
	if (data._type === "Trinket") item.generationSeed = 0;
	// Rings are their own saved class. 1.6.15 stopped saving uniqueID, but before
	// 1.6.9 the game keyed ring light sources on it, and the editor still accepts
	// those saves: two glow rings sharing one ID would share one light. The old
	// game varied the ID per ring, so each placed ring gets its own random ID
	// rather than one fixed number per kind. Newer games skip the element.
	if (data._type === "Object" && data.type === TypeEnum.Ring) {
		item.$type = savedTypeId("Ring");
		// Any non-negative Int32 is valid; the game only adds it to a player ID.
		if (fresh) item.uniqueID = String(Math.floor(Math.random() * 2 ** 31));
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
		item.rotations = data.rotations ?? 1;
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
		if (data.boundingBoxSize) {
			item.boundingBox = rectangle(
				0,
				0,
				data.boundingBoxSize.width * 64,
				data.boundingBoxSize.height * 64,
			);
			item.defaultBoundingBox = structuredClone(item.boundingBox);
		}
		if (data.type === FurnitureType.Lamp) item.isLamp = true;
	}
	if ("canBeDyed" in data && data.canBeDyed)
		item.clothesColor = color("#FFFFFF");
	if ("edibility" in data) item.edibility = data.edibility;
	if (data._type === "Shirt" || data._type === "Pants")
		item.clothesType = data._type === "Shirt" ? "SHIRT" : "PANTS";
	if (data._type === "Boots")
		Object.assign(item, {
			defenseBonus: data.defense,
			immunityBonus: data.immunity,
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
		item.color = color(data.color);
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

/** Available new item records, loaded with Inventory rather than session startup. */
export const catalogEntries: readonly CatalogEntry[] = [...ItemData].flatMap(
	([id, data]) => {
		const raw = construct(id, data);
		return raw
			? [
					{
						id,
						// Keys include readable flavored variants; displayName may
						// still contain unresolved localization tokens.
						name: id,
						qualifiedId: `(${prefixes[data._type]})${data._key}`,
						kind: data._type,
						description: ItemDescription(data) ?? "",
						raw,
					},
				]
			: [];
	},
);
// Browsing a catalog needs no serialized item template. Keep the existing
// factory entries behind this projection and resolve sprites lazily so opening
// the editor does not eagerly construct drawings for every catalog variant.
export const catalogChoices: readonly CatalogChoice[] = Object.freeze(
	catalogEntries.map((entry) =>
		Object.freeze({
			id: entry.id,
			name: entry.name,
			qualifiedId: entry.qualifiedId,
			kind: entry.kind,
			description: entry.description,
			get visual() {
				return immutableView(readItemVisual(entry.raw));
			},
		}),
	),
);
const entriesById = new Map(catalogEntries.map((entry) => [entry.id, entry]));

/** Create a detached item from an exact catalog choice; callers cannot supply raw XML. */
export function createCatalogItem(id: string): Item | undefined {
	const entry = entriesById.get(id);
	if (!entry) return;
	// Reconstruct from trusted metadata instead of UI-exposed previews: even a caller
	// mutating a preview cannot introduce arbitrary fields into a newly placed item.
	const data = ItemData.get(id);
	if (!data) return;
	const raw = construct(id, data, true);
	if (raw?.$type === "StardewValley.Objects.Trinkets.Trinket")
		raw.generationSeed = Math.floor(Math.random() * 9999999);
	return raw;
}

/** Match names and qualified/unqualified IDs; exact matches precede broad browsing. */
export function searchCatalog(
	query: string,
	kind = "all",
	entries: readonly CatalogChoice[] = catalogChoices,
): readonly CatalogChoice[] {
	const search = query.trim().toLowerCase();
	return entries
		.filter(
			(entry) =>
				(kind === "all" || entry.kind === kind) &&
				(!(search !== "") ||
					entry.name.toLowerCase().includes(search) ||
					entry.id.toLowerCase().includes(search) ||
					entry.qualifiedId.toLowerCase() === search ||
					entry.qualifiedId.replace(/^\([^)]*\)/, "").toLowerCase() === search),
		)
		.sort((a, b) => {
			const rank = (entry: CatalogChoice) =>
				entry.qualifiedId.toLowerCase() === search ||
				entry.qualifiedId.replace(/^\([^)]*\)/, "").toLowerCase() === search ||
				entry.name.toLowerCase() === search ||
				entry.id.toLowerCase() === search
					? 0
					: entry.name.toLowerCase().startsWith(search)
						? 1
						: 2;
			// Resolve ties explicitly: zero means the next comparison owns ordering,
			// while either sign must retain its original sort direction.
			const rankOrder = rank(a) - rank(b);
			if (rankOrder !== 0) return rankOrder;
			const nameOrder = a.name.localeCompare(b.name);
			return nameOrder !== 0 ? nameOrder : a.id.localeCompare(b.id);
		});
}
