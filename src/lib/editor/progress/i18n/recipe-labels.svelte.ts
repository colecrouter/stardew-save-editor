import { recipeDefinitions, type RecipeKind } from "../recipe-data.ts";
import {
	RecipeInvalid,
	type RecipeIssue,
	type recipeIssues,
} from "../recipe-operations.ts";

const issues = $derived({
	knowledge: "This saved recipe knowledge is unsupported or ambiguous.",
	learn: "Learn this recipe before changing its crafted count.",
	unknown:
		"The output of this imported recipe is unknown; its cooked count cannot be edited safely.",
	counter: "This saved production counter is unsupported or ambiguous.",
	farmer: "Choose a farmer with an unambiguous saved identifier.",
	change: "Choose a valid recipe change.",
	missing: "This recipe is not available.",
	create: "Unknown recipes cannot be created.",
	catalog: "Could not check pending recipe rewards. Retry loading item data.",
	reward:
		"Mark the pending Community Center recipe reward collected before learning this recipe.",
	output: "This recipe's output is unknown.",
} satisfies typeof recipeIssues);
export function recipeIssue(issue: RecipeIssue | undefined) {
	return issue === undefined ? undefined : issues[issue];
}
export function recipeFeedback(failure: { readonly message: string }) {
	return failure instanceof RecipeInvalid
		? issues[failure.issue]
		: failure.message;
}

// Recipe keys can differ from their products. Match qualified output IDs
// instead of guessing from a name, and never look up modded recipe keys.
// Label modules can load before a save opens. Defer indexing until a recipe is displayed.
const outputs = $derived({
	cooking: new Map(
		recipeDefinitions("cooking").map((row) => [
			row.name,
			row.qualifiedOutputId,
		]),
	),
	crafting: new Map(
		recipeDefinitions("crafting").map((row) => [
			row.name,
			row.qualifiedOutputId,
		]),
	),
});
export function recipeName(
	recipes: ReadonlyMap<string, string>,
	kind: RecipeKind,
	name: string,
) {
	const id = outputs[kind].get(name);
	return id === undefined ? name : (recipes.get(id) ?? name);
}
// Fold only for search. The captured save key remains case-sensitive.
function fold(value: string) {
	return value
		.toLowerCase()
		.normalize(/* @wc-ignore */ "NFD")
		.replace(/\p{M}/gu, "")
		.replaceAll(/* @wc-ignore */ "œ", "oe")
		.replaceAll("’", "'");
}
export function recipeMatches(
	recipes: ReadonlyMap<string, string>,
	kind: RecipeKind,
	name: string,
	query: string,
) {
	const term = fold(query.trim());
	return (
		fold(name).includes(term) ||
		fold(recipeName(recipes, kind, name)).includes(term)
	);
}
export function countLabel(kind: RecipeKind, name: string) {
	return kind === "cooking" ? `${name} cooked` : `${name} crafted items`;
}
