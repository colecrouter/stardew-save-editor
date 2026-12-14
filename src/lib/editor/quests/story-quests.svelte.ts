import { Data, Effect } from "effect";

import type questList from "$resources/quests";

export type QuestDefinition = (typeof questList)[number];
export type QuestDefinitions = ReadonlyMap<string, QuestDefinition>;

class StoryQuestsLoadError extends Data.TaggedError("StoryQuestsLoadError")<{
	cause: unknown;
}> {}

class StoryQuestsResource {
	// Read the export only when a card or a completion needs to resolve saved
	// follow-up IDs. Both paths share the same request and indexed definitions.
	#request: Promise<QuestDefinitions> | undefined;
	#promise = $derived.by(
		() =>
			(this.#request ??= import("$resources/quests").then(
				({ default: quests }) =>
					new Map(quests.map((quest) => [quest.id, quest])),
			)),
	);

	get promise() {
		return this.#promise;
	}

	readonly load = Effect.tryPromise({
		try: () => this.promise,
		catch: (cause) => new StoryQuestsLoadError({ cause }),
	});
}

export const storyQuestsResource = new StoryQuestsResource();
