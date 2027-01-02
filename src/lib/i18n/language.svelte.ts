import { commitLocale, loadLocale } from "wuchale/load-utils";

import type { EditorLocale } from "./languages.ts";
import { editorLocale } from "./locale.ts";

// Register every adapter before the first load, including unopened routes.
// Wuchale generates the loaders. Each catalog is a separate download, but
// choosing a language fetches every feature's catalog for it before the first
// render. Later navigation then never waits for, or shows, untranslated text.
import.meta.glob("./catalogs/*.loader.svelte.js", { eager: true });

const preferenceKey = "stardew-editor.language";

class Language {
	#current = $state<EditorLocale>("en");
	get current() {
		return this.#current;
	}

	// Wuchale stages one set of catalogs globally. Serialize loads so a late
	// response cannot overwrite another selection between load and commit.
	#pending = Promise.resolve();
	#revision = 0;
	activate(locale: EditorLocale, persist = false) {
		const revision = ++this.#revision;
		const request = this.#pending.then(async () => {
			if (revision !== this.#revision) return;
			await loadLocale(locale, false);
			if (revision !== this.#revision) return;
			// Publish UI copy and game-resource selection in the same Svelte update.
			commitLocale(locale);
			this.#current = locale;
			if (persist) {
				try {
					localStorage.setItem(preferenceKey, locale);
				} catch {
					// The selection still applies for this session.
				}
			}
		});
		// Propagate failures to this caller while allowing the next choice to retry.
		this.#pending = request.catch(() => {});
		return request;
	}

	async initialize() {
		let preference = null;
		try {
			preference = localStorage.getItem(preferenceKey);
		} catch {
			// Storage can be disabled even when the browser exposes the API.
		}
		const locale = editorLocale(preference, navigator.languages);
		try {
			await this.activate(locale);
		} catch (error) {
			// A transient failure should leave the saved preference intact.
			if (locale === "en") throw error;
			await this.activate("en");
		}
	}

	choose(locale: EditorLocale) {
		return this.activate(locale, true);
	}
}

// The client-only app and Wuchale's registry share a single selection.
export const activeLanguage = new Language();
