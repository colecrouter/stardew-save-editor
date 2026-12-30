import { Data, Effect, Random, Result, Schema } from "effect";

import {
	type T_StardewValley_SpecialOrders_Objectives_OrderObjective as OrderObjective,
	type T_StardewValley_SpecialOrders_SpecialOrder as SpecialOrder,
	TypeIds,
} from "../../../../generated/save-format/save.ts";
import { MAX_YEAR, SEASONS, totalDays } from "../calendar/calendar.ts";
import type {
	EditorGame,
	KnownFields,
	SaveDocument,
} from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import {
	type QiOrderTemplate,
	type QiOrderTemplates,
	qiOrderTemplatesResource,
} from "./qi-order-templates.ts";

export const MAX_QI_OFFERS = 2;
// Keep diagnostic text stable for command consumers. Only issue codes cross
// into the translation lookup, including for disabled board actions.
const diagnostics = {
	templates: "Qi order templates are required to edit this order.",
	imported: "Imported orders without a supported template remain unchanged.",
	containers: "The shared order containers are unsupported.",
	ambiguous: "This order has ambiguous or unsupported saved records.",
	unsupportedObjective: "This challenge cannot be created by this editor.",
	journal: "Claim or dismiss this order in the in-game journal.",
	rules: "This order's rule state cannot be cancelled safely.",
	date: "A valid world date is required to create an order.",
	full: "The board has no safely available offer slot.",
	action: "Choose a valid Qi order action.",
	load: "Could not load Qi order templates.",
	unsupported: "This Qi challenge is unsupported.",
	offer: "This order cannot be offered safely.",
	requirements: "A valid world date and template are required.",
	accept: "This order cannot be made active safely.",
	cancel: "This order cannot be cancelled safely.",
	missing: "This active order is unavailable.",
};
export type QiIssue = keyof typeof diagnostics;
function invalid(data: { issue: QiIssue; cause?: unknown }) {
	return new QiOrderInvalid({ ...data, message: diagnostics[data.issue] });
}
export class QiOrderInvalid extends Data.TaggedError("QiOrderInvalid")<{
	readonly message: string;
	readonly issue: QiIssue;
	readonly cause?: unknown;
}> {}
const requestSchema = Schema.Union([
	Schema.Struct({
		kind: Schema.Literal("offer"),
		key: Schema.String,
		value: Schema.Boolean,
	}),
	Schema.Struct({
		kind: Schema.Literals(["accept", "cancel"]),
		key: Schema.String,
	}),
]);
export type QiOrderChange = typeof requestSchema.Type;
const decode = Schema.decodeUnknownResult(requestSchema, {
	onExcessProperty: "error",
});
// Saved integer fields may be absent. Template parsing also uses this helper to
// reject invalid generated coordinates before constructing an objective.
const integer = (value: number | undefined): value is number =>
	value !== undefined && Number.isSafeInteger(value);
// Orders have one stable array representation at every cardinality.
function list(raw: SpecialOrder[] | (SpecialOrder | null)[] | undefined) {
	return {
		supported: raw !== undefined,
		raw,
		entries: raw ?? [],
	};
}
function replace(
	game: EditorGame,
	property: "availableSpecialOrders" | "specialOrders",
	_data: ReturnType<typeof list>,
	entries: (SpecialOrder | null)[],
) {
	game[property] = entries;
}
const keyOf = (entry: { readonly questKey?: string | undefined } | null) =>
	typeof entry?.questKey === "string" ? entry.questKey : undefined;
const rules = (entry: { readonly specialRule?: string | undefined }) =>
	entry.specialRule !== undefined
		? entry.specialRule.split(",").map((rule) => rule.trim())
		: [];
function date(document: SaveDocument) {
	const game = document.SaveGame;
	const { year, currentSeason, dayOfMonth } = game;
	const season = SEASONS.find((candidate) => candidate === currentSeason);
	if (
		!integer(year) ||
		year < 1 ||
		year > MAX_YEAR ||
		!integer(dayOfMonth) ||
		dayOfMonth < 1 ||
		dayOfMonth > 28 ||
		season === undefined
	)
		return undefined;
	return {
		today: totalDays({ year, season, day: dayOfMonth }),
		day: dayOfMonth,
	};
}
function deadline(today: number, day: number, duration: string, days: number) {
	// SpecialOrder.SetDuration anchors weekly/monthly orders to the current board
	// period; accepting on Friday does not create a fresh seven-day week.
	if (duration === "Week" || duration === "TwoWeeks")
		return today - ((day - 1) % 7) + days;
	if (duration === "Month") return today - (day - 1) + 28;
	return today + days;
}
// Eviction is a coordinated deletion of a different board record. Only a
// uniquely identified Qi offer may be removed; a matching key alone never
// authorizes deleting duplicate/modded records or an already-active challenge.
function evictionCandidate(
	board: SavedQiOrders,
	active: SavedQiOrders,
	definitions: QiOrderTemplates,
) {
	// Iterate in export order to preserve the game's stable eviction priority.
	for (const template of definitions.values()) {
		const offered = board.entries.filter(
			(entry) => keyOf(entry) === template.questKey,
		);
		if (
			offered.length === 1 &&
			offered[0] != null &&
			offered[0].orderType === "Qi" &&
			!active.entries.some((entry) => keyOf(entry) === template.questKey)
		)
			return template;
	}
	return undefined;
}
function cancellationSafe(
	current: SavedQiOrder | null | undefined,
	active: SavedQiOrders,
	difficulty: QiOrderSnapshot["difficulty"],
) {
	if (
		!current ||
		current.appliedSpecialRules === undefined ||
		current.specialRule === undefined
	)
		return false;
	// Without applied rules, removing the target cannot require world-rule cleanup.
	if (!current.appliedSpecialRules) return true;
	// Every retained order must declare its applied state before we can prove that
	// a rule is no longer shared and safely decrement its persistent contribution.
	if (
		!active.entries.every(
			(entry) =>
				entry != null &&
				entry.questState !== undefined &&
				entry.appliedSpecialRules !== undefined &&
				entry.specialRule !== undefined,
		)
	)
		return false;
	return rules(current).every((rule) => {
		if (rule !== "MINE_HARD" && rule !== "SC_HARD") return true;
		const value = difficulty[rule === "MINE_HARD" ? "mines" : "skullCaves"];
		return integer(value) && value >= 0;
	});
}
function deadlineLabel(value: number | undefined) {
	if (!integer(value) || value < 0) return undefined;
	const season = SEASONS[Math.floor(value / 28) % 4];
	return `${season !== undefined ? season.charAt(0).toUpperCase() + season.slice(1) : "Unknown season"} ${(value % 28) + 1}, Year ${Math.floor(value / 112) + 1}`;
}
export interface QiOrderRow {
	key: string;
	name: string;
	description: string | undefined;
	rewardGems?: number | undefined;
	duration?: string | undefined;
	offered: boolean;
	state?: string | undefined;
	dueDate?: number | undefined;
	deadline?: string | undefined;
	known: boolean;
	offerAvailable: boolean;
	acceptAvailable: boolean;
	cancelAvailable: boolean;
	reason?: string | undefined;
	issue?: QiIssue | undefined;
	eviction?: { key: string; name: string } | undefined;
}
export interface QiOrdersView {
	supported: boolean;
	reason?: string | undefined;
	issue?: QiIssue | undefined;
	offeredCount: number;
	rows: QiOrderRow[];
}
// Retain only the saved fields the board reads. Their types come from the
// save codec; the snapshot records an explicit undefined for omitted fields.
type SavedQiOrderField =
	| "questKey"
	| "orderType"
	| "questState"
	| "dueDate"
	| "specialRule"
	| "appliedSpecialRules"
	| "questName"
	| "questDescription";
type SavedQiOrder = {
	readonly [Field in SavedQiOrderField]: SpecialOrder[Field];
};
interface SavedQiOrders {
	readonly supported: boolean;
	readonly entries: readonly (Readonly<SavedQiOrder> | null)[];
}
export interface QiOrderSnapshot {
	readonly board: SavedQiOrders;
	readonly active: SavedQiOrders;
	readonly date: ReturnType<typeof date>;
	readonly difficulty: {
		readonly mines: number | undefined;
		readonly skullCaves: number | undefined;
	};
}

/** Capture the saved facts needed to render and validate the board. */
export function readQiOrderSnapshot(document: SaveDocument): QiOrderSnapshot {
	const game = document.SaveGame;
	function read(raw: Parameters<typeof list>[0]): SavedQiOrders {
		const data = list(raw);
		// Keep order, duplicates and nil slots for accurate capacity/safety checks.
		// Leave objectives, progress and opaque XML in the transaction document.
		return {
			supported: data.supported,
			entries: data.entries.map((entry) =>
				entry === null
					? null
					: {
							questKey: keyOf(entry),
							orderType: entry.orderType,
							questState: entry.questState,
							dueDate: entry.dueDate,
							specialRule: entry.specialRule,
							appliedSpecialRules: entry.appliedSpecialRules,
							questName: entry.questName,
							questDescription: entry.questDescription,
						},
			),
		};
	}
	return {
		board: read(game.availableSpecialOrders),
		active: read(game.specialOrders),
		date: date(document),
		difficulty: {
			mines: game.minesDifficulty,
			skullCaves: game.skullCavesDifficulty,
		},
	};
}

/** Count saved Qi offers, including catalog keys with incomplete saved typing. */
export function qiOfferCount(
	board: QiOrderSnapshot["board"],
	definitions?: QiOrderTemplates,
) {
	return board.entries.filter(
		(entry) =>
			entry != null &&
			(entry.orderType === "Qi" ||
				definitions?.has(keyOf(entry) ?? "") === true),
	).length;
}

/** Resolve available challenges alongside saved rows when templates arrive. */
export function presentQiOrders(
	{ board, active, date: currentDate, difficulty }: QiOrderSnapshot,
	definitions?: QiOrderTemplates,
): QiOrdersView {
	// Unknown Qi offers count toward the board cap. A malformed unclassified entry
	// prevents additions because we cannot prove a free slot, but targeted removal
	// of an unambiguous known offer remains safe.
	const unknownBoard = board.entries.some(
		(entry) => !entry || typeof entry.orderType !== "string",
	);
	const offeredCount = qiOfferCount(board, definitions);
	const keys = [
		...(definitions?.keys() ?? []),
		...new Set(
			[...board.entries, ...active.entries]
				.map(keyOf)
				.filter(
					(key): key is string =>
						key !== undefined && definitions?.has(key) !== true,
				),
		),
	];
	const supported = board.supported && active.supported;
	const rows = keys.map((key) => {
		const template = definitions?.get(key);
		const offered = board.entries.filter((entry) => keyOf(entry) === key);
		const accepted = active.entries.filter((entry) => keyOf(entry) === key);
		const current = accepted[0];
		const state =
			current != null && typeof current.questState === "string"
				? current.questState
				: accepted.length > 0
					? "Unsupported"
					: undefined;
		const known = template !== undefined;
		const saved = current ?? offered[0];
		// The save can hold localization tokens. Use plain saved labels during
		// loading and keep opaque or untranslated values out of the display.
		const savedText = (value: string | undefined) =>
			typeof value === "string" && value.trim() !== "" && !value.startsWith("[")
				? value
				: undefined;
		const unique =
			offered.length <= 1 &&
			accepted.length <= 1 &&
			!(offered.length > 0 && accepted.length > 0);
		const qiShape = [...offered, ...accepted].every(
			(entry) => entry != null && entry.orderType === "Qi",
		);
		const target = supported && known && unique && qiShape;
		// A catalog entry can describe an unused or version-specific objective.
		// Only offer creation when the inspected game has every required class;
		// existing offers and active records can still be removed safely below.
		const constructible =
			template?.objectives.every((objective) =>
				Object.hasOwn(TypeIds, `${objective.type}Objective`),
			) ?? false;
		const canCreate =
			target &&
			constructible &&
			state === undefined &&
			currentDate !== undefined &&
			!unknownBoard;
		const evict =
			definitions && offeredCount >= MAX_QI_OFFERS && !(offered.length > 0)
				? evictionCandidate(board, active, definitions)
				: undefined;
		const canEvict =
			offeredCount < MAX_QI_OFFERS ||
			offered.length > 0 ||
			(offeredCount === MAX_QI_OFFERS && evict !== undefined);
		const difficultySafe = cancellationSafe(current, active, difficulty);
		const issue: QiIssue | undefined = !definitions
			? "templates"
			: !known
				? "imported"
				: !supported
					? "containers"
					: !unique || !qiShape
						? "ambiguous"
						: !constructible && state === undefined && !(offered.length > 0)
							? "unsupportedObjective"
							: state != null && state !== "" && state !== "InProgress"
								? "journal"
								: state === "InProgress" && !difficultySafe
									? "rules"
									: !currentDate
										? "date"
										: !(offered.length > 0) &&
											  (unknownBoard || offeredCount >= MAX_QI_OFFERS)
											? "full"
											: undefined;
		return {
			key,
			name: template?.name ?? savedText(saved?.questName) ?? key,
			description: template?.description ?? savedText(saved?.questDescription),
			rewardGems: template?.rewardGems,
			duration: template?.duration,
			offered: offered.length > 0,
			state,
			known,
			dueDate:
				current != null && integer(current.dueDate)
					? current.dueDate
					: undefined,
			deadline: current != null ? deadlineLabel(current.dueDate) : undefined,
			offerAvailable:
				target &&
				state === undefined &&
				(offered.length > 0 || (canCreate && offeredCount < MAX_QI_OFFERS)),
			acceptAvailable: canCreate && canEvict,
			cancelAvailable: target && state === "InProgress" && difficultySafe,
			// Carry the displaced offer's identity so the dialog can translate its name.
			issue,
			reason: issue !== undefined ? diagnostics[issue] : undefined,
			eviction: evict ? { key: evict.questKey, name: evict.name } : undefined,
		};
	});
	return {
		supported,
		issue: supported ? undefined : "containers",
		reason: supported ? undefined : diagnostics.containers,
		offeredCount,
		rows,
	};
}
export function readQiOrders(
	document: SaveDocument,
	definitions?: QiOrderTemplates,
) {
	return presentQiOrders(readQiOrderSnapshot(document), definitions);
}

// Generated templates are trusted build inputs. An invalid tile is a defect in
// that catalog, not a recoverable save problem or a reason to insert NaN values.
function templateTile(raw: string | undefined) {
	if (raw === undefined) throw new Error("Missing generated Qi dropbox tile");
	const [X, Y, extra] = raw.trim().split(/\s+/).map(Number);
	if (!integer(X) || !integer(Y) || extra !== undefined)
		throw new Error("Invalid generated Qi dropbox tile");
	return { X, Y };
}
// Resolve only objective classes supported by the generated model. Keeping the
// return union literal makes each new objective satisfy its codec representation.
function objectiveType(type: string) {
	switch (type) {
		case "Collect":
			return TypeIds.CollectObjective;
		case "Deliver":
			return TypeIds.DeliverObjective;
		case "Donate":
			return TypeIds.DonateObjective;
		case "Fish":
			return TypeIds.FishObjective;
		case "Gift":
			return TypeIds.GiftObjective;
		case "JKScore":
			return TypeIds.JKScoreObjective;
		case "ReachMineFloor":
			return TypeIds.ReachMineFloorObjective;
		case "Ship":
			return TypeIds.ShipObjective;
		case "Slay":
			return TypeIds.SlayObjective;
		default:
			throw new Error(`Unsupported generated Qi objective ${type}`);
	}
}
function buildEntry(
	template: QiOrderTemplate,
	today: number,
	day: number,
	seed: number,
): KnownFields<SpecialOrder> {
	return {
		preSelectedItems: [],
		selectedRandomElements: [],
		objectives: template.objectives.map((objective): OrderObjective => ({
			$type: objectiveType(objective.type),
			currentCount: 0,
			maxCount: objective.maxCount,
			description: objective.description,
			failOnCompletion: false,
			// Each template supplies one tag-set expression; the save stores a list
			// of expressions, even when it contains only this one entry.
			acceptableContextTagSets: [objective.acceptableContextTagSets],
			...("dropBox" in objective
				? {
						dropBox: objective.dropBox,
						...("dropBoxGameLocation" in objective
							? { dropBoxGameLocation: objective.dropBoxGameLocation }
							: {}),
						dropBoxTileLocation: templateTile(objective.dropBoxTileLocation),
						confirmed: false,
					}
				: {}),
			...("minimumCapacity" in objective
				? { minimumCapacity: objective.minimumCapacity }
				: {}),
			...("useShipmentValue" in objective
				? { useShipmentValue: objective.useShipmentValue }
				: {}),
			...("skullCave" in objective ? { skullCave: objective.skullCave } : {}),
		})),
		generationSeed: seed,
		seenParticipantsIDs: [],
		participantsIDs: [],
		unclaimedRewardsIDs: [],
		appliedSpecialRules: false,
		rewards: [{ $type: TypeIds.GemsReward, amount: template.rewardGems }],
		questKey: template.questKey,
		questName: template.nameToken,
		questDescription: template.descriptionToken,
		requester: "Qi",
		orderType: "Qi",
		specialRule: template.specialRule,
		readyForRemoval: false,
		// The game saves this item identifier as text, including its sentinel.
		itemToRemoveOnEnd: "-1",
		dueDate: deadline(today, day, template.duration, template.durationDays),
		duration: template.duration,
		questState: "InProgress",
	};
}
/** Apply one board/accept/cancel transaction against the queued authoritative state. */
export const setQiOrder = Effect.fn("QiOrders.set")(function* (
	input: QiOrderChange,
) {
	const decoded = decode({ ...input });
	if (Result.isFailure(decoded))
		return yield* invalid({
			issue: "action",
		});
	const request = decoded.success;
	const transaction = yield* TransactionDraft;
	const snapshot = yield* transaction.read;
	const game = snapshot.state.document.SaveGame;
	// Validate against the same catalog as the UI before staging any changes.
	const definitions = yield* qiOrderTemplatesResource.load.pipe(
		Effect.mapError((cause) =>
			invalid({
				issue: "load",
				cause,
			}),
		),
	);
	const saved = readQiOrderSnapshot(snapshot.state.document);
	const view = presentQiOrders(saved, definitions);
	const row = view.rows.find(
		(rowCandidate) => rowCandidate.key === request.key,
	);
	if (!row)
		return yield* invalid({
			issue: "unsupported",
		});
	const board = list(game.availableSpecialOrders),
		active = list(game.specialOrders);
	let label: string;
	if (request.kind === "offer") {
		if (!row.offerAvailable)
			return yield* invalid({
				issue: row.issue ?? "offer",
			});
		if (row.offered === request.value) return;
		if (!request.value)
			replace(
				game,
				"availableSpecialOrders",
				board,
				board.entries.filter((entry) => keyOf(entry) !== request.key),
			);
		else {
			const template = definitions.get(request.key),
				currentDate = saved.date;
			if (!template || !currentDate)
				return yield* invalid({
					issue: "requirements",
				});
			const entry = buildEntry(
				template,
				currentDate.today,
				currentDate.day,
				yield* Random.nextIntBetween(0, 2147483647),
			);
			replace(game, "availableSpecialOrders", board, [...board.entries, entry]);
		}
		label = `${request.value ? "Offer" : "Remove offer"} ${row.name}`;
	} else if (request.kind === "accept") {
		if (!row.acceptAvailable)
			return yield* invalid({
				issue: row.issue ?? "accept",
			});
		const template = definitions.get(request.key),
			currentDate = saved.date;
		if (!template || !currentDate)
			return yield* invalid({
				issue: "requirements",
			});
		const evict =
			!row.offered && view.offeredCount >= MAX_QI_OFFERS
				? evictionCandidate(saved.board, saved.active, definitions)?.questKey
				: undefined;
		replace(
			game,
			"availableSpecialOrders",
			board,
			board.entries.filter(
				(entry) => keyOf(entry) !== request.key && keyOf(entry) !== evict,
			),
		);
		replace(game, "specialOrders", active, [
			...active.entries,
			buildEntry(
				template,
				currentDate.today,
				currentDate.day,
				yield* Random.nextIntBetween(0, 2147483647),
			),
		]);
		label = `Start ${row.name}`;
	} else {
		if (!row.cancelAvailable)
			return yield* invalid({
				issue: row.issue ?? "cancel",
			});
		const current = active.entries.find(
			(entry) => keyOf(entry) === request.key,
		);
		if (!current)
			return yield* invalid({
				issue: "missing",
			});
		const retained = active.entries.filter((entry) => entry !== current);
		const retainedRules = new Set(
			retained.flatMap((entry) =>
				entry != null &&
				entry.questState === "InProgress" &&
				entry.appliedSpecialRules === true
					? rules(entry)
					: [],
			),
		);
		// The pending runtime cleanup queue is not serialized. Apply the persistent
		// difficulty decrement once, retaining shrine and other-order contributions.
		if (current.appliedSpecialRules === true) {
			const removed = new Set(rules(current));
			if (removed.has("MINE_HARD") && !retainedRules.has("MINE_HARD")) {
				game.minesDifficulty = Math.max(0, Number(game.minesDifficulty) - 1);
				game.mine_lowestLevelReachedForOrder = -1;
			}
			if (removed.has("SC_HARD") && !retainedRules.has("SC_HARD"))
				game.skullCavesDifficulty = Math.max(
					0,
					Number(game.skullCavesDifficulty) - 1,
				);
		}
		replace(game, "specialOrders", active, retained);
		label = `Cancel ${row.name}`;
	}
	yield* recordAnnotatedOperation(transaction.replace(snapshot)).pipe(
		withReviewMetadata({
			// Snapshot the original catalog fallback alongside the stable order ID.
			description: {
				kind: "qi-edit",
				key: request.key,
				name: row.name,
				action:
					request.kind === "offer"
						? request.value
							? "offer"
							: "remove"
						: request.kind,
			},
			label,
			emphasis: "standalone",
			tags: ["qi-orders", `qi-orders:${request.kind}`],
		}),
	);
});
