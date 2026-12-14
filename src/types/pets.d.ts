// The exporter supplies saved type/breed IDs and the matching cursor crop.
declare module "$resources/pets" {
	const pets: readonly {
		readonly petType: string;
		readonly breedId: string;
		readonly icon: {
			readonly sheet: "/assets/Cursors.png" | "/assets/Cursors_1_6.png";
			readonly x: number;
			readonly y: number;
		};
	}[];

	export default pets;
}
