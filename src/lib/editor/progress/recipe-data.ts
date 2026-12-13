import cookingOutputs from "../../../../generated/cookingrecipeoutputs.json";
import cooking from "../../../../generated/cookingrecipes.json";
import craftingOutputs from "../../../../generated/craftingrecipeoutputs.json";
import crafting from "../../../../generated/craftingrecipes.json";

const cookedIds = new Map<string, string>(Object.entries(cookingOutputs));
const craftedIds = new Map<string, string>(Object.entries(craftingOutputs));

export type RecipeKind = "cooking" | "crafting";

/** Saved knowledge uses recipe keys. Only cooking counts use bare item IDs. */
function definitions(names: readonly string[], kind: RecipeKind) {
	return names.map((name) => {
		const outputId = kind === "cooking" ? cookedIds.get(name) : undefined;
		return {
			name,
			outputId,
			// Qualify cooking objects for presentation without changing the save key.
			qualifiedOutputId:
				kind === "crafting"
					? craftedIds.get(name)
					: outputId === undefined
						? undefined
						: `(O)${outputId}`,
		};
	});
}

// Metadata is static for this build. Reuse it across all farmers/publications
// rather than rebuilding recipe metadata on every immediate field update.
const catalog = {
	cooking: definitions(cooking, "cooking"),
	crafting: definitions(crafting, "crafting"),
};
export function recipeDefinitions(
	kind: RecipeKind,
): ReadonlyArray<ReturnType<typeof definitions>[number]> {
	return catalog[kind];
}
