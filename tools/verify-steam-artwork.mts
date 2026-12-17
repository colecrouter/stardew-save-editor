import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import sources from "../static/assets/achievements/sources.json" with { type: "json" };

const artwork = new URL("../static/assets/achievements/", import.meta.url);
for (const { locked, unlocked } of Object.values(sources.achievements)) {
	for (const image of [locked, unlocked]) {
		// Release output must preserve the downloaded bytes for both states.
		const bytes = readFileSync(new URL(image.file, artwork));
		const checksum = createHash("sha256").update(bytes).digest("hex");
		if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || checksum !== image.sha256) {
			throw new Error(
				`Steam artwork does not match sources.json: ${image.file}`,
			);
		}
	}
}
