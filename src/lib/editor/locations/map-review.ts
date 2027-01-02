import { Schema } from "effect";

// Capture the accepted selection size. A later move or removal can change
// what occupies those coordinates before the player opens Edit history.
const counted = Schema.Struct({
	action: Schema.Literals([
		"remove-mixed",
		"move",
		"copy",
		"flooring",
		"replace",
		"fences",
		"objects",
		"remove-objects",
		"remove-flooring",
		"remove-obstacles",
		"place-clump",
		"till",
		"plant",
		"water",
		"remove-crops",
		"untill",
		"plant-grass",
		"plant-tree-seed",
		"place-tree",
		"plant-fruit-sapling",
		"place-fruit-tree",
	]),
	count: Schema.Int.check(Schema.isGreaterThan(0)),
});
export const mapReviewSchema = Schema.Struct({
	kind: Schema.Literal("map-edit"),
	edit: Schema.Union([
		counted,
		// Buildings are keyed by name. Furniture also needs its game ID to
		// disambiguate seats whose name is shared with another item.
		Schema.Struct({ action: Schema.Literal("building"), name: Schema.String }),
		Schema.Struct({
			action: Schema.Literal("furniture"),
			id: Schema.String,
			name: Schema.String,
		}),
	]),
});
export type MapReview = typeof mapReviewSchema.Type;
export function mapEdit(
	action: typeof counted.Type.action,
	count: number,
): MapReview {
	return { kind: "map-edit", edit: { action, count } };
}
