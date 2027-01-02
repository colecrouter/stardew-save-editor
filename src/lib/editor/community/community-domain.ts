import type { DomainEditPort } from "../fields/field-binding.ts";
import type { ItemMetadata } from "../inventory/item-metadata.ts";
import {
	type ItemVisual,
	readItemPresentation,
} from "../inventory/item-presentation.ts";
import { resolveItemMetadata } from "../inventory/resolve-item-metadata.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import { savedTypeId } from "../session/saved-types.ts";
import type {
	CommunityBundleView,
	CommunityRequirementView,
	CommunityView,
} from "./community-data.ts";
import { setCommunityProgress } from "./community-operations.ts";
import {
	type CommunityIngredientEdit,
	setCommunityRequirements,
} from "./community-requirements.ts";
import { communityReason } from "./i18n/errors.svelte.ts";
import {
	bundleItemName,
	bundleName,
	bundleQuality,
	categoryName,
	goldPrice,
	roomCaption,
	unknownBundle,
	unknownItem,
} from "./i18n/labels.svelte.ts";

/** The UI receives drawing instructions and game meaning, never a saved item/proxy. */
const itemTypes: Record<
	string,
	"Furniture" | "Hat" | "Clothing" | "Ring" | "Boots" | "MeleeWeapon"
> = {
	F: "Furniture",
	H: "Hat",
	C: "Clothing",
	R: "Ring",
	B: "Boots",
	W: "MeleeWeapon",
};
function presentItem(
	items: Readonly<Record<string, string>>,
	catalog: ItemMetadata | undefined,
	itemId: string,
	quantity: number,
	type = "O",
	quality = 0,
	currency = false,
) {
	if (currency)
		return {
			name: goldPrice(quantity),
			visual: undefined,
			quantity,
			quality,
		};
	if (/^-\d+$/.test(itemId)) {
		return { name: categoryName(itemId), visual: undefined, quantity, quality };
	}

	const item = {
		$type: savedTypeId(itemTypes[type] ?? "Object"),
		bigCraftable: type === "BO" || type === "BBL",
		isRecipe: type === "BL" || type === "BBL",
		itemId,
		quality,
	};
	// Bundle requirements contain catalog IDs rather than saved instance names.
	// Seed the name from the same metadata used for drawing the requested item.
	const metadata = resolveItemMetadata(item, catalog);
	const presentation = readItemPresentation(
		{
			...item,
			...(metadata?.name !== undefined ? { name: metadata.name } : {}),
		},
		catalog,
		undefined,
		metadata,
	);
	return {
		name:
			presentation.name === "Unknown item"
				? unknownItem(itemId)
				: bundleItemName(items, presentation),
		visual: presentation.visual,
		quantity,
		quality,
	};
}
/** Capture the observed requirement identity once; all consumers share the same stale-target check. */
export function communityDonation(
	port: DomainEditPort,
	bundleKey: string,
	requirement: ImmutableView<CommunityRequirementView>,
) {
	return (value: boolean) =>
		port.commands.transact(
			setCommunityProgress({
				type: "donation",
				bundleKey,
				index: requirement.index,
				itemId: requirement.itemId,
				quantity: requirement.quantity,
				quality: requirement.quality,
				value,
			}),
		);
}
/** Use the paused/open seal frames from the game's Bundle constructor and
 * completionAnimation. The renderer receives drawing instructions, not atlas math. */
function bundleSeal(
	bundle: ImmutableView<CommunityBundleView>,
): ItemVisual | undefined {
	if (bundle.color === undefined) return;
	const rect = {
		x: (bundle.color % 2) * 256 + (bundle.completed ? 240 : 16),
		y: 244 + Math.floor(bundle.color / 2) * 16,
		width: 16,
		height: 16,
	};
	return {
		sheet: "JunimoNote.png",
		sheetSize: { width: 640, height: 308 },
		sourceRect: rect,
		layers: [{ rect }],
	};
}
export function createCommunityBundle(
	items: Readonly<Record<string, string>>,
	port: DomainEditPort,
	bundle: ImmutableView<CommunityBundleView>,
	catalog: ItemMetadata | undefined,
) {
	return {
		...bundle,
		seal: bundleSeal(bundle),
		// Capture the opening requirements and donation state; the command rejects
		// intervening edits rather than applying a stale coordinated draft.
		editRequirements: (
			requirements: readonly CommunityIngredientEdit[],
			needed: number,
		) =>
			port.commands.transact(
				setCommunityRequirements({
					bundleKey: bundle.key,
					expected: {
						needed: bundle.needed,
						requirements: bundle.requirements.map(
							({ itemId, quantity, quality, submitted }) => ({
								itemId,
								quantity,
								quality,
								submitted,
							}),
						),
					},
					requirements,
					needed,
				}),
			),
		requirements: bundle.requirements.map((requirement) => ({
			...requirement,
			qualityLabel: bundleQuality(requirement.quality),
			...presentItem(
				items,
				catalog,
				requirement.itemId,
				requirement.quantity,
				"O",
				requirement.quality,
				requirement.currency,
			),
			donate: communityDonation(port, bundle.key, requirement),
		})),
		rewardItem: bundle.reward
			? presentItem(
					items,
					catalog,
					bundle.reward.itemId,
					bundle.reward.quantity,
					bundle.reward.type,
				)
			: undefined,
		complete: (value: boolean) =>
			port.commands.transact(
				setCommunityProgress({ type: "bundle", bundleKey: bundle.key, value }),
			),
		rewardAvailability: (value: boolean) =>
			port.commands.transact(
				setCommunityProgress({ type: "reward", bundleKey: bundle.key, value }),
			),
	};
}
/** Membership and project commands are whole transactions; donations consume no inventory items or gold. */
export function createCommunityDomain(
	items: Readonly<Record<string, string>>,
	port: DomainEditPort,
	view: ImmutableView<CommunityView>,
	catalog: ItemMetadata | undefined,
	names: Readonly<Record<string, string>>,
) {
	return {
		...view,
		// Project only display values. The commands still use numeric rooms and
		// saved bundle keys, including when the language changes during an edit.
		reason: communityReason(view.problem),
		rooms: view.rooms.map((room) => ({ ...room, ...roomCaption(room.id) })),
		bundles: view.bundles.map((bundle) => ({
			...bundle,
			name:
				bundle.problem === "missing" || bundle.unnamed === true
					? unknownBundle(bundle.id)
					: bundleName(bundle.name, names),
			reason: communityReason(bundle.problem),
			rewardBlockReason: communityReason(bundle.rewardIssue),
		})),
		membershipChange: (value: boolean, revision?: number) =>
			port.commands.transact(
				setCommunityProgress({ type: "membership", value }),
				revision,
			),
		roomProgress: (room: number, value: boolean) =>
			port.commands.transact(
				setCommunityProgress({ type: "room", room, value }),
			),
		project: (room: number, value: boolean) =>
			port.commands.transact(
				setCommunityProgress({ type: "project", room, value }),
			),
		theaterChange: (value: boolean) =>
			port.commands.transact(setCommunityProgress({ type: "theater", value })),
		// Resolve only visible bundle presentation in the panel, not every global revision.
		bundle: (bundle: ImmutableView<CommunityBundleView>) =>
			createCommunityBundle(items, port, bundle, catalog),
	};
}
export type CommunityBundleDomain = ReturnType<typeof createCommunityBundle>;

export type CommunityDomain = ReturnType<typeof createCommunityDomain>;
