import type { SaveReadError } from "../save-service.ts";

// Import errors describe the recovery action without printing parser internals or
// uploaded data. Unsupported inputs remain retryable in the same file picker.
const messages = $derived({
	worker: "The save could not be processed. Please try opening it again.",
	version: "This editor supports Stardew Valley 1.6 saves.",
	shape:
		"Choose the main farm save file, not SaveGameInfo. This file is missing required save data.",
	xml: "This file could not be read as a Stardew Valley save. Choose another file.",
	decompress:
		"This file is incomplete or could not be decompressed. Choose another copy of your save.",
} satisfies Record<SaveReadError["stage"], string>);

export function describeImportError(error: SaveReadError) {
	return messages[error.stage];
}
