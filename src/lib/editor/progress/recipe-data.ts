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
	const cookingList = definitions(
		cooking.default,
		"cooking",
		new Map(Object.entries(cookingOutputs.default)),
	);
	const craftingList = definitions(
		crafting.default,
		"crafting",
		new Map(Object.entries(craftingOutputs.default)),
	);
	// Pre-index recipe output IDs once at catalog load so untracked callers
	// (such as search input handlers and history labels) never rebuild Maps.
	return {
		cooking: cookingList,
		crafting: craftingList,
		outputs: {
			cooking: new Map(
				cookingList.map((row) => [row.name, row.qualifiedOutputId]),
			),
			crafting: new Map(
				craftingList.map((row) => [row.name, row.qualifiedOutputId]),
			),
		},
	};
});

export function recipeDefinitions(
	kind: RecipeKind,
): ReadonlyArray<ReturnType<typeof definitions>[number]> {
	return recipeCatalog.required[kind];
}

export function recipeOutputIds(
	kind: RecipeKind,
): ReadonlyMap<string, string | undefined> {
	return recipeCatalog.required.outputs[kind];
}
