import { createContext } from "svelte";
import { derived, fromStore, type Readable } from "svelte/store";

import { ResourceRequest } from "$lib/shared/resource-request.ts";

import { activeLanguage } from "./active-language.ts";
import type { EditorLocale } from "./languages.ts";

type Language = Readable<EditorLocale>;
const [resources, setResources, hasResources] = createContext<Language>();

export function provideResources(language: Language) {
	return setResources(language);
}

// Standalone panels can also mount outside the Kit layout.
function resourceLanguage() {
	return hasResources() ? resources() : activeLanguage;
}

// Capture context during initialization. The derived request stays lazy until
// a view needs the data, and only its owner has to interpret the locale.
export function localizedResource<T>(
	select: (language: EditorLocale) => Promise<T>,
) {
	return function useResource() {
		const locale = fromStore(resourceLanguage());
		const request = $derived(select(locale.current));
		return {
			get promise() {
				return request;
			},
		};
	};
}

// Optional text can also be read by synchronous History, Review and field
// formatters outside component initialization. Give them a readable view of
// the same requests, with the original save labels while a table is pending.
export function localizedTable<T>(
	requests: Partial<Record<EditorLocale, ResourceRequest<T>>>,
	fallback: T,
) {
	function forLanguage(language: EditorLocale) {
		const request = requests[language];
		return request
			? request.promise.catch(() => fallback)
			: Promise.resolve(fallback);
	}

	// All views in the same context share one subscription and decoded table.
	const views = new WeakMap<Language, Readable<T>>();
	function view(languageStore: Language) {
		const existing = views.get(languageStore);
		if (existing) return existing;
		const store = derived<Language, T>(
			languageStore,
			(language, publish) => {
				const request = requests[language];
				publish(request?.ready ?? fallback);
				if (!request || request.ready !== undefined) return;

				// A detached formatter or a newer language must never receive stale text.
				let current = true;
				void forLanguage(language).then((value) => {
					if (current) publish(value);
				});
				return () => {
					current = false;
				};
			},
			fallback,
		);

		views.set(languageStore, store);
		return store;
	}
	// Components capture their own context. Standalone formatters follow the
	// app selection but share the same subscription when used in the editor.
	return {
		use: () => view(resourceLanguage()),
		useRequest: localizedResource(forLanguage),
		app: view(activeLanguage),
		forLanguage,
	};
}

// Most extracted tables only override vanilla copy. An absent translation
// leaves the saved or source text in charge, including on older game exports.
export function frenchTable<T>(load: () => Promise<T>, fallback: NoInfer<T>) {
	return localizedTable({ fr: new ResourceRequest(load) }, fallback);
}

// Names can also have a separate English catalog. Keep that source available
// for missing keys and for deciding whether a saved label was customized.
type Names = Readonly<Record<string, string>>;
export function localizedNames(
	english: ResourceRequest<Names>,
	french: ResourceRequest<Names>,
) {
	const translated: ResourceRequest<Names> = new ResourceRequest<Names>(
		async () => {
			const [base, overrides] = await Promise.allSettled([
				english.promise,
				french.promise,
			]);
			// Serve a partial lookup to current readers without caching a transient
			// failure as a complete translation for the rest of this session.
			if (base.status === "rejected" || overrides.status === "rejected")
				translated.reset();
			return {
				...(base.status === "fulfilled" ? base.value : {}),
				...(overrides.status === "fulfilled" ? overrides.value : {}),
			};
		},
	);
	return localizedTable({ en: english, fr: translated }, {});
}
