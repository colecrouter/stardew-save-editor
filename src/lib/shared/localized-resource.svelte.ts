import type { EditorLocale } from "$lib/i18n/languages.ts";

// Track explicit retries with a Svelte rune so plain .ts resources can
// notify reactive views without pulling in Svelte 4 stores.
export class RetrySignal {
	#version = $state(0);

	get version() {
		return this.#version;
	}

	retry() {
		this.#version += 1;
	}
}

// Reevaluate the import when the active language changes or the user retries.
// Module loading and reuse belong to the runtime.
export class LocalizedResource<T> {
	readonly #attempt = new RetrySignal();

	constructor(
		private readonly language: { readonly current: EditorLocale },
		private readonly load: (locale: EditorLocale) => Promise<T>,
	) {}

	readonly promise = $derived.by(() => {
		// Track explicit retry even though the attempt number is not a load input.
		// oxlint-disable-next-line typescript/no-meaningless-void-operator -- Reading the signal registers the dependency.
		void this.#attempt.version;
		return this.load(this.language.current);
	});

	retry() {
		this.#attempt.retry();
	}
}
