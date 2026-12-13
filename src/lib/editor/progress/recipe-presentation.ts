import { Sprite } from "../../ui/art/Sprite.svelte.ts";
import { itemDescriptionKey } from "../inventory/item-description-key.ts";
import type { itemMetadataResource } from "../inventory/item-metadata.svelte.ts";

/** Display-only output metadata, independent of raw save records and legacy proxies. */
// Optional presentation members may be omitted or explicitly unavailable.
// These transient projections do not encode presence of serialized save fields.
export interface RecipePresentation {
	descriptionKey?: string;
	sprite?:
		| {
				sheet: string;
				sheetWidth: number;
				sheetHeight: number;
				x: number;
				y: number;
				width: number;
				height: number;
		  }
		| undefined;
}
/** Resolve presentation from the catalog passed by the awaiting recipe panel. */
export function recipePresentation(
	outputId: string | undefined,
	metadata: Awaited<typeof itemMetadataResource.promise>,
): RecipePresentation {
	// Object and big-craftable keys overlap. Use the generated family as well
	// as the ID so an output never borrows another item's art or text.
	if (outputId === undefined) return {};
	const info = outputId.startsWith("(O)")
		? metadata.objects.get(outputId.slice(3))
		: outputId.startsWith("(BC)")
			? metadata.bigCraftables.get(outputId.slice(4))
			: undefined;
	if (!info) return {};
	const sprite = new Sprite(info);
	const result: RecipePresentation = {
		descriptionKey: itemDescriptionKey(info),
	};
	// A catalog entry can exist without a supported sheet rectangle. Never draw
	// another cell as a substitute for a missing recipe picture.
	if (sprite.sourceRect.width > 0 && sprite.sourceRect.height > 0) {
		result.sprite = {
			sheet: `/assets/${sprite.sheet}`,
			sheetWidth: sprite.sheetSize.width,
			sheetHeight: sprite.sheetSize.height,
			...sprite.sourceRect,
		};
	}
	return result;
}
