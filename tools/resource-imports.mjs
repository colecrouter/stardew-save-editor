// Keep the restriction at module boundaries, including re-exports and literal
// dynamic imports. Oxlint's native restricted-import rule skips template literals.

import { resourceInputs } from "./resource-inputs.mts";

/**
 * Oxlint passes import and export nodes through the ESLint-compatible plugin API.
 * Describe the fields this rule uses so it can run without an ESLint dependency.
 * @type {{
 *   create(context: {
 *     filename: string,
 *     report(diagnostic: { node: import("estree").Node, message: string }): void
 *   }): Record<string, (node: { source?: import("estree").Node | null }) => void>
 * }}
 */
const generatedInputs = {
	create(context) {
		const filename = context.filename.replaceAll("\\", "/");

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
			const owner =
				resource === undefined
					? undefined
					: resourceInputs.get(resource)?.owner;
			// CLI linting and editor integrations can report absolute paths or
			// paths relative to the workspace. Both identify the same owner.
			if (backingFile !== undefined && resourceInputs.has(backingFile)) {
				context.report({
					node: source,
					message:
						"Use the owning resource instead of importing its backing file.",
				});
			} else if (
				owner !== undefined &&
				filename !== owner &&
				!filename.endsWith(`/${owner}`)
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
