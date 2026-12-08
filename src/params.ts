import { defineParams } from "@sveltejs/kit/params";

import { isLegacyBookmark } from "./lib/legacy-bookmarks.ts";

// Kit also loads matchers directly at build time, so use a relative import.
export const params = defineParams({
	legacyBookmark: (value) => (isLegacyBookmark(value) ? value : undefined),
});
