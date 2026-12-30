import { ResourceRequest } from "$lib/shared/resource-request.ts";

import { type EditorLocale, languages } from "./languages.ts";

// Cache imports by language. The layout selects the active request and
// Svelte tracks its lifetime, including switches while an import is pending.
export function localizedTable<T>(
	sources: Partial<
		Record<EditorLocale, ResourceRequest<T> | (() => Promise<T>)>
	>,
	fallback: NoInfer<T>,
) {
	// Wrapping a loader is lazy. An existing request can also supply a table
	// when another owner needs the same underlying data.
	const requests: Partial<Record<EditorLocale, ResourceRequest<T>>> = {};
	for (const code of languages) {
		const source = sources[code];
		if (source)
			requests[code] =
				typeof source === "function" ? new ResourceRequest(source) : source;
	}
	function forLanguage(language: EditorLocale) {
		const request = requests[language];
		return request
			? request.promise.catch(() => fallback)
			: Promise.resolve(fallback);
	}

	return { forLanguage };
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
