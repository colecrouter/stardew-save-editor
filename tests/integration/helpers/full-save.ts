import type { SaveDocument } from "../../../src/lib/editor/session/domain.ts";
import { parser } from "./codec.ts";
import { fullSaveXml } from "./full-save-xml.ts";

export { fullSaveXml };

// Decode lazily once per isolated consumer. Each test can mutate its own
// document without affecting subsequent tests or the original fixture.
let baseline: SaveDocument | undefined;

export function fullSaveFixture(): SaveDocument {
	baseline ??= parser.parse(fullSaveXml);
	return structuredClone(baseline);
}

export function loadFullSaveFixture(): Promise<SaveDocument> {
	return Promise.resolve(fullSaveFixture());
}
