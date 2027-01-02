import type { Farmer, SaveDocument } from "../session/domain.ts";
import { nonemptyText } from "../session/plain-data.ts";
import {
	bundleInteger,
	bundleRoom,
	isBlueprint,
	parseReward,
} from "./bundle-reward.ts";
import { type CommunityIssue, communityIssues } from "./community-issues.ts";
import { CCRoom, communityRooms } from "./communityCenterData.ts";

export interface CommunityRequirementView {
	index: number;
	itemId: string;
	quantity: number;
	quality: number;
	submitted: boolean;
	currency: boolean;
}
export interface CommunityBundleView {
	key: string;
	id?: number | undefined;
	room?: number | undefined;
	unnamed?: boolean;
	name: string;
	/** Known vanilla seal colour; unknown colours use the UI fallback. */
	color?: number | undefined;
	supported: boolean;
	problem?: CommunityIssue | undefined;
	reason?: string | undefined;
	completed: boolean;
	needed: number;
	submitted: number;
	requirements: CommunityRequirementView[];
	reward?:
		| {
				type: string;
				itemId: string;
				quantity: number;
		  }
		| undefined;
	rewardAvailable: boolean;
	rewardSupported: boolean;
	rewardIssue?: CommunityIssue | undefined;
	rewardBlockReason?: string | undefined;
	rewardIdentified?: boolean;
}
export interface CommunityView {
	supported: boolean;
	problem?: CommunityIssue | undefined;
	reason?: string | undefined;
	membership?: boolean | undefined;
	bundles: CommunityBundleView[];
	rooms: {
		id: number;
		name: string;
		unlock: string;
		note?: string | undefined;
		completed?: boolean | undefined;
		restored: boolean;
		project?: string | undefined;
		price?: number | undefined;
	}[];
	theater: boolean;
}
const nonnegative = (text: string | undefined) =>
	text !== undefined && /^\d+$/.test(text) && Number.isSafeInteger(Number(text))
		? Number(text)
		: undefined;
// The codec supplies nullable string slots. Nil letters remain unsupported for
// edits so filtering the display cannot silently discard saved mailbox entries.
export function mailStrings(raw: Farmer["mailReceived"]) {
	const entries = raw ?? [];
	return {
		raw,
		entries: entries.filter((value) => value !== null),
		supported: entries.every((value) => value !== null),
	};
}
/** Bounded definition parser: unfamiliar/malformed formats are visible, not rewritten by a permissive parseInt. */
function definition(key: string, value: string) {
	const split = key.split("/"),
		id = bundleInteger(split[1]);
	const room = communityRooms.find(
		(row) => row.key === bundleRoom(split[0] ?? ""),
	);
	const parts = value.split("/"),
		tokens = parts[2]?.trim().split(/\s+/) ?? [];
	const requirements: Omit<CommunityRequirementView, "submitted">[] = [];
	let supported =
		split.length === 2 &&
		id !== undefined &&
		Boolean(room) &&
		Boolean(parts[0]) &&
		tokens.length > 0 &&
		tokens.length % 3 === 0;
	for (let index = 0; index < tokens.length; index += 3) {
		const itemId = tokens[index],
			quantity = nonnegative(tokens[index + 1]),
			quality = nonnegative(tokens[index + 2]);
		if (
			!(itemId != null && itemId !== "") ||
			quantity === undefined ||
			quantity < 1 ||
			quality === undefined
		) {
			supported = false;
			continue;
		}
		requirements.push({
			index: index / 3,
			itemId,
			quantity,
			quality,
			currency:
				room?.id === CCRoom.Vault &&
				/^-?\d+$/.test(itemId) &&
				Number(itemId) <= 0,
		});
	}
	// Seal appearance is optional presentation, independent of editable progress.
	// Bundle's vanilla seal atlas has seven known colours. The optional texture
	// override selects the detail-page illustration, not this seal, so remixed
	// and custom illustrations still retain their normal completion frames.
	const savedColor = nonnegative(parts[3]);
	const color =
		savedColor !== undefined && savedColor <= 6 ? savedColor : undefined;
	const needed =
		parts[4] != null && parts[4] !== ""
			? nonnegative(parts[4])
			: requirements.length;
	supported &&=
		needed !== undefined && needed > 0 && needed <= requirements.length;
	const reward = parseReward(parts[1]);
	return {
		id,
		room: room?.id,
		unnamed:
			nonemptyText(parts[6]) === undefined &&
			nonemptyText(parts[0]) === undefined,
		name: nonemptyText(parts[6]) ?? nonemptyText(parts[0]) ?? "Unknown bundle",
		color,
		requirements,
		needed: needed ?? 0,
		reward,
		// The game indexes aliases but GetBundleRewards searches the saved
		// key for the canonical room name. Keep existing flags clearable.
		rewardIssue:
			room && split[0] !== room.key
				? ("alias" as const)
				: isBlueprint(reward)
					? ("recipe" as const)
					: undefined,
		// Imported counts can be read even when unsafe to activate.
		rewardMalformed: Boolean(parts[1]) && (!reward || reward.quantity <= 0),
		supported,
	};
}
/** Engine-only lens: references belong to the provided detached/owned save, never an Atom view. */
export function inspectCommunity(document: SaveDocument) {
	const locations = document.SaveGame.locations ?? [];
	const centers = locations.filter((row) => row?.name === "CommunityCenter");
	// A matching name alone does not authorize writes into an opaque location.
	const center =
		centers.length === 1 &&
		centers[0]?.$type === "StardewValley.Locations.CommunityCenter"
			? centers[0]
			: undefined;
	return {
		center,
		definitions: { entries: document.SaveGame.bundleData ?? [] },
		progress: { entries: center?.bundles ?? [] },
		rewards: { entries: center?.bundleRewards ?? [] },
		supported: Boolean(center),
	};
}
// These helpers accept decoded dictionary entries; only a failed lookup can
// omit an entry. The codec already validates numeric keys and boolean arrays.
export function progressId(entry: { key: number } | undefined) {
	return entry?.key;
}
export function submissionFlags(
	entry: { value: boolean[] } | undefined,
): boolean[] | undefined {
	return entry?.value;
}
/** Loading does not repair rewards, normalize bundle strings or recompute world unlocks. */
export function readCommunity(document: SaveDocument): CommunityView {
	const data = inspectCommunity(document),
		hostMail = mailStrings(document.SaveGame.player.mailReceived);
	const bundles: CommunityBundleView[] = [];
	const definitions = data.definitions.entries;
	for (const entry of definitions) {
		const key = entry.key;
		// One disabled ambiguity row avoids duplicate keyed elements without dropping any saved entries.
		if (bundles.some((row) => row.key === key)) continue;
		// Keep nil definitions visible as unsupported rows without inventing progress.
		const parsed = definition(key, entry.value ?? "");
		const peers = data.progress.entries.filter(
			(row) => progressId(row) === parsed?.id,
		);
		const flags = peers.length === 1 ? submissionFlags(peers[0]) : undefined;
		const duplicate =
			definitions.filter((row) => {
				return bundleInteger(row.key.split("/")[1]) === parsed?.id;
			}).length !== 1;
		const supported =
			data.supported &&
			parsed?.supported &&
			!duplicate &&
			flags !== undefined &&
			flags.length >= parsed.requirements.length;
		const requirements =
			parsed?.requirements.map((row) => ({
				...row,
				submitted: flags?.[row.index] ?? false,
			})) ?? [];
		const submitted = requirements.filter((row) => row.submitted).length;
		const rewards = data.rewards.entries.filter(
			(row) => progressId(row) === parsed?.id,
		);
		const reward = rewards[0],
			pending = reward?.value;
		bundles.push({
			key,
			id: parsed?.id,
			room: parsed?.room,
			unnamed: parsed.unnamed,
			name: parsed?.name ?? "Unsupported saved bundle",
			color: parsed?.color,
			supported,
			problem: supported ? undefined : "definition",
			reason: supported ? undefined : communityIssues.definition,
			requirements,
			needed: parsed?.needed ?? 0,
			submitted,
			completed: supported && submitted >= (parsed?.needed ?? 0),
			reward: parsed?.reward,
			rewardIssue: parsed.rewardIssue,
			rewardBlockReason:
				parsed.rewardIssue !== undefined
					? communityIssues[parsed.rewardIssue]
					: undefined,
			// Clearing a unique flag does not require editable donation slots.
			rewardIdentified:
				data.supported &&
				!duplicate &&
				parsed.id !== undefined &&
				rewards.length === 1 &&
				typeof pending === "boolean",
			rewardAvailable: pending === true,
			rewardSupported:
				!parsed?.rewardMalformed &&
				rewards.length <= 1 &&
				(rewards.length === 0 || typeof pending === "boolean"),
		});
	}
	// Progress without a known definition remains visible and unavailable; it is never deleted on import.
	for (const [index, entry] of data.progress.entries.entries()) {
		const id = progressId(entry);
		if (bundles.some((row) => row.id === id)) continue;
		bundles.push({
			key: `unknown-progress:${index}`,
			id,
			name: `Unknown bundle ${id ?? "record"}`,
			supported: false,
			problem: "missing",
			reason: communityIssues.missing,
			requirements: [],
			needed: 0,
			submitted: 0,
			completed: false,
			rewardAvailable: false,
			rewardSupported: false,
		});
	}
	const rooms = communityRooms.map((room) => {
		const children = bundles.filter((row) => row.room === room.id);
		return {
			id: room.id,
			name: room.name,
			unlock: room.unlock,
			note: "note" in room ? room.note : undefined,
			completed:
				children.length > 0 && children.every((row) => row.supported)
					? children.every((row) => row.completed)
					: undefined,
			restored: hostMail.entries.includes(room.flag),
			project: "project" in room ? room.project : undefined,
			price: "price" in room ? room.price : undefined,
		};
	});
	return {
		supported: data.supported,
		problem: data.supported ? undefined : "location",
		reason: data.supported ? undefined : communityIssues.location,
		membership: hostMail.supported
			? hostMail.entries.includes("JojaMember")
			: undefined,
		bundles,
		rooms,
		theater: hostMail.entries.includes("ccMovieTheater"),
	};
}
