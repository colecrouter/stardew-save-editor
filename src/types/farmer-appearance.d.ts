// Palette rows and atlas frames emitted by the appearance exporter.
declare module "$resources/farmer-appearance" {
	interface HairFrame {
		readonly sheet: string;
		readonly x: number;
		readonly y: number;
	}

	const appearance: {
		readonly accessories: readonly {
			readonly x: number;
			readonly y: number;
			readonly selectable: boolean;
			readonly hairTint: boolean;
			readonly underHair: boolean;
		}[];
		readonly hairIds: readonly number[];
		readonly hairFrames: Readonly<Record<string, HairFrame>>;
		readonly coveredHair: readonly number[];
		readonly hatOffsets: readonly number[];
		readonly underwear: {
			readonly pants: number;
			readonly maleShirt: number;
			readonly femaleShirt: number;
		};
		readonly skinColors: readonly (readonly (readonly number[])[])[];
		readonly shoeColors: readonly (readonly (readonly number[])[])[];
	};
	export default appearance;
}
