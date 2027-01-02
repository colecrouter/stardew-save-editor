import { Data, Effect, Result, Schema } from "effect";

import { type PregnancyView, readPregnancy } from "../family/pregnancy-data.ts";
import { type Farmer, farmers, type SaveDocument } from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import { characters, dateableCharacters } from "./NPCs.ts";

/** Friendship points in one heart, shared by projections, edits and UI summaries. */
export const POINTS_PER_HEART = 250;

/** Expected rejection of an ambiguous target or unsupported imported relationship. */
export class RelationshipInvalid extends Data.TaggedError(
	"RelationshipInvalid",
)<{
	readonly message: string;
	readonly problem:
		| "invalid"
		| "farmer"
		| "dictionary"
		| "add"
		| "remove"
		| "edit"
		| "missing"
		| "malformed"
		| "gone"
		| { readonly name: string; readonly maximum: number };
}> {}
const integer = (max: number) =>
	Schema.Number.check(
		Schema.isInt(),
		Schema.isBetween({ minimum: 0, maximum: max }),
	);
const changeSchema = Schema.Union([
	Schema.Struct({
		farmerId: Schema.String,
		kind: Schema.Literal("points"),
		name: Schema.String,
		value: integer(3749),
	}),
	Schema.Struct({
		farmerId: Schema.String,
		kind: Schema.Literal("gifts"),
		name: Schema.String,
		value: integer(7),
	}),
	Schema.Struct({
		farmerId: Schema.String,
		kind: Schema.Literal("add"),
		name: Schema.String,
	}),
	Schema.Struct({
		farmerId: Schema.String,
		kind: Schema.Literal("remove"),
		name: Schema.String,
	}),
]);
export type RelationshipChange = typeof changeSchema.Type;
const decode = Schema.decodeUnknownResult(changeSchema, {
	onExcessProperty: "error",
});
// Farmer identities are optional decoded Int64s, represented as text in UI keys.
const farmerId = (farmer: Farmer) => farmer.UniqueMultiplayerID?.toString();
/** Presentation retains unknown villagers while exposing only independently checked fields. */
export interface RelationshipView {
	name: string;
	present: boolean;
	supported: boolean;
	reason?: string | undefined;
	points?: number | undefined;
	gifts?: number | undefined;
	giftsSupported: boolean;
	hearts?: number | undefined;
	maxHearts: number;
	maxPoints: number;
}
export interface RelationshipFarmerView {
	farmerId: string;
	unique: boolean;
	name: string;
	supported: boolean;
	reason?: string | undefined;
	relationships: RelationshipView[];
	pregnancy: PregnancyView;
}
// Dictionaries retain ordered entries, with decoded keys and values directly accessible.
function dictionary(farmer: Farmer) {
	const raw = farmer.friendshipData;
	return {
		supported: raw !== undefined,
		entries: raw ?? [],
		raw,
	};
}
function entryName(entry: NonNullable<Farmer["friendshipData"]>[number]) {
	return entry.key;
}
function friendship(
	entry: NonNullable<Farmer["friendshipData"]>[number] | undefined,
) {
	return entry?.value;
}
function project(
	farmer: Farmer,
	unique: boolean,
): Omit<RelationshipFarmerView, "pregnancy"> {
	const data = dictionary(farmer);
	const names = data.entries.map(entryName);
	// Duplicate names cannot be safely addressed through the game's dictionary key.
	// Keep the first visible row as read-only rather than accidentally selecting one.
	const shown = new Set<string>();
	const relationships: RelationshipView[] = data.entries.flatMap((entry) => {
		const name = entryName(entry);
		if (name === undefined || shown.has(name)) return [];
		shown.add(name);
		const saved = friendship(entry);
		const points = saved?.Points;
		const gifts = saved?.GiftsThisWeek;
		const dateable = dateableCharacters.some((candidate) => candidate === name);
		const status = saved?.Status;
		const maxHearts = dateable
			? status === "Married"
				? 14
				: status === "Dating"
					? 10
					: 8
			: 10;
		const supported =
			unique &&
			data.supported &&
			names.filter((candidate) => candidate === name).length === 1 &&
			Boolean(saved) &&
			points !== undefined &&
			(!dateable || status !== undefined);
		return [
			{
				name,
				present: true,
				supported,
				reason: supported
					? undefined
					: "This saved relationship is malformed or has an ambiguous villager key.",
				points,
				gifts: gifts ?? 0,
				giftsSupported: supported,
				hearts:
					points !== undefined
						? Math.floor(points / POINTS_PER_HEART)
						: undefined,
				maxHearts,
				maxPoints: maxHearts * POINTS_PER_HEART + (POINTS_PER_HEART - 1),
			},
		];
	});
	// Known villagers absent from the dictionary are projected without creating
	// save data. Their controls stay disabled until an explicit add transaction.
	for (const name of characters.filter(
		(nameCandidate) => !names.includes(nameCandidate),
	)) {
		const maxHearts = dateableCharacters.some((candidate) => candidate === name)
			? 8
			: 10;
		relationships.push({
			name,
			present: false,
			supported: false,
			reason:
				"Not present in this farmer's save. Add the villager to edit their relationship.",
			giftsSupported: false,
			maxHearts,
			maxPoints: maxHearts * POINTS_PER_HEART + (POINTS_PER_HEART - 1),
		});
	}
	return {
		farmerId: farmerId(farmer) ?? "",
		unique,
		name: typeof farmer.name === "string" ? farmer.name : "Unnamed farmer",
		supported: unique && data.supported,
		reason: !unique
			? "Choose a farmer with an unambiguous saved identifier."
			: !data.supported
				? "This farmer's relationship dictionary is unsupported."
				: undefined,
		relationships,
	};
}
/** Read relationships without constructing proxies, filling defaults, or touching XML. */
export function readRelationships(
	document: SaveDocument,
): RelationshipFarmerView[] {
	const all = farmers(document);
	return all.map((owner) => {
		const id = farmerId(owner);
		return {
			...project(
				owner,
				id !== undefined &&
					all.filter((other) => farmerId(other) === id).length === 1,
			),
			pregnancy: readPregnancy(document, id ?? ""),
		};
	});
}

/** Apply one targeted relationship edit, preserving every unrelated entry and member. */
export const setRelationship = Effect.fn("Relationships.set")(function* (
	input: RelationshipChange,
) {
	// Copy own fields before decoding so inherited request values cannot authorize writes.
	const decoded = decode({ ...input });
	if (Result.isFailure(decoded))
		return yield* new RelationshipInvalid({
			problem: "invalid",
			message: "Choose a valid relationship edit.",
		});
	const request = decoded.success;
	const transaction = yield* TransactionDraft;
	const snapshot = yield* transaction.read;
	const matching = farmers(snapshot.state.document).filter(
		(owner) => farmerId(owner) === request.farmerId,
	);
	const owner = matching[0];
	if (matching.length !== 1 || !owner)
		return yield* new RelationshipInvalid({
			problem: "farmer",
			message: "Choose a farmer with an unambiguous saved identifier.",
		});
	const view = project(owner, true);
	if (!view.supported)
		return yield* new RelationshipInvalid({
			problem: "dictionary",
			message: view.reason ?? "Relationships are unavailable.",
		});
	const data = dictionary(owner);
	let label: string;
	if (request.kind === "add") {
		// Only known absent villagers can receive editor-authored defaults. Reject
		// stale clicks rather than replacing an existing imported friendship.
		if (
			!characters.some((name) => name === request.name) ||
			data.entries.some((entry) => entryName(entry) === request.name)
		)
			return yield* new RelationshipInvalid({
				problem: "add",
				message: "This villager is already present or cannot be added.",
			});
		owner.friendshipData = [
			...data.entries,
			{
				key: request.name,
				value: {
					Points: 0,
					GiftsThisWeek: 0,
					GiftsToday: 0,
					TalkedToToday: false,
					ProposalRejected: false,
					Status: "Friendly",
					Proposer: 0n,
					RoommateMarriage: false,
				},
			},
		];
		label = `Add ${request.name} relationship`;
	} else if (request.kind === "remove") {
		const row = view.relationships.find(
			(rowCandidate) => rowCandidate.name === request.name,
		);
		if (!(row?.present === true) || !row.supported)
			return yield* new RelationshipInvalid({
				problem: "remove",
				message: "This relationship cannot be removed safely.",
			});
		// Removal is explicit and reversible through Undo. Preserve dictionary
		// metadata, other entries and their representations, including opaque data.
		const entries = data.entries.filter(
			(entry) => entryName(entry) !== request.name,
		);
		owner.friendshipData = entries;
		label = `Remove ${request.name} relationship`;
	} else {
		const row = view.relationships.find(
			(rowCandidate) => rowCandidate.name === request.name,
		);
		if (
			!(row?.supported === true) ||
			(request.kind === "gifts" && !row.giftsSupported)
		)
			return yield* new RelationshipInvalid({
				problem:
					row?.present === false ? "missing" : row ? "malformed" : "edit",
				message: row?.reason ?? "This relationship cannot be edited safely.",
			});
		if (request.kind === "points" && request.value > row.maxPoints)
			return yield* new RelationshipInvalid({
				problem: { name: request.name, maximum: row.maxPoints },
				message: `${request.name} currently supports at most ${row.maxPoints} friendship points.`,
			});
		const saved = friendship(
			data.entries.find((entry) => entryName(entry) === request.name),
		);
		if (!saved)
			return yield* new RelationshipInvalid({
				problem: "gone",
				message: "This relationship is no longer available.",
			});
		const property = request.kind === "points" ? "Points" : "GiftsThisWeek";
		if ((request.kind === "points" ? row.points : row.gifts) === request.value)
			return;
		// Points and weekly gifts are independent direct save edits, matching v1.
		// Never infer dating status, gift dates, marriage, dialogue, or gameplay rewards.
		saved[property] = request.value;
		label = `Update ${request.name} ${request.kind === "points" ? "friendship" : "weekly gifts"}`;
	}
	yield* recordAnnotatedOperation(transaction.replace(snapshot)).pipe(
		withReviewMetadata({
			description: { kind: "relationships-edit", edit: request },
			label,
			emphasis: "standalone",
			tags: [
				"relationships",
				`relationships:${request.kind}`,
				`farmer:${request.farmerId}`,
			],
		}),
	);
});
