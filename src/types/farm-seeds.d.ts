// Seed art, season eligibility and saved crop construction inputs.
declare module "$resources/farm-seeds" {
	interface FarmSeed {
		readonly id: string;
		readonly name: string;
		readonly sprite: number;
		readonly sheet: "objects" | "objects2";
		readonly seasons: readonly string[];
		readonly harvest: string;
		readonly row: number;
		readonly phases: readonly number[];
		readonly raised: boolean;
		readonly paddy: boolean;
		readonly tints: readonly string[];
	}

	const seeds: readonly FarmSeed[];
	export default seeds;
}
