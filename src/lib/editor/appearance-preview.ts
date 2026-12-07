import {
	PrimaryBootColors,
	PrimarySkinColors,
	QuaternaryBootColors,
	SecondaryBootColors,
	SecondarySkinColors,
	TertiaryBootColors,
	TertiarySkinColors,
} from "../CharacterColors.ts";
import { readRgba } from "../color.ts";
import {
	type CatalogItem,
	ItemData,
	ResolveItemData,
	Shirts,
} from "../ItemData.ts";
import { Sprite } from "../Sprite.svelte.ts";
import type { Farmer } from "./domain.ts";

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
type PreviewColor = Pick<
	NonNullable<Farmer["pantsColor"]>,
	"R" | "G" | "B" | "A"
>;
type PreviewClothing = CatalogItem & {
	indexInTileSheet?: number | undefined;
	clothesColor?: PreviewColor | null | undefined;
};
type PreviewFarmer = Pick<
	Farmer,
	"gender" | "skin" | "hair" | "accessory" | "shoes" | "pants" | "shirt"
> & {
	newEyeColor?: PreviewColor | null;
	hairstyleColor?: PreviewColor | null;
	pantsColor?: PreviewColor | null;
	pantsItem?: PreviewClothing | null;
	shirtItem?: PreviewClothing | null;
	boots?: (CatalogItem & { indexInColorSheet?: number | undefined }) | null;
	hat?:
		| (CatalogItem & { hairDrawType?: number; ignoreHairstyleOffset?: boolean })
		| null;
};

const pantsById = new Map(
	[...ItemData.values()].flatMap((item) =>
		item._type === "Pants" ? [[item._key, item] as const] : [],
	),
);

const hatOffsets = [0, 0, 0, 4, 0, 0, 3, 0, 4, 0, 0, 0, 0, 0, 0, 0];
const shortHairUnderHat = new Set([
	1, 5, 6, 9, 11, 17, 20, 23, 24, 25, 27, 28, 29, 30, 32, 33, 34, 36, 39, 41,
	43, 44, 45, 46, 47, 50, 51, 52, 53, 54, 55,
]);
// Farmer.getHair remaps vanilla styles for obscuring hats. HairData supplies
// separate covered frames on the second sheet, including negative metadata IDs.
const coveredHair = new Map([
	[3, 11],
	[18, 23],
	[19, 23],
	[21, 23],
	[31, 23],
	[42, 46],
	[48, 6],
	[49, 52],
	[101, -101],
	[104, 103],
	[106, 105],
	[107, -111],
	[108, 116],
	[109, -111],
	[110, -110],
	[111, 112],
	[114, -114],
	[115, -115],
	[117, 112],
]);
const coveredFrames = new Map([
	[-101, 18],
	[-114, 19],
	[-115, 20],
	[-110, 21],
	[-111, 22],
]);

function hairUnderHat(hair: number) {
	// Explicit replacements take priority. Short styles and metadata-backed
	// styles keep their existing frame unless they declare a covered frame.
	const replacement = coveredHair.get(hair);
	if (replacement !== undefined) return replacement;
	if (shortHairUnderHat.has(hair) || hair >= 100) return hair;
	return hair >= 16 ? 30 : 7;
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
	const skin = [
		PrimarySkinColors[farmer.skin],
		SecondarySkinColors[farmer.skin],
		TertiarySkinColors[farmer.skin],
	];
	if (skin.some((color) => !color))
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
			if (color) add(part, sheet, index * 16, 0, { tint: readRgba(color) });
		}
	};
	skinLayer("base", `/img/${gender}_farmer.png`);

	const boots =
		farmer.boots == null ? undefined : ResolveItemData(farmer.boots);
	const savedShoes = farmer.shoes ?? "";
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
	const bootPalettes = [
		QuaternaryBootColors,
		TertiaryBootColors,
		SecondaryBootColors,
		PrimaryBootColors,
	];
	// The game swaps shade slots in darkest-to-lightest order. Each slot
	// corresponds to a different frame in the split footwear sheet.
	const fallbackRow =
		bootPalette === undefined && bootRow >= 0
			? Math.min(bootRow, PrimaryBootColors.length - 1)
			: 12;
	for (const [column, x] of [48, 32, 16, 0].entries()) {
		add("boots", `/img/${gender}_farmer_boots.png`, x, 0, {
			tint: readRgba(bootPalettes[column]?.[fallbackRow]),
			paletteColumn: column,
		});
	}

	// Farmer.GetDisplayPants/GetDisplayShirt prefer a valid appearance override,
	// then equipped clothing, then the game's fixed underwear frame indices.
	const rawPants = farmer.pantsItem;
	const rawShirt = farmer.shirtItem;
	const pantsOverride = pantsById.get(farmer.pants ?? "");
	// The game's save migration adds 1000 to the pre-1.6 shirt indices.
	const savedShirt = farmer.shirt ?? "";
	const shirtOverride = Shirts.get(
		/^\d{1,3}$/.test(savedShirt)
			? String(Number(savedShirt) + 1000)
			: savedShirt,
	);
	const equippedPants =
		rawPants == null ? undefined : ResolveItemData(rawPants);
	const equippedShirt =
		rawShirt == null ? undefined : ResolveItemData(rawShirt);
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
		14;
	const shirtIndex =
		(shirtOverride === undefined && shirt !== undefined
			? rawShirt?.indexInTileSheet
			: undefined) ??
		shirt?.spriteIndex ??
		(female ? 41 : 209);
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
	add("eyes", `/img/${gender}_farmer_other.png`, 0, 0);
	add("iris", `/img/${gender}_farmer_other.png`, 16, 0, {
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
	const hat = farmer.hat == null ? undefined : ResolveItemData(farmer.hat);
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
	const accessory = farmer.accessory ?? -1;
	const facialHair = accessory < 6 || (accessory >= 19 && accessory <= 22);
	const drawAccessory = () => {
		if (accessory >= 0 && accessory <= 31) {
			add(
				"accessory",
				"/assets/accessories.png",
				(accessory % 8) * 16,
				Math.floor(accessory / 8) * 32,
				{
					height: 16,
					top: female ? 3 : 2,
					tint: facialHair ? hairTint : undefined,
					multiply: true,
				},
			);
		}
	};
	const underHair = accessory < 8 || facialHair;
	if (underHair) drawAccessory();

	const savedHair = farmer.hair ?? 0;
	const hairMode =
		hat?._type === "Hat"
			? (farmer.hat?.hairDrawType ??
				(hat.hidesHair === true ? 2 : hat.showRealHair ? 0 : 1))
			: 0;
	// Full-hair hats keep the selected style, obscuring hats use the game's
	// shorter lookup, and masks marked HideHair omit the hair layer entirely.
	if (hairMode !== 2) {
		const hair = hairMode === 1 ? hairUnderHat(savedHair) : savedHair;
		const extraFrame =
			coveredFrames.get(hair) ??
			(hair >= 100 && hair <= 117 ? hair - 100 : undefined);
		const frame = extraFrame ?? hair;
		if (extraFrame !== undefined || (frame >= 0 && frame <= 55)) {
			add(
				"hair",
				extraFrame === undefined
					? "/assets/hairstyles.png"
					: "/assets/hairstyles2.png",
				(frame % 8) * 16,
				Math.floor(frame / 8) * (extraFrame === undefined ? 96 : 128),
				{
					height: 32,
					top: 1 + (female ? Number(savedHair < 16) : -Number(savedHair >= 16)),
					tint: hairTint,
					multiply: true,
				},
			);
		} else if (hair !== -1)
			notice ??= "This custom hairstyle cannot be previewed.";
	}
	if (!underHair) drawAccessory();

	if (hat?._type === "Hat") {
		const sprite = new Sprite(hat);
		const offset =
			(farmer.hat?.ignoreHairstyleOffset ?? hat.skipHairstyleOffset)
				? 0
				: (hatOffsets[savedHair % 16] ?? 0) / 4;
		add(
			"hat",
			`/assets/${sprite.sheet}`,
			sprite.sourceRect.x,
			sprite.sourceRect.y,
			{ width: 20, height: 20, left: -2, top: (female ? -1 : -2) + offset },
		);
	}
	skinLayer("arms", `/img/${gender}_farmer_arms.png`);
	return {
		layers,
		gender,
		notice,
		...(bootPalette === undefined ? {} : { bootPalette }),
	};
}
