// Exported masks use inclusive pairs of flattened map tile indexes.
declare module "$resources/farm-map-rules" {
	interface RuleSource {
		readonly width: number;
		readonly height: number;
		/** Tiles cleared by the base map. Saved records are checked separately. */
		readonly placement: readonly number[];
		readonly buildable: readonly number[];
		/** Passable Back-layer tiles marked Diggable and clear of static scenery. */
		readonly diggable: readonly number[];
		readonly water: readonly number[];
		/** Buildings-layer Passable tiles prevent crab-pot placement on water. */
		readonly noCrabPots: readonly number[];
		/** Back-layer NoSpawn restrictions for wild vegetation. */
		readonly noTrees: readonly number[];
		readonly noGrass: readonly number[];
		readonly noSprinklers: readonly number[];
	}
	const rules: Readonly<Record<string, RuleSource>>;
	export default rules;
}
