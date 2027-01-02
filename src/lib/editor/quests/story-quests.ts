import { Data } from "effect";

import { CommandResource } from "$lib/shared/command-resource.ts";
import type questList from "$resources/quests";

export type QuestDefinition = (typeof questList)[number];
export type QuestDefinitions = ReadonlyMap<string, QuestDefinition>;

class StoryQuestsLoadError extends Data.TaggedError("StoryQuestsLoadError")<{
	cause: unknown;
}> {}

// Read the export only when a card or a completion needs to resolve saved
// follow-up IDs. Both paths share the same request and indexed definitions.
export const storyQuestsResource = new CommandResource<
	QuestDefinitions,
	StoryQuestsLoadError
>(
	() =>
		import("$resources/quests").then(
			({ default: quests }) =>
				new Map(quests.map((quest) => [quest.id, quest])),
		),
	(cause) => new StoryQuestsLoadError({ cause }),
);
