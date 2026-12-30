import { Data, Effect, Result, Schema } from "effect";

import { progressionFarmers } from "../progress/progression-farmers.ts";
import type { Farmer } from "../session/domain.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import {
	type CommunityView,
	inspectCommunity,
	mailStrings,
	progressId,
	readCommunity,
	submissionFlags,
} from "./community-data.ts";
import { type CommunityIssue, communityIssues } from "./community-issues.ts";
import type { CommunityReview } from "./community-review.ts";
import { CCRoom, communityRooms } from "./communityCenterData.ts";

export class CommunityInvalid extends Data.TaggedError("CommunityInvalid")<{
	readonly problem: CommunityIssue;
	readonly message: string;
	readonly cause?: unknown;
}> {}
const invalid = (problem: CommunityIssue) =>
	Effect.fail(
		new CommunityInvalid({ problem, message: communityIssues[problem] }),
	);
const integer = Schema.Number.check(
	Schema.isInt(),
	Schema.isGreaterThanOrEqualTo(0),
);
const requestSchema = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("donation"),
		bundleKey: Schema.String,
		index: integer,
		itemId: Schema.String,
		quantity: integer,
		quality: integer,
		value: Schema.Boolean,
	}),
	Schema.Struct({
		type: Schema.Literals(["bundle", "reward"]),
		bundleKey: Schema.String,
		value: Schema.Boolean,
	}),
	Schema.Struct({
		type: Schema.Literal("project"),
		room: integer,
		value: Schema.Boolean,
	}),
	Schema.Struct({
		type: Schema.Literal("room"),
		room: integer,
		value: Schema.Boolean,
	}),
	Schema.Struct({ type: Schema.Literal("membership"), value: Schema.Boolean }),
	Schema.Struct({ type: Schema.Literal("theater"), value: Schema.Boolean }),
]);
export type CommunityChange = typeof requestSchema.Type;
const decode = Schema.decodeUnknownResult(requestSchema, {
	onExcessProperty: "error",
});

/** Mail variants follow each farmer's membership. Preserve duplicates and unrelated flags as loaded. */
const editMail = Effect.fn("Community.mail")(function* (
	farmer: Farmer,
	transform: (mail: string[]) => string[],
) {
	const data = mailStrings(farmer.mailReceived);
	if (!data.supported) return yield* invalid("receivedMail");
	const next = transform([...data.entries]);
	if (
		next.length === data.entries.length &&
		next.every((value, index) => value === data.entries[index])
	)
		return;
	farmer.mailReceived = next;
});
function flags(
	mail: string[],
	additions: readonly string[],
	removals: readonly string[],
) {
	const next = mail.filter((flag) => !removals.includes(flag));
	for (const flag of additions) if (!next.includes(flag)) next.push(flag);
	return next;
}
/** Bulletin Board restoration delivers the letter; the game awards friendship
 * on reading it, then queues ccBulletinThankYouReceived. Never grant that reward
 * ourselves or erase the receipt when reopening the room. Adapted from PR #160. */
const editThankYouLetter = Effect.fn("Community.thankYouLetter")(function* (
	farmer: Farmer,
	completed: boolean,
) {
	const fields = ["mailReceived", "mailbox", "mailForTomorrow"] as const;
	const lists = fields.map((field) => ({
		field,
		...mailStrings(farmer[field]),
	}));
	if (lists.some((row) => !row.supported)) return yield* invalid("pendingMail");
	const isLetter = (value: string, id: string) =>
		value === id || value === `${id}%&NL&%`;
	const thankYou = "ccBulletinThankYou";
	if (completed) {
		// Both delivered/pending letters and a pending reward receipt suppress replay.
		if (
			lists.some((row) =>
				row.entries.some(
					(value) =>
						isLetter(value, thankYou) ||
						isLetter(value, "ccBulletinThankYouReceived"),
				),
			)
		)
			return;
		const mailbox = lists.find((row) => row.field === "mailbox");
		farmer.mailbox = [...(mailbox?.entries ?? []), thankYou];
	} else {
		for (const row of lists.filter(
			(candidateRow) => candidateRow.field !== "mailReceived",
		)) {
			const remaining = row.entries.filter(
				(value) => !isLetter(value, thankYou),
			);
			if (remaining.length !== row.entries.length)
				farmer[row.field] = remaining;
		}
	}
});
/** Unknown original rooms cannot be silently treated as complete by an empty every(). */
function overall(view: CommunityView): boolean | undefined {
	const required = view.rooms.filter(
		(room) =>
			room.id < CCRoom.AbandonedJojaMart.valueOf() &&
			(!(view.membership === true) ||
				room.id !== CCRoom.BulletinBoard.valueOf()),
	);
	if (required.length !== (view.membership === true ? 5 : 6)) return;
	if (view.membership === true)
		return required.every((room) => room.restored || room.completed === true);
	return required.some((room) => room.completed === undefined)
		? undefined
		: required.every((room) => room.completed === true);
}
export const setCommunityProgress = Effect.fn("Community.setProgress")(
	function* (input: unknown) {
		const decoded = decode(
			input !== null && typeof input === "object" ? { ...input } : input,
		);
		if (Result.isFailure(decoded)) return yield* invalid("change");
		const change = decoded.success,
			draft = yield* TransactionDraft,
			snapshot = yield* draft.read,
			document = snapshot.state.document;
		const before = readCommunity(document),
			data = inspectCommunity(document),
			center = data.center;
		if (!before.supported || !center)
			return yield* invalid(before.problem ?? "savedData");
		const recipients = yield* progressionFarmers(document);
		const roomBefore = new Map(
			before.rooms.map((room) => [room.id, room.completed]),
		);
		let label: string;
		let target: CommunityReview["target"];
		// A room transition owns its flags and affected mail together. No unrelated
		// room is recomputed merely because another donation changed.
		const applyRoom = Effect.fn("Community.room")(function* (
			roomId: number,
			completed: boolean,
		) {
			const room = communityRooms.find((row) => row.id.valueOf() === roomId);
			if (!room) return yield* invalid("progress");
			// Decoding establishes the boolean array; absence alone needs defaults.
			const areas = center.areasComplete
				? [...center.areasComplete]
				: Array<boolean>(6).fill(false);
			while (areas.length <= roomId || areas.length < 6) areas.push(false);
			areas[roomId] = completed;
			// The game uses the optional seventh note only when the Missing Bundle is
			// complete. Preserve modded trailing entries rather than truncating them.
			if (areas.length === 7 && areas[6] === false) areas.pop();
			center.areasComplete = areas;
			for (const farmer of recipients)
				yield* editMail(farmer, (mail) => {
					const variant = "jojaFlag" in room ? room.jojaFlag : undefined;
					return flags(
						mail,
						completed
							? [
									room.flag,
									...(variant !== undefined && mail.includes("JojaMember")
										? [variant]
										: []),
								]
							: [],
						!completed
							? [room.flag, ...(variant !== undefined ? [variant] : [])]
							: variant !== undefined && !mail.includes("JojaMember")
								? [variant]
								: [],
					);
				});
			if (roomId === 5)
				for (const farmer of recipients)
					yield* editThankYouLetter(farmer, completed);
		});
		const setReward = Effect.fn("Community.reward")(function* (
			bundleKey: string,
			value: boolean,
		) {
			const bundle = readCommunity(document).bundles.find(
				(row) => row.key === bundleKey,
			);
			// A malformed imported reward may be cleared when its flag is
			// unambiguous. Enabling it still requires a readable reward.
			if (
				bundle?.id === undefined ||
				(value
					? !bundle.supported || !bundle.rewardSupported
					: bundle.rewardIdentified !== true)
			)
				return yield* invalid("rewardFlags");
			if (
				value &&
				(bundle.id === 36 ||
					bundle.rewardBlockReason !== undefined ||
					!bundle.completed ||
					!bundle.reward)
			)
				return yield* invalid("unsafeReward");
			const entry = data.rewards.entries.find(
				(row) => progressId(row) === bundle.id,
			);
			if (entry) entry.value = value;
			else if (value)
				center.bundleRewards = [
					...data.rewards.entries,
					{ key: bundle.id, value },
				];
		});
		// Use fresh reward collections for repeated children: insertion must not replace
		// an earlier child's newly staged pending reward in the same room transaction.
		const rewardTransition = Effect.fn("Community.rewardTransition")(function* (
			key: string,
			wasComplete: boolean,
		) {
			const after = readCommunity(document).bundles.find(
				(row) => row.key === key,
			);
			if (!(after?.supported === true) || after.id === undefined)
				return yield* invalid("unavailableProgress");
			if (wasComplete === after.completed) return;
			// Rewards are availability flags, never items inserted into a farmer's bag.
			// The Missing Bundle must never acquire a claimable reward (it crashes the game).
			const current = inspectCommunity(document).rewards;
			const entry = current.entries.find((row) => progressId(row) === after.id);
			if (!after.rewardSupported) return yield* invalid("rewardFlags");
			const pending =
				// Skip unsafe recipes and unreachable alias rewards while
				// preserving ordinary rewards elsewhere in the room.
				after.completed &&
				after.id !== 36 &&
				after.rewardBlockReason === undefined &&
				Boolean(after.reward);
			if (entry) entry.value = pending;
			else if (pending)
				center.bundleRewards = [
					...current.entries,
					{ key: after.id, value: pending },
				];
		});
		const editBundle = Effect.fn("Community.bundle")(function* (
			key: string,
			value: boolean,
			index?: number,
		) {
			const bundle = readCommunity(document).bundles.find(
				(row) => row.key === key,
			);
			if (!(bundle?.supported === true) || bundle.id === undefined)
				return yield* invalid(bundle?.problem ?? "unavailableBundle");
			const entry = data.progress.entries.find(
					(row) => progressId(row) === bundle.id,
				),
				submitted = submissionFlags(entry);
			if (!submitted) return yield* invalid("donationFlags");
			const indices =
				index === undefined
					? bundle.requirements.map((row) => row.index)
					: [index];
			for (const slot of indices) {
				if (!bundle.requirements.some((row) => row.index === slot))
					return yield* invalid("unavailableRequirement");
				submitted[slot] = value;
			}
			yield* rewardTransition(key, bundle.completed);
		});
		if (change.type === "membership") {
			if (before.membership === undefined) return yield* invalid("membership");
			for (const farmer of recipients)
				yield* editMail(farmer, (mail) =>
					flags(
						mail,
						change.value ? ["JojaMember"] : [],
						change.value ? [] : ["JojaMember"],
					),
				);
			target = { action: change.type, value: change.value };
			label = change.value
				? "Enable Joja membership"
				: "Disable Joja membership";
		} else if (change.type === "project" || change.type === "room") {
			const room = before.rooms.find((row) => row.id === change.room);
			if (
				!room ||
				room.completed === undefined ||
				(change.type === "project" &&
					(!(before.membership === true) ||
						!(room.project != null && room.project !== "")))
			)
				return yield* invalid("room");
			for (const bundle of before.bundles.filter(
				(row) => row.room === change.room,
			))
				yield* editBundle(bundle.key, change.value);
			// Explicit room/project actions own restoration flags even when an import
			// disagrees with its donations. The entire room still publishes atomically.
			yield* applyRoom(change.room, change.value);
			target = { action: change.type, room: change.room, value: change.value };
			label =
				change.type === "project"
					? `${change.value ? "Complete" : "Reopen"} Joja ${room.project} project`
					: `${change.value ? "Complete" : "Reopen"} ${room.name} room`;
		} else if (change.type === "theater") {
			if (
				!(before.membership === true) ||
				(change.value &&
					!before.rooms
						.filter((room) => room.project !== undefined)
						.every((room) => room.restored || room.completed === true))
			)
				return yield* invalid("theater");
			for (const bundle of before.bundles.filter((row) => row.room === 6))
				yield* editBundle(bundle.key, change.value);
			yield* applyRoom(6, change.value);
			target = { action: change.type, value: change.value };
			label = change.value
				? "Build Joja Movie Theater"
				: "Reopen Joja Movie Theater project";
		} else {
			const bundle = before.bundles.find((row) => row.key === change.bundleKey);
			if (
				!bundle ||
				(!bundle.supported && !(change.type === "reward" && !change.value))
			)
				return yield* invalid(bundle?.problem ?? "bundle");
			target = { action: change.type, name: bundle.name, value: change.value };
			if (change.type === "donation") {
				const requirement = bundle.requirements.find(
					(row) => row.index === change.index,
				);
				if (
					!requirement ||
					requirement.itemId !== change.itemId ||
					requirement.quantity !== change.quantity ||
					requirement.quality !== change.quality
				)
					return yield* invalid("staleRequirement");
				yield* editBundle(bundle.key, change.value, change.index);
				label = `${change.value ? "Donate to" : "Reopen donation in"} ${bundle.name}`;
			} else if (change.type === "reward") {
				yield* setReward(bundle.key, change.value);
				label = `${change.value ? "Make reward available" : "Mark reward collected"}: ${bundle.name}`;
			} else {
				yield* editBundle(bundle.key, change.value);
				label = `${change.value ? "Complete" : "Reopen"} ${bundle.name} bundle`;
			}
		}
		const afterProgress = readCommunity(document),
			membershipChanged = before.membership !== afterProgress.membership;
		for (const room of afterProgress.rooms) {
			if (room.completed === undefined) continue;
			if (
				(roomBefore.get(room.id) !== undefined &&
					roomBefore.get(room.id) !== room.completed) ||
				(membershipChanged && room.completed)
			)
				yield* applyRoom(room.id, room.completed);
		}
		// Completion of the five original Joja projects does not buy the theater.
		// Original CC completion likewise excludes the Missing Bundle and preserves door access.
		const after = readCommunity(document),
			wasOverall = overall(before),
			nowOverall = overall(after);
		if (
			nowOverall !== undefined &&
			((wasOverall !== undefined && wasOverall !== nowOverall) ||
				(membershipChanged && nowOverall))
		) {
			for (const farmer of recipients)
				yield* editMail(farmer, (mail) => {
					if (!nowOverall)
						return flags(
							mail,
							[],
							["ccIsComplete", "abandonedJojaMartAccessible"],
						);
					return flags(
						mail,
						[
							"ccIsComplete",
							"seenJunimoNote",
							...(!mail.includes("JojaMember")
								? ["abandonedJojaMartAccessible"]
								: []),
						],
						mail.includes("JojaMember") ? ["abandonedJojaMartAccessible"] : [],
					);
				});
		}
		// Clear only the known unsafe reward. Unknown reward keys and unrelated imported
		// members survive; importing/viewing never performs the legacy global sanitizer.
		const missing = inspectCommunity(document).rewards.entries.filter(
			(row) => progressId(row) === 36,
		);
		if (missing.length > 1) return yield* invalid("duplicateReward");
		const unsafe = missing[0];
		if (unsafe?.value === true) unsafe.value = false;
		yield* recordAnnotatedOperation(draft.replace(snapshot)).pipe(
			withReviewMetadata({
				// Describe the original target before later changes can replace it.
				description: {
					kind: "community-edit",
					target,
				},
				label,
				tags: ["community-center", `community:${change.type}`],
			}),
		);
	},
);
