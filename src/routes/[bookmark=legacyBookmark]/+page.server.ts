import { redirect } from "@sveltejs/kit";

import { resolve } from "$app/paths";
import {
	isLegacyBookmark,
	legacyBookmarks,
	originalBackupsAnchor,
} from "$lib/legacy-bookmarks.ts";

import type { EntryGenerator, PageServerLoad } from "./$types";

// Generate a redirect artifact for every bookmark on the static host,
// including old URLs that no longer have an incoming link in the app.
export const entries: EntryGenerator = () =>
	Object.keys(legacyBookmarks)
		.filter(isLegacyBookmark)
		.map((bookmark) => ({ bookmark }));

export const load: PageServerLoad = ({ params: { bookmark } }) => {
	// The old archive had its own URL. Open the archive on the new entry screen.
	const anchor = bookmark === "backups" ? originalBackupsAnchor : "";
	redirect(307, resolve(legacyBookmarks[bookmark]) + anchor);
};
