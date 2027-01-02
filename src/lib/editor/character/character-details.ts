import { Data, Effect, Result, Schema } from "effect";

import { InventoryEdits } from "../inventory/inventory-operations.ts";
import { type Farmer, farmers, type SaveDocument } from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import { type CharacterIssue, characterIssues } from "./character-issues.ts";

// Decoding establishes numeric types; projections still distinguish absence and
// nonfinite game values from editable counters.
const numeric = (value: number | undefined): value is number =>
	value !== undefined && Number.isFinite(value);
// This catalog owns both presentation and write limits. Raw keys never escape
// into the UI, and imported values outside these edit limits remain visible.
const numbers = [
	// Restore the legacy currency controls for the selected farmer. Funds use
	// the game's signed int; cumulative earnings use its unsigned int counter.
	{ key: "money", raw: "money", label: "Current funds", max: 2147483647 },
	{
		key: "earnings",
		raw: "totalMoneyEarned",
		label: "Lifetime earnings",
		max: 4294967295,
	},
	{ key: "health", raw: "maxHealth", label: "Maximum health", max: 99999 },
	{ key: "stamina", raw: "maxStamina", label: "Maximum stamina", max: 99999 },
	{ key: "qi-gems", raw: "qiGems", label: "Qi Gems", max: 99999 },
	{ key: "qi-coins", raw: "clubCoins", label: "Qi Coins", max: 99999 },
	{ key: "hay", raw: "piecesOfHay", label: "Hay (shared farm)", max: 99999 },
	{
		key: "walnuts",
		raw: "goldenWalnuts",
		label: "Golden Walnuts (shared)",
		max: 99999,
	},
	{
		key: "mine",
		raw: "deepestMineLevel",
		label: "Deepest mine (host)",
		max: 77376,
	},
	{
		key: "house-days",
		raw: "daysUntilHouseUpgrade",
		label: "House upgrade days",
		max: 3,
	},
	{
		key: "tool-days",
		raw: "daysLeftForToolUpgrade",
		label: "Tool upgrade days",
		max: 2,
	},
	{ key: "trash", raw: "trashCanLevel", label: "Trash can level", max: 4 },
] as const;
const unlocks = [
	["HasDwarvishTranslationGuide", "Dwarvish Translation Guide"],
	["HasRustyKey", "Rusty Key"],
	["HasClubCard", "Club Card"],
	["HasSpecialCharm", "Special Charm"],
	["HasSkullKey", "Skull Key"],
	["HasMagnifyingGlass", "Magnifying Glass"],
	["HasDarkTalisman", "Dark Talisman"],
	["HasMagicInk", "Magic Ink"],
	["HasTownKey", "Town Key"],
] as const;
export class CharacterDetailsInvalid extends Data.TaggedError(
	"CharacterDetailsInvalid",
)<{ readonly issue: CharacterIssue; readonly message: string }> {}
export interface CharacterDetailNumber {
	key: string;
	label: string;
	value?: number | undefined;
	available: boolean;
	issue?: CharacterIssue | undefined;
	reason?: string | undefined;
	min: number;
	max: number;
}
export interface CharacterDetailsView {
	numbers: CharacterDetailNumber[];
	wallet: {
		key: string;
		label: string;
		value: boolean;
		available: boolean;
		issue?: CharacterIssue | undefined;
		reason?: string | undefined;
	}[];
	backpackSize?: number | undefined;
	backpackAvailable: boolean;
	houseLevel?: number | undefined;
	houseUpgrading: boolean;
}
function owner(document: SaveDocument, farmerId: string) {
	// Only a present, unique decoded identity can select an owner.
	const matches = farmers(document).filter(
		(farmer) => farmer.UniqueMultiplayerID?.toString() === farmerId,
	);
	return matches.length === 1 ? matches[0] : undefined;
}
function numberTarget(document: SaveDocument, farmer: Farmer, key: string) {
	// Bind each editable number to its actual saved owner. Keeping the write
	// beside the read prevents unrelated fields from entering a dynamic record.
	const game = document.SaveGame;
	if (key === "walnuts")
		return {
			value: game.goldenWalnuts,
			write: (value: number) => {
				game.goldenWalnuts = value;
			},
		};
	if (key === "mine")
		return {
			value: game.player.deepestMineLevel,
			write: (value: number) => {
				game.player.deepestMineLevel = value;
			},
		};
	if (key === "hay") {
		// Require one known farm; opaque or duplicate locations cannot authorize
		// changing shared hay merely because they carry the same display name.
		const matches = (game.locations ?? []).filter(
			(location) => location?.name === "Farm",
		);
		const farm = matches.length === 1 ? matches[0] : undefined;
		if (farm?.$type !== "StardewValley.Farm") return undefined;
		return {
			value: farm.piecesOfHay,
			write: (value: number) => {
				farm.piecesOfHay = value;
			},
		};
	}
	const definition = numbers.find((entry) => entry.key === key);
	if (
		!definition ||
		definition.raw === "goldenWalnuts" ||
		definition.raw === "piecesOfHay" ||
		definition.raw === "deepestMineLevel"
	)
		return undefined;
	const field = definition.raw;
	return {
		value: farmer[field],
		write: (value: number) => {
			farmer[field] = value;
		},
	};
}

function mailList(farmer: Farmer) {
	const raw = farmer.mailReceived;
	const list = raw ?? [];
	return {
		raw,
		value: raw,
		list,
		supported: raw !== undefined && list.every((item) => item !== null),
	};
}
/** Read-only projection; no opening-time defaults are written into the save. */
export function readCharacterDetails(
	document: SaveDocument,
	farmerId: string,
): CharacterDetailsView {
	const farmer = owner(document, farmerId);
	const mail = farmer ? mailList(farmer) : undefined;
	const tool = farmer?.toolBeingUpgraded;
	const hasTool = tool != null && tool.$type !== "$unknown";
	const houseLevel = numeric(farmer?.houseUpgradeLevel)
		? farmer.houseUpgradeLevel
		: undefined;
	const houseUpgrading =
		numeric(farmer?.daysUntilHouseUpgrade) && farmer.daysUntilHouseUpgrade > 0;
	return {
		backpackSize: farmer?.items?.length,
		backpackAvailable: Boolean(
			farmer &&
			farmer.items !== undefined &&
			[12, 24, 36].includes(farmer.items.length) &&
			farmer.maxItems === farmer.items.length,
		),
		houseLevel,
		houseUpgrading,
		numbers: numbers.map((definition) => {
			const target = farmer && numberTarget(document, farmer, definition.key);
			const raw = target?.value;
			let available = Boolean(target) && numeric(raw);
			let issue: CharacterIssue | undefined = available ? undefined : "missing";
			// Timers edit the existing work order, never award a finished house or
			// collect a tool. The game owns those consequences after loading.
			if (
				definition.key === "house-days" &&
				(!numeric(houseLevel) ||
					!Number.isInteger(houseLevel) ||
					houseLevel < 0 ||
					houseLevel >= 3)
			) {
				available = false;
				issue = houseLevel === 3 ? "full" : "level";
			}
			if (definition.key === "tool-days" && !hasTool) {
				available = false;
				issue = "tool";
			}
			if (
				definition.key === "trash" &&
				tool != null &&
				(tool.$type === "$unknown" ||
					tool.itemId?.endsWith("TrashCan") === true)
			) {
				available = false;
				issue = "trash";
			}
			return {
				key: definition.key,
				label: definition.label,
				value: numeric(raw)
					? definition.key === "house-days"
						? Math.max(0, raw)
						: raw
					: undefined,
				available,
				issue,
				reason: issue === undefined ? undefined : characterIssues[issue],
				min: definition.key === "house-days" && houseUpgrading ? 1 : 0,
				max: definition.max,
			};
		}),
		wallet: unlocks.map(([key, label]) => ({
			key,
			label,
			value: mail?.list.includes(key) ?? false,
			available: mail?.supported ?? false,
			issue: mail?.supported === true ? undefined : "mail",
			reason:
				mail?.supported === true
					? undefined
					: "This farmer's saved mail flags are unsupported.",
		})),
	};
}
export type CharacterDetailsChange = {
	farmerId: string;
	key: string;
	value: number | boolean | string;
};
const requestSchema = Schema.Struct({
	farmerId: Schema.String,
	key: Schema.String,
	value: Schema.Union([Schema.Finite, Schema.Boolean, Schema.String]),
});
const decodeRequest = Schema.decodeUnknownResult(requestSchema, {
	onExcessProperty: "error",
});
/** Revalidate against the queued document, then publish one deliberate field edit. */
export const setCharacterDetails = Effect.fn("CharacterDetails.set")(function* (
	request: CharacterDetailsChange,
) {
	// Copy only own fields before strict decoding so prototype state cannot
	// authorize a save mutation at this public operation boundary.
	const decoded = decodeRequest({ ...request });
	if (Result.isFailure(decoded))
		return yield* new CharacterDetailsInvalid({
			issue: "request",
			message: "Choose a valid character edit.",
		});
	request = decoded.success;
	if (request.key === "backpack") {
		if (
			typeof request.value !== "string" ||
			!["12", "24", "36"].includes(request.value)
		)
			return yield* new CharacterDetailsInvalid({
				issue: "size",
				message: "Choose 12, 24 or 36 backpack slots.",
			});
		const edits = yield* InventoryEdits;
		yield* recordAnnotatedOperation(
			edits.resize(request.farmerId, Number(request.value)),
		).pipe(
			withReviewMetadata({
				description: {
					kind: "character-edit",
					field: request.key,
					value: request.value,
				},
				label: "Resize backpack",
				emphasis: "standalone",
				tags: ["character", "backpack:resize"],
			}),
		);
		return;
	}
	const transaction = yield* TransactionDraft;
	const snapshot = yield* transaction.read;
	const farmer = owner(snapshot.state.document, request.farmerId);
	if (!farmer)
		return yield* new CharacterDetailsInvalid({
			issue: "identity",
			message: "Choose an unambiguous farmer.",
		});
	const view = readCharacterDetails(snapshot.state.document, request.farmerId);
	const number = view.numbers.find((field) => field.key === request.key);
	const wallet = view.wallet.find((field) => field.key === request.key);
	let label: string;
	if (number || request.key === "house-cancel") {
		const cancelling = request.key === "house-cancel";
		if (
			cancelling
				? !view.houseUpgrading || request.value !== true
				: !(number?.available === true) ||
					typeof request.value !== "number" ||
					!Number.isInteger(request.value) ||
					request.value < number.min ||
					request.value > number.max
		)
			return yield* new CharacterDetailsInvalid({
				issue: number?.issue ?? "number",
				message: number?.reason ?? "Choose a valid upgrade or stat value.",
			});
		const definition = numbers.find(
			(entry) => entry.key === (cancelling ? "house-days" : request.key),
		);
		const target =
			definition &&
			numberTarget(snapshot.state.document, farmer, definition.key);
		if (!definition || !target)
			return yield* new CharacterDetailsInvalid({
				issue: "unavailable",
				message: "This saved value is unavailable.",
			});
		// Zero means no scheduled upgrade, represented by the game's -1 sentinel.
		const value =
			cancelling || (definition.key === "house-days" && request.value === 0)
				? -1
				: request.value;
		if (typeof value !== "number")
			return yield* new CharacterDetailsInvalid({
				issue: "numeric",
				message: "Choose a numeric value.",
			});
		if (target.value === value) return;
		target.write(value);
		label = cancelling
			? "Cancel house upgrade"
			: `Update ${definition.label.toLowerCase()}`;
	} else if (wallet && wallet.available && typeof request.value === "boolean") {
		if (wallet.value === request.value) return;
		const mail = mailList(farmer);
		// Preserve unrelated flags, duplicates and opaque container members. Explicit
		// removal owns every copy of this one flag; additions append exactly once.
		const values = request.value
			? [...mail.list, request.key]
			: mail.list.filter((value) => value !== request.key);
		farmer.mailReceived = values;
		label = `${request.value ? "Enable" : "Remove"} ${wallet.label}`;
	} else
		return yield* new CharacterDetailsInvalid({
			issue: wallet?.issue ?? "wallet",
			message: wallet?.reason ?? "Choose a supported character field.",
		});
	yield* recordAnnotatedOperation(transaction.replace(snapshot)).pipe(
		withReviewMetadata({
			description: {
				kind: "character-edit",
				field: request.key,
				value: request.value,
			},
			label,
			emphasis: "standalone",
			tags: ["character", "character:details", `farmer:${request.farmerId}`],
		}),
	);
});
