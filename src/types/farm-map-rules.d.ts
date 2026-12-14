// Exported masks use inclusive pairs of flattened map tile indexes.
declare module "$resources/farm-map-rules" {
	interface RuleSource {
		readonly width: number;
		readonly height: number;
		readonly placement: readonly number[];
		readonly buildable: readonly number[];
		readonly diggable: readonly number[];
		readonly water: readonly number[];
		readonly noCrabPots: readonly number[];
		readonly noTrees: readonly number[];
		readonly noGrass: readonly number[];
		readonly noSprinklers: readonly number[];
	}
	const rules: Readonly<Record<string, RuleSource>>;
	export default rules;
}
