import type { SaveDocument } from "../../src/lib/editor/session/domain.ts";
import { openEditor as openApplicationEditor } from "../../src/lib/editor/session/editor-model.ts";
import type { HistoryLimits } from "../../src/lib/editor/session/history.ts";
import { openTestDocument } from "../helpers/open-editor.ts";
import { SaveProcessingNode } from "../helpers/save-processing-node.ts";

// Compatibility import for the original experiment; the application owns this implementation.
export * from "../../src/lib/editor/session/editor-model.ts";

// Contract tests enable comparison-only inventory/bundle commands explicitly.
export const openEditor = (bytes: Uint8Array, limits: HistoryLimits = {}) =>
	openApplicationEditor(SaveProcessingNode, bytes, limits, {
		includeProofs: true,
		validateExport: false,
	});

// Domain rejection tests may deliberately supply values the XML codec rejects.
// Construct the same application model directly for those in-memory scenarios.
export const openDocument = (
	document: SaveDocument,
	limits: HistoryLimits = {},
) =>
	openTestDocument(document, limits, {
		includeProofs: true,
		validateExport: false,
	});
