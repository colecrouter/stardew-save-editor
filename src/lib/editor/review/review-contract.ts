import type { JsonPatch } from "effect";

import type { AppearanceChange } from "../appearance/appearance-operations.ts";
import type { GameDate } from "../calendar/calendar.ts";
import type { CharacterComparison } from "../character/character-review.ts";
import type {
	CommunityComparison,
	CommunityRecord,
} from "../community/community-review.ts";
import type { ChildrenComparison } from "../family/children-review.ts";
import type { PregnancyComparison } from "../family/pregnancy-review.ts";
import type { BuildingComparison } from "../farm/building-review.ts";
import type { FarmSettings } from "../farm/farm-operations.ts";
import type { MapComparison } from "../locations/map-comparison.ts";
import type { PetComparison } from "../pets/pet-review.ts";
import type { ProgressComparison } from "../progress/progress-review.ts";
import type { QiComparison } from "../quests/qi-review.ts";
import type { QuestComparison } from "../quests/quest-review.ts";
import type { RelationshipsComparison } from "../relationships/relationships-review.ts";
import type { InventoryReviewChange } from "./review-inventory.ts";

/** A feature registry is closed on purpose: a new section needs a projector and label. */
export const reviewFeatures = [
	"farm",
	"calendar",
	"character",
	"inventory",
	"relationships",
	"quests",
	"qi",
	"community",
	"buildings",
	"locations",
	"pets",
	"farmhands",
	"recipes",
	"progress",
	"events",
	"appearance",
] as const;
export type ReviewFeature = (typeof reviewFeatures)[number];
export type ReviewValue = string | number | boolean | null;
interface QiOrderReviewLabel {
	readonly key: string;
	/** English field caption for the technical report, never an identifier. */
	readonly caption?: string;
}
// Keep the actual comparison values independent of any retained edit.
// Undo history can be evicted while these differences still exist.
export type CalendarComparison =
	| { field: "date"; before: GameDate; after: GameDate }
	| { field: "today" | "tomorrow"; before: string; after: string };
// Knowledge and production counts have independent storage in cooking saves.
export interface RecipeComparison {
	readonly kind: "cooking" | "crafting";
	readonly name: string;
	readonly field: "knowledge" | "count";
}
export interface FieldReviewChange {
	readonly map?: MapComparison;
	readonly qi?: QiComparison;
	readonly quest?: QuestComparison;
	readonly building?: BuildingComparison;
	readonly children?: ChildrenComparison;
	readonly pregnancy?: PregnancyComparison;
	readonly relationships?: RelationshipsComparison;
	readonly progress?: ProgressComparison;
	readonly recipe?: RecipeComparison;
	readonly community?: CommunityComparison;
	// Preserve display facts independently of the English technical report.
	readonly pet?: PetComparison;
	readonly farmerField?: "role" | "home";
	readonly farmerRole?: { readonly before: boolean; readonly after: boolean };
	readonly calendar?: CalendarComparison;
	readonly appearance?: AppearanceChange["kind"];
	readonly character?: CharacterComparison;
	readonly farmField?: keyof FarmSettings;
	readonly _tag: "FieldChanged";
	readonly subject: string;
	readonly label: string;
	readonly qiOrder?: QiOrderReviewLabel;
	readonly before: ReviewValue;
	readonly after: ReviewValue;
}
export interface EntityReviewChange {
	readonly qi?: QiComparison;
	readonly quest?: QuestComparison;
	readonly building?: BuildingComparison;
	readonly children?: ChildrenComparison;
	readonly pregnancy?: PregnancyComparison;
	readonly relationships?: RelationshipsComparison;
	readonly progress?: ProgressComparison;
	readonly recipe?: RecipeComparison;
	readonly community?: CommunityRecord;
	readonly appearance?: true;
	readonly pet?: PetComparison;
	readonly eventId?: string;
	readonly farmerHost?: boolean;
	readonly _tag: "EntityAdded" | "EntityRemoved";
	readonly subject: string;
	readonly label: string;
	readonly qiOrder?: QiOrderReviewLabel;
	readonly value: ReviewValue;
}
/** Presentation exhaustiveness is independent of the open-ended command journal. */
export type ReviewChange =
	| FieldReviewChange
	| EntityReviewChange
	| InventoryReviewChange;
export interface ReviewGroup {
	readonly feature: ReviewFeature;
	readonly label: string;
	readonly changes: readonly ReviewChange[];
}
export interface ReviewView {
	readonly revision: number;
	readonly groups: readonly ReviewGroup[];
	/** Actual export patches which no semantic projector can safely account for. */
	readonly otherChanges: JsonPatch.JsonPatch;
}
