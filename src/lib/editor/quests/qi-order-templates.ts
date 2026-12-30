import { Data } from "effect";

import { CommandResource } from "$lib/shared/command-resource.ts";
import type templates from "$resources/qiquests";

export type QiOrderTemplate = (typeof templates)[number];
export type QiOrderTemplates = ReadonlyMap<string, QiOrderTemplate>;

class QiOrderTemplatesLoadError extends Data.TaggedError(
	"QiOrderTemplatesLoadError",
)<{
	cause: unknown;
}> {}

// The board and its commands share one ordered index. The first consumer
// starts the request, independently of opening a save.
export const qiOrderTemplatesResource = new CommandResource<
	QiOrderTemplates,
	QiOrderTemplatesLoadError
>(
	() =>
		import("$resources/qiquests").then(
			({ default: entries }) =>
				new Map(entries.map((entry) => [entry.questKey, entry])),
		),
	(cause) => new QiOrderTemplatesLoadError({ cause }),
);
