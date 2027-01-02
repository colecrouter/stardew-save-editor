import {
	type T_StardewValley_Quests_CraftingQuest as CraftingQuest,
	type T_StardewValley_Quests_ItemHarvestQuest as HarvestQuest,
	type T_StardewValley_Quests_GoSomewhereQuest as LocationQuest,
	type T_StardewValley_Quests_Quest as Quest,
	TypeIds,
} from "../../../../generated/save-format/save.ts";
import type { KnownFields } from "../session/domain.ts";
import type { QuestDefinition, QuestDefinitions } from "./story-quests.ts";

// Retain the ID even when the definition is missing so notices can be
// translated after the triggering quest has disappeared from the journal.
export interface QuestReference {
	id: string;
	title: string | undefined;
}
export const questReference = (
	id: string,
	definitions?: QuestDefinitions,
): QuestReference => ({ id, title: definitions?.get(id)?.title });

/** Describe the same constructors the completion command can use for these IDs. */
export function previewQuestFollowUps(
	ids: readonly string[],
	definitions: QuestDefinitions,
	host: boolean,
) {
	const starts: QuestReference[] = [];
	const skipped: QuestReference[] = [];
	for (const id of ids) {
		const definition = definitions.get(id);
		if (definition && questFromData(definition, host))
			starts.push(questReference(id, definitions));
		else skipped.push(questReference(id, definitions));
	}
	return { starts, skipped };
}

const qualified = (id: string | undefined) =>
	id?.startsWith("(") === true || id?.startsWith("-") === true ? id : undefined;
/** Construct only the story subclasses whose saved fields are fully known.
 * Unsupported follow-ups are reported explicitly instead of guessed. */
export function questFromData(
	data: QuestDefinition,
	host: boolean,
): Quest | undefined {
	const [first, second] = data.conditions ?? [];

	let questType: number;
	let completionString: string | undefined;
	// The subclass's own fields, which the game saves after the base ones
	let fields:
		| (KnownFields<CraftingQuest> & { $type: typeof TypeIds.CraftingQuest })
		| (KnownFields<HarvestQuest> & { $type: typeof TypeIds.ItemHarvestQuest })
		| (KnownFields<LocationQuest> & { $type: typeof TypeIds.GoSomewhereQuest })
		| { $type: typeof TypeIds.Quest } = { $type: TypeIds.Quest };
	switch (data.type) {
		case "Basic":
			questType = 1;
			break;
		case "Building":
			if (!(first != null && first !== "")) return;
			questType = 8;
			completionString = first;
			break;
		case "Crafting": {
			// The second condition says whether an unqualified ID is a big craftable; without it, the registry decides
			const bigCraftable = second?.toLowerCase();
			if (
				bigCraftable !== undefined &&
				!["true", "false"].includes(bigCraftable)
			)
				return;
			const itemId =
				first != null &&
				first !== "" &&
				bigCraftable !== undefined &&
				!first.startsWith("(")
					? `${bigCraftable === "true" ? "(BC)" : "(O)"}${first}`
					: qualified(first);
			if (!(itemId != null && itemId !== "")) return;

			questType = 2;
			fields = {
				$type: TypeIds.CraftingQuest,
				isBigCraftable: null,
				indexToCraft: itemId,
			};
			break;
		}
		case "ItemHarvest": {
			const itemId = qualified(first);
			const number = second === undefined ? 1 : Number(second);
			if (!(itemId != null && itemId !== "") || !Number.isInteger(number))
				return;

			questType = 9;
			fields = { $type: TypeIds.ItemHarvestQuest, itemIndex: itemId, number };
			break;
		}
		case "Location":
			if (!(first != null && first !== "")) return;

			questType = 6;
			fields = { $type: TypeIds.GoSomewhereQuest, whereToGo: first };
			break;
		default:
			return;
	}
	const nextQuests = data.nextQuests.flatMap((id) =>
		id.startsWith("h") ? (host ? [id.slice(1)] : []) : [id],
	);
	return {
		_currentObjective: data.objective ?? "",
		_questDescription: data.description,
		_questTitle: data.title,
		...(data.rewardDescription === undefined
			? {}
			: { rewardDescription: data.rewardDescription }),
		...(completionString != null && completionString !== ""
			? { completionString }
			: {}),
		accepted: false,
		completed: false,
		dailyQuest: false,
		showNew: true,
		canBeCancelled: data.canBeCancelled,
		destroy: false,
		id: data.id,
		moneyReward: data.moneyReward,
		questType,
		daysLeft: 0,
		dayQuestAccepted: -1,
		nextQuests,
		questTitle: data.title,
		...fields,
	};
}
