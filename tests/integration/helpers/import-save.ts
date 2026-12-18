import { SaveProcessingSync } from "../../../src/lib/editor/files/save-processing.ts";
import {
	openEditor as openApplicationEditor,
	type OpenEditorOptions,
} from "../../../src/lib/editor/session/editor-model.ts";
import type { HistoryLimits } from "../../../src/lib/editor/session/history.ts";

/** Import-boundary tests choose synchronous processing explicitly; UI fixtures
 * can continue opening an already decoded document through openTestEditor. */
export const importTestSave = (
	bytes: Uint8Array,
	limits: HistoryLimits = {},
	options: OpenEditorOptions = {},
) => openApplicationEditor(SaveProcessingSync, bytes, limits, options);
