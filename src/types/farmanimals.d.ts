// The animal export pairs saved type and housing IDs with purchase and edit rules.
declare module "$resources/farmanimals" {
	const animals: readonly {
		readonly name: string;
		readonly displayName: string;
		readonly requiredBuilding?: string | null | undefined;
		readonly house: string;
		readonly canReproduce: boolean;
		readonly canEatGoldenCrackers: boolean;
	}[];
	export default animals;
}
