// The keys are game identifiers, independent of the localized display text.
declare module "$resources/building-text-fr" {
	interface BuildingText {
		readonly buildings: Readonly<Record<string, string>>;
		readonly descriptions: Readonly<Record<string, string>>;
		readonly animals: Readonly<Record<string, string>>;
	}
	const text: BuildingText;
	export default text;
}
