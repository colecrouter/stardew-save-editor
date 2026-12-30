import { ResourceRequest } from "$lib/shared/resource-request.ts";

export type RecipeKind = "cooking" | "crafting";

/** Saved knowledge uses recipe keys. Only cooking counts use bare item IDs. */
function definitions(
	names: readonly string[],
	kind: RecipeKind,
	outputs: ReadonlyMap<string, string>,
) {
	return names.map((name) => {
		const outputId = kind === "cooking" ? outputs.get(name) : undefined;
		return {
			name,
			outputId,
			// Qualify cooking objects for presentation without changing the save key.
			qualifiedOutputId:
				kind === "crafting"
					? outputs.get(name)
					: outputId === undefined
						? undefined
						: `(O)${outputId}`,
		};
	});
}

// The editor publishes both recipe families in its first snapshot. Read
// their names and output keys concurrently and index them once per build.
export const recipeCatalog = new ResourceRequest(async () => {
	const [cooking, cookingOutputs, crafting, craftingOutputs] =
		await Promise.all([
			import("$resources/cookingrecipes"),
			import("$resources/cookingrecipeoutputs"),
			import("$resources/craftingrecipes"),
			import("$resources/craftingrecipeoutputs"),
		]);
	return {
		cooking: definitions(
			cooking.default,
			"cooking",
			new Map(Object.entries(cookingOutputs.default)),
		),
		crafting: definitions(
			crafting.default,
			"crafting",
			new Map(Object.entries(craftingOutputs.default)),
		),
	};
});

export function recipeDefinitions(
	kind: RecipeKind,
): ReadonlyArray<ReturnType<typeof definitions>[number]> {
	return recipeCatalog.required[kind];
}
