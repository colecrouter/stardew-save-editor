import { readRgba } from "../../shared/color.ts";
import { Sprite } from "../../ui/art/Sprite.svelte.ts";
import {
	type CatalogItem,
	readCatalogItem,
	resolveCatalogItem,
} from "../inventory/item-identity.ts";
import type { ItemMetadata } from "../inventory/item-metadata.ts";
import type { Farmer } from "../session/domain.ts";
import type { FarmerAppearance } from "./farmer-appearance.ts";

export interface AppearanceLayer {
	readonly part: string;
	readonly sheet: string;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly left: number;
	readonly top: number;
	readonly tint?: readonly number[] | undefined;
	readonly multiply?: boolean | undefined;
	readonly paletteColumn?: number | undefined;
}

/** Ready-to-render standing portrait. Coordinates are source pixels, including offsets from the body origin. */
export interface AppearancePreviewView {
	readonly layers: readonly AppearanceLayer[];
	readonly gender: "male" | "female";
	readonly bootPalette?:
		| { readonly sheet: string; readonly row: number }
		| undefined;
	readonly notice?: string | undefined;
}

// Both save readers supply these appearance fields. The projection needs item
// identity and display values, so legacy XML wrappers never become codec DTOs.
type PreviewColor = Partial<Record<"R" | "G" | "B" | "A", number | undefined>>;
type PreviewClothing = CatalogItem & {
	indexInTileSheet?: number | undefined;
	clothesColor?: PreviewColor | null | undefined;
};
export type PreviewFarmer = {
	[
		Field in
			| "gender"
			| "skin"
			| "hair"
			| "accessory"
			| "shoes"
			| "pants"
			| "shirt"
	]?: Farmer[Field] | undefined;
} & {
	newEyeColor?: PreviewColor | null | undefined;
	hairstyleColor?: PreviewColor | null | undefined;
	pantsColor?: PreviewColor | null | undefined;
	pantsItem?: PreviewClothing | null | undefined;
	shirtItem?: PreviewClothing | null | undefined;
	boots?:
		| (CatalogItem & { indexInColorSheet?: number | undefined })
		| null
		| undefined;
	hat?:
		| (CatalogItem & {
				hairDrawType?: number | undefined;
				ignoreHairstyleOffset?: boolean | undefined;
		  })
		| null
		| undefined;
};

/** Capture only the scalars used to draw the portrait so the published view
 * can be frozen without retaining equipment records or mod extension data. */
export function readPortraitFarmer(farmer: Farmer): PreviewFarmer {
	const color = (value: PreviewColor | null | undefined) =>
		value == null ? value : { R: value.R, G: value.G, B: value.B, A: value.A };
	const clothing = (value: PreviewClothing | null | undefined) =>
		value == null
			? value
			: {
					...readCatalogItem(value),
					indexInTileSheet: value.indexInTileSheet,
					clothesColor: color(value.clothesColor),
				};

	return {
		gender: farmer.gender,
		skin: farmer.skin,
		hair: farmer.hair,
		accessory: farmer.accessory,
		shoes: farmer.shoes,
		pants: farmer.pants,
		shirt: farmer.shirt,
		newEyeColor: color(farmer.newEyeColor),
		hairstyleColor: color(farmer.hairstyleColor),
		pantsColor: color(farmer.pantsColor),
		pantsItem: clothing(farmer.pantsItem),
		shirtItem: clothing(farmer.shirtItem),
		// Retain an equipped but unresolved item so the renderer can still
		// honor saved draw flags and report a missing catalog entry.
		boots:
			farmer.boots == null
				? farmer.boots
				: {
						...readCatalogItem(farmer.boots),
						indexInColorSheet: farmer.boots.indexInColorSheet,
					},
		hat:
			farmer.hat == null
				? farmer.hat
				: {
						...readCatalogItem(farmer.hat),
						hairDrawType: farmer.hat.hairDrawType,
						ignoreHairstyleOffset: farmer.hat.ignoreHairstyleOffset,
					},
	};
}

// Clothing dyes always reach the game renderer with full alpha.
function opaqueTint(color: readonly number[] | undefined) {
	return color === undefined
		? undefined
		: [color[0] ?? 255, color[1] ?? 255, color[2] ?? 255, 255];
}

function shirtDefaultTint(value: string | undefined) {
	// The catalog stores the game's RGB triples; the base shirt and missing
	// colors both draw with white, which leaves the texture unchanged.
	const channels = value?.trim().split(/\s+/).map(Number);
	return channels?.length === 3 ? opaqueTint(channels) : undefined;
}

/** Compose the front-facing frame without constructing equipment or editing saved fields. */
export function appearanceLayers(
	farmer: PreviewFarmer | undefined,
	catalog: ItemMetadata,
	farmerAppearance: FarmerAppearance,
): AppearancePreviewView {
	const layers: AppearanceLayer[] = [];
	if (
		!farmer ||
		(farmer.gender !== "Male" && farmer.gender !== "Female") ||
		farmer.skin === undefined
	)
		return {
			layers,
			gender: "male",
			notice: "This saved appearance cannot be previewed.",
		};

	const gender = farmer.gender === "Male" ? "male" : "female";
	const female = gender === "female";
	// Palette rows follow the game texture. The split body masks run in the
	// reverse order, with the lightest shade at the left of the sheet.
	const skin = farmerAppearance.skinColors[farmer.skin]?.slice().reverse();
	if (skin === undefined)
		return { layers, gender, notice: "This custom skin cannot be previewed." };

	const add = (
		part: string,
		sheet: string,
		x: number,
		y: number,
		options: Partial<Omit<AppearanceLayer, "part" | "sheet" | "x" | "y">> = {},
	) =>
		layers.push({
			part,
			sheet,
			x,
			y,
			width: 16,
			height: 32,
			left: 0,
			top: 0,
			...options,
		});

	const skinLayer = (part: string, sheet: string) => {
		// The split art has one frame per skin shade, ordered light to dark.
		for (const [index, color] of skin.entries()) {
			add(part, sheet, index * 16, 0, { tint: color });
		}
	};
	skinLayer("base", `/assets/${gender}_farmer.png`);

	const boots =
		farmer.boots == null
			? undefined
			: resolveCatalogItem(farmer.boots, catalog);
	// Missing XML keeps the farmer constructor’s palette. Invalid text falls back below.
	const savedShoes = farmer.shoes ?? "2";
	const separator = savedShoes.lastIndexOf(":");
	const savedRow = savedShoes.slice(separator + 1).trim();
	const parsedRow = /^\+?\d+$/.test(savedRow) ? Number(savedRow) : undefined;
	// Boots.onEquip uses the equipment's palette row. A saved texture reference
	// can supply modded metadata even when the equipped item is unknown locally.
	const bootRow =
		farmer.boots?.indexInColorSheet ??
		(boots?._type === "Boots" ? boots.colorIndex : parsedRow) ??
		12;
	const palettePath = boots?._type === "Boots" ? boots.colorTexture : undefined;
	// When a known boot supplies a different row, a saved path/row pair may
	// describe the previous equipment. Keep the pair together in that case.
	const savedPath =
		separator >= 0 && (boots?._type !== "Boots" || bootRow === parsedRow)
			? savedShoes.slice(0, separator)
			: undefined;
	const customPath = palettePath ?? savedPath;
	const normalizedPath = customPath
		?.replaceAll("\\", "/")
		.replace(/\.png$/i, "");
	const builtInPalette =
		normalizedPath?.toLowerCase() === "characters/farmer/shoecolors";
	const bootPalette =
		normalizedPath !== undefined && !builtInPalette
			? {
					sheet: `/assets/${normalizedPath}.png`,
					row: bootRow,
				}
			: undefined;

	// The game swaps shade slots in darkest-to-lightest order. Each slot
	// corresponds to a different frame in the split footwear sheet.
	const fallbackRow =
		bootPalette === undefined && bootRow >= 0
			? Math.min(bootRow, farmerAppearance.shoeColors.length - 1)
			: 12;
	for (const [column, x] of [48, 32, 16, 0].entries()) {
		add("boots", `/assets/${gender}_farmer_boots.png`, x, 0, {
			tint: farmerAppearance.shoeColors[fallbackRow]?.[column],
			paletteColumn: column,
		});
	}

	// Farmer.GetDisplayPants/GetDisplayShirt prefer a valid appearance override,
	// then equipped clothing, then the game's fixed underwear frame indices.
	const rawPants = farmer.pantsItem;
	const rawShirt = farmer.shirtItem;
	const pantsOverride = catalog.pants.get(farmer.pants ?? "");
	// The game's save migration adds 1000 to the pre-1.6 shirt indices.
	const savedShirt = farmer.shirt ?? "";
	const shirtOverride = catalog.shirts.get(
		/^\d{1,3}$/.test(savedShirt)
			? String(Number(savedShirt) + 1000)
			: savedShirt,
	);
	const equippedPants =
		rawPants == null ? undefined : resolveCatalogItem(rawPants, catalog);
	const equippedShirt =
		rawShirt == null ? undefined : resolveCatalogItem(rawShirt, catalog);
	const pants =
		pantsOverride ??
		(equippedPants?._type === "Pants" ? equippedPants : undefined);
	const shirt =
		shirtOverride ??
		(equippedShirt?._type === "Shirt" ? equippedShirt : undefined);
	const pantsIndex =
		(pantsOverride === undefined && pants !== undefined
			? rawPants?.indexInTileSheet
			: undefined) ??
		pants?.spriteIndex ??
		farmerAppearance.underwear.pants;
	const shirtIndex =
		(shirtOverride === undefined && shirt !== undefined
			? rawShirt?.indexInTileSheet
			: undefined) ??
		shirt?.spriteIndex ??
		(female
			? farmerAppearance.underwear.femaleShirt
			: farmerAppearance.underwear.maleShirt);
	const pantsTint = opaqueTint(
		readRgba(
			farmer.pants !== undefined && farmer.pants !== "-1"
				? farmer.pantsColor
				: rawPants?.clothesColor,
		),
	);
	const shirtTint =
		shirtOverride === undefined
			? opaqueTint(readRgba(rawShirt?.clothesColor))
			: shirtDefaultTint(shirtOverride.defaultColor);

	// Pants animate in 192×688 blocks. The front-facing idle frame starts
	// the block, and the female version is six 16px frames to the right.
	add(
		"pants",
		`/assets/${pants?.texture == null || pants.texture === "" ? "pants.png" : pants.texture}`,
		(pantsIndex % 10) * 192 + (female ? 96 : 0),
		Math.floor(pantsIndex / 10) * 688,
		{ tint: pantsTint, multiply: true },
	);
	add("eyes", `/assets/${gender}_farmer_other.png`, 0, 0);
	add("iris", `/assets/${gender}_farmer_other.png`, 16, 0, {
		tint: readRgba(farmer.newEyeColor),
	});

	// The base shirt and dye overlay have separate source regions. Even a
	// non-dyeable shirt can have pixels in the second half of the atlas.
	const shirtSheet = `/assets/${shirt?.texture == null || shirt.texture === "" ? "shirts.png" : shirt.texture}`;
	const shirtX = (shirtIndex % 16) * 8;
	const shirtY = Math.floor(shirtIndex / 16) * 32;
	const shirtPlacement = {
		width: 8,
		height: 8,
		left: 4,
		top: female ? 16 : 15,
	};
	add("shirt", shirtSheet, shirtX, shirtY, shirtPlacement);
	add("shirt-dye", shirtSheet, shirtX + 128, shirtY, {
		...shirtPlacement,
		tint: shirtTint,
		multiply: true,
	});

	let notice: string | undefined;
	const hat =
		farmer.hat == null ? undefined : resolveCatalogItem(farmer.hat, catalog);
	if (
		(farmer.hat != null && hat?._type !== "Hat") ||
		(rawShirt != null && equippedShirt?._type !== "Shirt") ||
		(rawPants != null && equippedPants?._type !== "Pants") ||
		(farmer.boots != null &&
			boots?._type !== "Boots" &&
			bootPalette === undefined)
	)
		notice =
			"Some imported equipment cannot be previewed; clothing stand-ins may be shown.";

	const hairTint = readRgba(farmer.hairstyleColor);
	// Use the game's draw flags for each atlas slot. The picker separately
	// restricts edits to the IDs the game accepts.
	const accessory = farmerAppearance.accessories[farmer.accessory ?? -1];
	const drawAccessory = () => {
		if (accessory === undefined) return;
		add("accessory", "/assets/accessories.png", accessory.x, accessory.y, {
			height: 16,
			top: female ? 3 : 2,
			tint: accessory.hairTint ? hairTint : undefined,
			multiply: true,
		});
	};
	if (accessory?.underHair === true) drawAccessory();

	const savedHair = farmer.hair ?? 0;
	const hairMode =
		hat?._type === "Hat"
			? (farmer.hat?.hairDrawType ??
				(hat.hidesHair === true ? 2 : hat.showRealHair ? 0 : 1))
			: 0;
	// Full-hair hats keep the selected style, obscuring hats use the game's
	// shorter lookup, and masks marked HideHair omit the hair layer entirely.
	if (hairMode !== 2) {
		const frame = farmerAppearance.hairFrame(savedHair, hairMode === 1);
		if (frame !== undefined) {
			add("hair", `/assets/${frame.sheet}`, frame.x, frame.y, {
				height: 32,
				top: 1 + (female ? Number(savedHair < 16) : -Number(savedHair >= 16)),
				tint: hairTint,
				multiply: true,
			});
		} else if (savedHair !== -1)
			notice ??= "This custom hairstyle cannot be previewed.";
	}
	if (accessory?.underHair === false) drawAccessory();

	if (hat?._type === "Hat") {
		const sprite = new Sprite(hat);
		const offset =
			(farmer.hat?.ignoreHairstyleOffset ?? hat.skipHairstyleOffset)
				? 0
				: (farmerAppearance.hatOffsets[
						savedHair % farmerAppearance.hatOffsets.length
					] ?? 0) / 4;
		add(
			"hat",
			`/assets/${sprite.sheet}`,
			sprite.sourceRect.x,
			sprite.sourceRect.y,
			{ width: 20, height: 20, left: -2, top: (female ? -1 : -2) + offset },
		);
	}
	skinLayer("arms", `/assets/${gender}_farmer_arms.png`);
	return {
		layers,
		gender,
		notice,
		...(bootPalette === undefined ? {} : { bootPalette }),
	};
}
