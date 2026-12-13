// Keep the restriction at module boundaries, including re-exports and literal
// dynamic imports. Oxlint's native restricted-import rule skips template literals.

/** @type {import("eslint").Rule.RuleModule} */
const itemDescriptionImports = {
	create(context) {
		const filename = context.filename.replaceAll("\\", "/");
		const inInventory = (/** @type {string} */ leaf) =>
			filename.endsWith(`/src/lib/editor/inventory/${leaf}`);

		/** @param {import("estree").Node | null | undefined} source */
		function check(source) {
			// Computed specifiers cannot be resolved here. Literal templates have
			// the same meaning as quoted paths and must follow the same policy.
			const specifier =
				source?.type === "Literal" && typeof source.value === "string"
					? source.value
					: source?.type === "TemplateLiteral" &&
						  source.expressions.length === 0
						? source.quasis[0]?.value.cooked
						: undefined;
			const path = specifier?.split(/[?#]/, 1)[0];
			if (path === undefined || !source) return;

			if (
				/(?:^|\/)(?:\$generated|generated|fixtures)\/item-descriptions(?:\.json)?$/.test(
					path,
				)
			) {
				context.report({
					node: source,
					message:
						"Read item descriptions through the shared resource instead of importing its files.",
				});
			} else if (
				path === "$resources/item-descriptions" &&
				!inInventory("item-descriptions.svelte.ts")
			) {
				context.report({
					node: source,
					message:
						"Use itemDescriptionsResource rather than importing its build resource directly.",
				});
			}
		}

		return {
			ImportDeclaration: (node) => check(node.source),
			ExportNamedDeclaration: (node) => check(node.source),
			ExportAllDeclaration: (node) => check(node.source),
			ImportExpression: (node) => check(node.source),
		};
	},
};

export default {
	meta: { name: "resource-imports" },
	rules: { "item-descriptions": itemDescriptionImports },
};
