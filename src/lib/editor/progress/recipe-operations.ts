import { Data, Effect, Result, Schema } from "effect";

import { isBlueprint } from "../community/bundle-reward.ts";
import { readCommunity } from "../community/community-data.ts";
import { itemMetadataResource } from "../inventory/item-metadata.ts";
import { type Farmer, farmers, type SaveDocument } from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import { recipeDefinitions, type RecipeKind } from "./recipe-data.ts";

export class RecipeInvalid extends Data.TaggedError("RecipeInvalid")<{
	readonly message: string;
}> {}
const target = {
	farmerId: Schema.String,
	recipeKind: Schema.Literals(["cooking", "crafting"]),
	name: Schema.String,
};
const changeSchema = Schema.Union([
	Schema.Struct({
		...target,
		kind: Schema.Literal("known"),
		value: Schema.Boolean,
	}),
	Schema.Struct({
		...target,
		kind: Schema.Literal("count"),
		value: Schema.Number.check(
			Schema.isInt(),
			Schema.isBetween({ minimum: 0, maximum: 2147483647 }),
		),
	}),
	Schema.Struct({ ...target, kind: Schema.Literal("reset") }),
]);
export type RecipeChange = typeof changeSchema.Type;
const decode = Schema.decodeUnknownResult(changeSchema, {
	onExcessProperty: "error",
});
// The codec supplies text keys and integer counters for all recipe dictionaries.
// Only a failed lookup can omit an entry; output semantics are checked below.
type RecipeEntry = NonNullable<Farmer["cookingRecipes"]>[number];
const keyOf = (entry: RecipeEntry | undefined) => entry?.key;
const savedCount = (entry: RecipeEntry | undefined) => entry?.value;
// An absent dictionary remains unsupported; decoding has already checked its entries.
function dictionary(raw: RecipeEntry[] | undefined) {
	return {
		supported: raw !== undefined,
		raw,
		entries: raw ?? [],
	};
}
type Dictionary = ReturnType<typeof dictionary>;
function replaceEntries(
	owner: Farmer,
	property: "cookingRecipes" | "craftingRecipes" | "recipesCooked",
	_data: Dictionary,
	entries: RecipeEntry[],
) {
	owner[property] = entries;
}
// Optional presentation members may be omitted or explicitly unavailable.
// These transient projections do not encode presence of serialized save fields.
export interface RecipeRow {
	name: string;
	known: boolean;
	supported: boolean;
	reason?: string | undefined;
	count?: number | undefined;
	hasCookedEntry: boolean;
	countSupported: boolean;
	countReason?: string | undefined;
	qualifiedOutputId?: string | undefined;
	outputId?: string | undefined;
}
export interface RecipeFarmerView {
	farmerId: string;
	name: string;
	supported: boolean;
	reason?: string | undefined;
	cooking: RecipeRow[];
	crafting: RecipeRow[];
}
const propertyFor = (kind: RecipeKind) =>
	kind === "cooking" ? "cookingRecipes" : "craftingRecipes";
function rows(owner: Farmer, kind: RecipeKind, unique: boolean): RecipeRow[] {
	const knowledge = dictionary(owner[propertyFor(kind)]);
	const counts =
		kind === "cooking" ? dictionary(owner.recipesCooked) : knowledge;
	const definitions = recipeDefinitions(kind);
	const names = [
		...definitions.map((row) => row.name),
		...knowledge.entries.flatMap((entry) => {
			const name = keyOf(entry);
			return name != null &&
				name !== "" &&
				!definitions.some((row) => row.name === name)
				? [name]
				: [];
		}),
	];
	return [...new Set(names)].map((name) => {
		const definition = definitions.find((row) => row.name === name);
		const matches = knowledge.entries.filter((entry) => keyOf(entry) === name);
		const known = matches.length > 0;
		const supported =
			unique &&
			knowledge.supported &&
			matches.length <= 1 &&
			(!known || savedCount(matches[0]) !== undefined);
		const outputId = definition?.outputId;
		// Cooking knowledge values are not production counters. The game reads
		// recipesCooked by output item ID, while crafting stores counts in knowledge.
		const counted =
			kind === "crafting"
				? matches
				: outputId === undefined
					? []
					: counts.entries.filter((entry) => keyOf(entry) === outputId);
		const countSupported =
			unique &&
			counts.supported &&
			(kind === "crafting" ? supported && known : outputId !== undefined) &&
			counted.length <= 1 &&
			(counted.length === 0 || savedCount(counted[0]) !== undefined);
		return {
			name,
			known,
			supported,
			reason: supported
				? undefined
				: "This saved recipe knowledge is unsupported or ambiguous.",
			count: !counts.supported
				? undefined
				: counted.length === 0
					? 0
					: savedCount(counted[0]),
			hasCookedEntry: kind === "cooking" && counted.length > 0,
			countSupported,
			countReason: countSupported
				? undefined
				: kind === "crafting" && !known
					? "Learn this recipe before changing its crafted count."
					: !(outputId != null && outputId !== "") && kind === "cooking"
						? "The output of this imported recipe is unknown; its cooked count cannot be edited safely."
						: "This saved production counter is unsupported or ambiguous.",
			qualifiedOutputId: definition?.qualifiedOutputId,
			outputId,
		};
	});
}
/** Project supported vanilla and imported recipes without adding known recipes or counts. */
export function readRecipes(document: SaveDocument): RecipeFarmerView[] {
	const all = farmers(document);
	return all.map((owner) => {
		const farmerId = owner.UniqueMultiplayerID?.toString();
		const supported =
			farmerId !== undefined &&
			all.filter((other) => other.UniqueMultiplayerID?.toString() === farmerId)
				.length === 1;
		return {
			farmerId: farmerId ?? "",
			name: owner.name ?? "Unnamed farmer",
			supported,
			reason: supported
				? undefined
				: "Choose a farmer with an unambiguous saved identifier.",
			cooking: rows(owner, "cooking", supported),
			crafting: rows(owner, "crafting", supported),
		};
	});
}
/** Revalidate the captured farmer/recipe against the queued document and publish atomically. */
export const setRecipe = Effect.fn("Recipes.set")(function* (
	input: RecipeChange,
) {
	const decoded = decode({ ...input });
	if (Result.isFailure(decoded))
		return yield* new RecipeInvalid({
			message: "Choose a valid recipe change.",
		});
	const request = decoded.success;
	const transaction = yield* TransactionDraft;
	const snapshot = yield* transaction.read;
	const matches = farmers(snapshot.state.document).filter(
		(owner) => owner.UniqueMultiplayerID?.toString() === request.farmerId,
	);
	const owner = matches[0];
	if (matches.length !== 1 || !owner)
		return yield* new RecipeInvalid({
			message: "Choose a farmer with an unambiguous saved identifier.",
		});
	const row = rows(owner, request.recipeKind, true).find(
		(candidateRow) => candidateRow.name === request.name,
	);
	if (!row)
		return yield* new RecipeInvalid({
			message: "This recipe is not available.",
		});
	const property = propertyFor(request.recipeKind);
	const data = dictionary(owner[property]);
	let label: string;
	if (request.kind === "known") {
		if (!row.supported)
			return yield* new RecipeInvalid({
				message: row.reason ?? "This recipe cannot be edited.",
			});
		if (row.known === request.value) return;
		if (request.value) {
			if (
				!recipeDefinitions(request.recipeKind).some(
					(def) => def.name === request.name,
				)
			)
				return yield* new RecipeInvalid({
					message: "Unknown recipes cannot be created.",
				});
			// An imported blueprint can still be pending. Farmer.knowsRecipe
			// checks the item's internal name, including alternate IDs for the
			// same item. Fetch metadata only when a pending blueprint needs it.
			const pending = readCommunity(snapshot.state.document).bundles.filter(
				(bundle) => bundle.rewardAvailable && isBlueprint(bundle.reward),
			);
			if (pending.length > 0) {
				const catalog = yield* itemMetadataResource.load.pipe(
					Effect.mapError(
						() =>
							new RecipeInvalid({
								message:
									"Could not check pending recipe rewards. Retry loading item data.",
							}),
					),
				);
				for (const { reward } of pending) {
					if (!reward) continue;
					const items =
						reward.type === "BBL" ? catalog.bigCraftables : catalog.objects;
					const item = items.get(reward.itemId);
					// Unknown mod items have no reliable name until the game loads.
					if (!item || item.name.replaceAll(" Recipe", "") === request.name)
						return yield* new RecipeInvalid({
							message:
								"Mark the pending Community Center recipe reward collected before learning this recipe.",
						});
				}
			}
			replaceEntries(owner, property, data, [
				...data.entries,
				{ key: request.name, value: 0 },
			]);
		} else
			replaceEntries(
				owner,
				property,
				data,
				data.entries.filter((entry) => keyOf(entry) !== request.name),
			);
		// Forgetting cooking knowledge intentionally retains historical recipesCooked.
		// Crafting has one dictionary, so forgetting removes its counter as in the game.
		label = `${request.value ? "Learn" : "Forget"} ${request.name}`;
	} else {
		if (!row.countSupported)
			return yield* new RecipeInvalid({
				message: row.countReason ?? "This production counter cannot be edited.",
			});
		const value = request.kind === "reset" ? 0 : request.value;
		// The cooking achievement check counts existing keys even at zero. A reset
		// deliberately removes that record; ordinary numeric zero retains its shape.
		if (
			row.count === value &&
			!(
				request.kind === "reset" &&
				request.recipeKind === "cooking" &&
				row.hasCookedEntry
			)
		)
			return;
		const countProperty =
			request.recipeKind === "cooking" ? "recipesCooked" : property;
		const counts = dictionary(owner[countProperty]);
		const counterKey =
			request.recipeKind === "cooking" ? row.outputId : request.name;
		if (counterKey === undefined)
			return yield* new RecipeInvalid({
				message: "This recipe's output is unknown.",
			});
		const found = counts.entries.find((entry) => keyOf(entry) === counterKey);
		// Update only the integer member of an existing entry, retaining original key
		// spelling and opaque dictionary/entry/value members without rebuilding them.
		if (request.kind === "reset" && request.recipeKind === "cooking")
			replaceEntries(
				owner,
				countProperty,
				counts,
				counts.entries.filter((entry) => keyOf(entry) !== counterKey),
			);
		else if (found !== undefined) found.value = value;
		else
			replaceEntries(owner, countProperty, counts, [
				...counts.entries,
				{ key: counterKey, value },
			]);
		label = `${request.kind === "reset" ? "Reset" : "Update"} ${request.name} ${request.recipeKind === "cooking" ? "cooked" : "crafted"} count`;
	}
	yield* recordAnnotatedOperation(transaction.replace(snapshot)).pipe(
		withReviewMetadata({
			label,
			emphasis: "standalone",
			tags: [
				"recipes",
				`recipes:${request.recipeKind}`,
				`farmer:${request.farmerId}`,
			],
		}),
	);
});
