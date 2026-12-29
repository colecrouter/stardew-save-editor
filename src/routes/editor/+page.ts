import { redirect } from "@sveltejs/kit";

import { resolve } from "$app/paths";
import { withEditorLocale } from "$lib/i18n/locale.ts";

import type { PageLoad } from "./$types";

// With SSR disabled this runs in the browser, where the incoming query is
// available even when GitHub Pages serves a prerendered entry document.
export const load: PageLoad = ({ url }) => {
	redirect(307, withEditorLocale(resolve("/editor/calendar"), url));
};
