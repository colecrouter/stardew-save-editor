// Only fields read by the new-item factory cross this build resource boundary.
declare module "$resources/item-construction" {
	import type { Size } from "$types/items";

	interface ConstructionDefaults {
		readonly price?: number;
		readonly edibility?: number;
		readonly attachmentSlots?: number;
		readonly minDamage?: number;
		readonly maxDamage?: number;
		readonly speed?: number;
		readonly precision?: number;
		readonly defense?: number;
		readonly immunity?: number;
		readonly areaOfEffect?: number;
		readonly knockback?: number;
		readonly critChance?: number;
		readonly critMultiplier?: number;
		readonly boundingBoxSize?: Size;
		readonly rotations?: number;
	}

	const defaults: Readonly<Record<string, ConstructionDefaults>>;
	export default defaults;
}
