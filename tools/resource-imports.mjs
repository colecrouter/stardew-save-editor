// Keep the restriction at module boundaries, including re-exports and literal
// dynamic imports. Oxlint's native restricted-import rule skips template literals.

import { localizedInputs, resourceInputs } from "./resource-inputs.mts";

/**
 * Oxlint passes import and export nodes through the ESLint-compatible plugin API.
 * Describe the fields this rule uses so it can run without an ESLint dependency.
 * @type {{
 *   create(context: {
 *     filename: string,
 *     report(diagnostic: { node: import("estree").Node, message: string }): void
 *   }): Record<string, (node: { source?: import("estree").Node | null, arguments?: import("estree").Node[] }) => void>
 * }}
 */
const generatedInputs = {
	create(context) {
		const filename = context.filename.replaceAll("\\", "/");

		/** @param {import("estree").Node | null | undefined} source */
		function check(source) {
			// Treat the dynamic language segment as a wildcard so each catalog
			// family stays restricted to its owner, including template imports.
			const specifier =
				source?.type === "Literal" && typeof source.value === "string"
					? source.value
					: source?.type === "TemplateLiteral"
						? source.quasis.map((part) => part.value.cooked).join("*")
						: undefined;
			const path = specifier?.split(/[?#]/, 1)[0];
			if (path === undefined || !source) return;

			const backingFile =
				/(?:^|\/)(?:\$generated|generated|fixtures)\/([^/]+?)(?:\.json)?$/.exec(
					path,
				)?.[1];
			const resource = /^\$resources\/([^/]+)$/.exec(path)?.[1];
			// A localized owner may glob its own family only. Broader globs
			// would pull unrelated catalogs into its dependency graph.
			const family = /^\$catalogs\/([^/]+)-\*\.json$/.exec(path)?.[1];
			const owner =
				family !== undefined
					? localizedInputs.get(family)?.owner
					: resource === undefined
						? undefined
						: resourceInputs.get(resource)?.owner;
			const localizedFile = backingFile?.replace(/-[a-z]+$/, "");
			// CLI linting and editor integrations can report absolute paths or
			// paths relative to the workspace. Both identify the same owner.
			if (
				(path.startsWith("$catalogs/") && owner === undefined) ||
				(backingFile !== undefined &&
					(resourceInputs.has(backingFile) ||
						localizedInputs.has(backingFile) ||
						(localizedFile !== undefined &&
							localizedInputs.has(localizedFile))))
			) {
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
			'CallExpression[callee.object.type="MetaProperty"][callee.property.name="glob"]':
				(node) => check(node.arguments?.[0]),
		};
	},
};

export default {
	meta: { name: "resource-imports" },
	rules: { "generated-inputs": generatedInputs },
};
