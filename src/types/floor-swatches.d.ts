// The extractor and the synthetic test fixture share the crop origin contract.
declare module "$resources/floor-swatches" {
	const swatches: Readonly<
		Record<string, { readonly x: number; readonly y: number }>
	>;
	export default swatches;
}
