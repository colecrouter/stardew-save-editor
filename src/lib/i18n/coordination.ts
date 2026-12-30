import { activeLanguage } from "./active-language.ts";
import { prepareLanguage } from "./catalogs/prepare.ts";
import type { EditorLocale } from "./languages.ts";
import { editorLocale } from "./locale.ts";

const preferenceKey = "stardew-editor.language";

export async function initializeLanguage() {
	let preference = null;
	try {
		preference = localStorage.getItem(preferenceKey);
	} catch {
		// Storage can be disabled even when the browser exposes the API.
	}
	const language = editorLocale(preference, navigator.languages);
	try {
		await prepareLanguage(language);
	} catch (error) {
		// Keep startup usable after a failed translation download. Preserve the
		// saved choice so a transient outage doesn't change the next visit.
		if (language === "en") throw error;
		await prepareLanguage("en");
		activeLanguage.set("en");
		return;
	}
	activeLanguage.set(language);
}

export async function chooseLanguage(language: EditorLocale) {
	// Leave the current editor intact until every feature can switch together.
	await prepareLanguage(language);
	activeLanguage.set(language);
	try {
		localStorage.setItem(preferenceKey, language);
	} catch {
		// The selection still applies for this session.
	}
}
