// Opt into the public-save baseline only from full-save consumers.
import type { SaveDocument } from "../../../src/lib/editor/session/domain.ts";
import { parser } from "./codec.ts";
import { fullSaveXml } from "./full-save-xml.ts";
import { restoreFullSaveBaseline } from "./restore-baseline.ts";

export { fullSaveXml };

await restoreFullSaveBaseline();

// Return an independent document from the baseline associated with this XML.
export function loadFullSaveFixture(): Promise<SaveDocument> {
	return Promise.resolve(parser.parse(fullSaveXml));
}
