import { redirect } from "@sveltejs/kit";

import { resolve } from "$app/paths";
import type { RouteId } from "$app/types";

type EditorPanel = Extract<RouteId, `/editor/${string}`>;

// A static route for each former public URL lets Kit prerender old bookmarks
// even when no page links to them. Resolve inside load to apply the host base.
export function forwardBookmark(panel: EditorPanel, fragment = "") {
	return () => redirect(307, resolve(panel) + fragment);
}
