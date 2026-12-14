import { Data, Effect } from "effect";

import type templates from "$resources/qiquests";

export type QiOrderTemplate = (typeof templates)[number];
export type QiOrderTemplates = ReadonlyMap<string, QiOrderTemplate>;

class QiOrderTemplatesLoadError extends Data.TaggedError(
	"QiOrderTemplatesLoadError",
)<{ cause: unknown }> {}

class QiOrderTemplatesResource {
	// The board and its commands share one ordered index. The first consumer
	// starts the request, independently of opening a save.
	#request: Promise<QiOrderTemplates> | undefined;
	#promise = $derived.by(
		() =>
			(this.#request ??= import("$resources/qiquests").then(
				({ default: entries }) =>
					new Map(entries.map((entry) => [entry.questKey, entry])),
			)),
	);

	get promise() {
		return this.#promise;
	}

	readonly load = Effect.tryPromise({
		try: () => this.promise,
		catch: (cause) => new QiOrderTemplatesLoadError({ cause }),
	});
}

export const qiOrderTemplatesResource = new QiOrderTemplatesResource();
