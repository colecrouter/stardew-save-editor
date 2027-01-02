import {
	bindImmediateField,
	type DomainEditPort,
} from "../fields/field-binding.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import {
	countLabel,
	recipeFeedback,
	recipeIssue,
	recipeName,
} from "./i18n/recipe-labels.svelte.ts";
import type { RecipeKind } from "./recipe-data.ts";
import { type RecipeFarmerView, setRecipe } from "./recipe-operations.ts";

/** Capture recipe/farmer identity before queued work can outlive page selection. */
export function createRecipeDomain(
	recipes: ReadonlyMap<string, string>,
	view: ImmutableView<RecipeFarmerView>,
	kind: RecipeKind,
	model: DomainEditPort,
) {
	return {
		...view,
		reason: recipeIssue(view.issue),
		rows: view[kind].map((row) => {
			const displayName = recipeName(recipes, kind, row.name);
			const countKey = `recipes:${JSON.stringify([view.farmerId, kind, row.outputId ?? row.name, "count"])}`;
			const count = bindImmediateField(
				model,
				{
					key: countKey,
					label: countLabel(kind, displayName),
					value: row.count,
					available: row.countSupported,
					reason: recipeIssue(row.countIssue),
					formatError: recipeFeedback,
					constraints: { min: 0, max: 2147483647, step: 1 },
				},
				(value: number) =>
					setRecipe({
						farmerId: view.farmerId,
						recipeKind: kind,
						name: row.name,
						kind: "count",
						value,
					}),
			);
			return {
				...row,
				displayName,
				reason: recipeIssue(row.issue),
				fields: { count },
				setKnown: (value: boolean) =>
					model.commands.transact(
						setRecipe({
							farmerId: view.farmerId,
							recipeKind: kind,
							name: row.name,
							kind: "known",
							value,
						}),
					),
				reset: () =>
					model.commands.transact(
						setRecipe({
							farmerId: view.farmerId,
							recipeKind: kind,
							name: row.name,
							kind: "reset",
						}),
					),
			};
		}),
	};
}
