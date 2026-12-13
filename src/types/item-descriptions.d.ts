// Check the resource contract even when the game extracted output is absent.
declare module "$resources/item-descriptions" {
	const descriptions: Readonly<Record<string, string>>;
	export default descriptions;
}
