import { Schema } from "effect";

import type { AnimalView, BuildingView } from "./building-data.ts";

// The command and history share the decoded animal edit. Keep the original
// name alongside it so subsequent renames cannot rewrite earlier actions.
const bounded = (max: number) =>
	Schema.Number.check(
		Schema.isInt(),
		Schema.isBetween({ minimum: 0, maximum: max }),
	);
const handles = { animalId: Schema.String };
export const animalSchema = Schema.Union([
	Schema.Struct({
		...handles,
		kind: Schema.Literal("name"),
		value: Schema.String,
	}),
	Schema.Struct({
		...handles,
		kind: Schema.Literal("daysOwned"),
		value: bounded(2147483647),
	}),
	Schema.Struct({
		...handles,
		kind: Schema.Literal("friendship"),
		value: bounded(1000),
	}),
	Schema.Struct({
		...handles,
		kind: Schema.Literals(["happiness", "fullness"]),
		value: bounded(255),
	}),
	Schema.Struct({
		...handles,
		kind: Schema.Literal("gender"),
		value: Schema.String.check(Schema.isPattern(/^(Male|Female|Undefined)$/)),
	}),
	Schema.Struct({
		...handles,
		kind: Schema.Literals(["reproduction", "cracker"]),
		value: Schema.Boolean,
	}),
]);

export const buildingReviewSchema = Schema.Struct({
	kind: Schema.Literal("building-edit"),
	edit: Schema.Union([
		Schema.Struct({
			kind: Schema.Literal("animal"),
			name: Schema.NullOr(Schema.String),
			change: animalSchema,
		}),
		Schema.Struct({ kind: Schema.Literal("upgrade"), target: Schema.String }),
		Schema.Struct({
			kind: Schema.Literal("adopt"),
			name: Schema.String,
			type: Schema.String,
		}),
		Schema.Struct({
			kind: Schema.Literal("greenhouse"),
			value: Schema.Boolean,
		}),
	]),
});
export type BuildingReview = typeof buildingReviewSchema.Type;

// Net changes describe the compared saves, independently of retained history.
export type BuildingComparison =
	| (Pick<
			AnimalView,
			"name" | "nameFallback" | "type" | "typeMissing" | "location"
	  > & { kind: "animal"; field?: (typeof animalSchema.Type)["kind"] | "type" })
	| (Pick<BuildingView, "name" | "nameMissing" | "location"> & {
			kind: "building";
			field?: "name" | "capacity" | "repaired";
	  });
