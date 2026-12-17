import { SaveProcessingSync } from "../../../src/lib/editor/files/save-processing.ts";
import {
	openEditor as openApplicationEditor,
	type OpenEditorOptions,
} from "../../../src/lib/editor/session/editor-model.ts";
import type { HistoryLimits } from "../../../src/lib/editor/session/history.ts";
import { openTestEditor } from "../../helpers/open-editor.ts";
import { parser } from "./codec.ts";

/** Reuse only fixture parsing; the actual export service stays connected. */
export const openTestEditorFromBytes = (
	bytes: Uint8Array,
	limits: HistoryLimits = {},
	options: Pick<OpenEditorOptions, "includeProofs" | "validateExport"> = {},
) =>
	openTestEditor(
		parser.parse(new TextDecoder().decode(bytes)),
		limits,
		options,
	);

/** Import-boundary tests choose synchronous processing explicitly; UI fixtures
 * can continue opening an already decoded document through openTestEditor. */
export const importTestSave = (
	bytes: Uint8Array,
	limits: HistoryLimits = {},
	options: OpenEditorOptions = {},
) => openApplicationEditor(SaveProcessingSync, bytes, limits, options);
