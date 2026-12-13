// Keep the restriction at module boundaries, including re-exports and literal
// dynamic imports. Oxlint's native restricted-import rule skips template literals.

/** @type {import("eslint").Rule.RuleModule} */
const generatedInputs = {
	create(context) {
		const filename = context.filename.replaceAll("\\", "/");
		// Each migrated build input has exactly one runtime owner. Keep the
		// list explicit while the remaining generated resources are migrated.
		const owners = new Map([
			["item-descriptions", "item-descriptions.svelte.ts"],
			["item-construction", "item-catalog.ts"],
		]);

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

			const backingFile =
				/(?:^|\/)(?:\$generated|generated|fixtures)\/([^/]+?)(?:\.json)?$/.exec(
					path,
				)?.[1];
			const resource = /^\$resources\/([^/]+)$/.exec(path)?.[1];
			const owner = resource === undefined ? undefined : owners.get(resource);
			if (backingFile !== undefined && owners.has(backingFile)) {
				context.report({
					node: source,
					message:
						"Use the owning resource instead of importing its backing file.",
				});
			} else if (
				owner !== undefined &&
				!filename.endsWith(`/src/lib/editor/inventory/${owner}`)
			) {
				context.report({
					node: source,
					message: `Only ${owner} may import this build resource.`,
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
	rules: { "generated-inputs": generatedInputs },
};
