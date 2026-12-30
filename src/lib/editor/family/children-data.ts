import { readCatalogItem } from "../inventory/item-identity.ts";
import type { ItemMetadata } from "../inventory/item-metadata.ts";
import {
	type ItemVisual,
	readItemPresentation,
} from "../inventory/item-presentation.ts";
import { resolveItemMetadata } from "../inventory/resolve-item-metadata.ts";
import {
	farmers,
	type Location,
	type SaveDocument,
} from "../session/domain.ts";
import { nonemptyText } from "../session/plain-data.ts";
import { isKnownLocation, type KnownLocation } from "../session/saved-types.ts";
import { characterNames } from "./reserved-character-names.ts";

// Native option values are save identifiers, independent of translated captions.
export const childGenders = { male: "Male", female: "Female" } as const;

/** Child.dayUpdate increments daysOld, then selects these inclusive thresholds. */
export const childStages = [
	{ label: "Newborn", days: 0 },
	{ label: "Baby", days: 13 },
	{ label: "Crawler", days: 27 },
	{ label: "Toddler", days: 55 },
] as const;
export function childStage(days: number) {
	return days >= 55 ? 3 : days >= 27 ? 2 : days >= 13 ? 1 : 0;
}

// Keep technical diagnostics stable while the card translates the typed cause.
const childReasons = {
	opaque: "This custom child class is read-only.",
	homes:
		"Opaque or repeated home data prevents checking child identities safely.",
	nameMissing: "This child has a missing or ambiguous saved name.",
	parentMissing: "This child's saved parent is missing or ambiguous.",
	location: "Renaming children in this location type is unsupported.",
	dictionaries: "A farmer's friendship or gift-history keys are ambiguous.",
} as const;
export interface ChildView {
	readonly key: string;
	readonly name: string;
	// Missing values need separate flags so player names matching a fallback stay intact.
	readonly homeId: string | undefined;
	readonly parentName?: string | undefined;
	readonly knownParent?: boolean;
	readonly home: string;
	readonly parent: string;
	readonly parentId?: string | undefined;
	readonly daysOld?: number | undefined;
	readonly appearance: string;
	readonly stage?: number | undefined;
	readonly gender?: string | undefined;
	readonly darkSkinned?: boolean | undefined;
	readonly hat: {
		readonly present: boolean;
		readonly descriptionKey?: string | undefined;
		readonly unknown?: boolean;
		readonly name: string;
		readonly visual?: ItemVisual | undefined;
		readonly hideHair?: boolean | undefined;
	};
	readonly supported: boolean;
	readonly problem?: keyof typeof childReasons | undefined;
	readonly reason?: string | undefined;
}

type Resident = NonNullable<NonNullable<KnownLocation["characters"]>[number]>;
interface LocatedResident {
	key: string;
	home: KnownLocation;
	resident: Resident;
}

/** Keep addresses separate from names. Traverse only generated location/building
 * contracts; an opaque branch cannot prove that a rename has no collisions. */
function residentGraph(document: SaveDocument) {
	const residents: LocatedResident[] = [];
	let complete = true;
	const seen = new WeakSet<object>();
	function visit(knownLocation: Location | null | undefined, path: string) {
		if (knownLocation == null) return;
		if (!isKnownLocation(knownLocation) || seen.has(knownLocation)) {
			complete = false;
			return;
		}
		seen.add(knownLocation);
		for (const [index, resident] of (
			knownLocation.characters ?? []
		).entries()) {
			if (resident !== null)
				residents.push({
					key: `${path}/characters/${index}`,
					home: knownLocation,
					resident,
				});
		}
		// Farmhand homes are nested building interiors. Saved addresses and null
		// slots retain their original positions throughout this read-only traversal.
		for (const [index, building] of (knownLocation.buildings ?? []).entries()) {
			if (building === null) continue;
			if (building.$type === "$unknown") {
				complete = false;
				continue;
			}
			visit(building.indoors, `${path}/buildings/${index}/indoors`);
		}
	}
	for (const [index, location] of (document.SaveGame.locations ?? []).entries())
		visit(location, `/SaveGame/locations/${index}`);
	return { residents, complete };
}
/** Snapshot-local references used by commands; never exposed as UI state. */
export const inspectResidents = (document: SaveDocument) =>
	residentGraph(document).residents;

/** Missing dictionaries need no defaults. Present dictionaries must have unique
 * text keys before any coordinated rename can safely preserve their entries. */
export function childDictionariesSupported(document: SaveDocument) {
	return farmers(document).every((farmer) =>
		[farmer.friendshipData, farmer.giftedItems].every(
			(dictionary) =>
				dictionary === undefined ||
				new Set(dictionary.map((entry) => entry.key)).size ===
					dictionary.length,
		),
	);
}

/** Projection never fills missing parent IDs: the game has fallback ownership
 * repair, but an editor cannot infer that repair from an ambiguous imported save.
 * Rename commands can omit the catalog because identity and eligibility come
 * from the save. The catalog supplies hat art and a fallback hair-drawing rule.
 */
export function readChildren(
	document: SaveDocument,
	catalog?: ItemMetadata,
): ChildView[] {
	const { residents: all, complete } = residentGraph(document);
	const owners = farmers(document);
	const dictionariesSupported = childDictionariesSupported(document);
	return all.flatMap(({ key, home, resident }): ChildView[] => {
		const homeId = nonemptyText(home.uniqueName) ?? nonemptyText(home.name);
		const homeName = homeId ?? "Unknown home";
		if (resident.$type === "$unknown") {
			if (resident.$xmlType.name !== "Child") return [];
			// Only a readable display name crosses the opaque-class boundary. Its
			// apparent age, parent and equipment fields cannot authorize vanilla edits.
			return [
				{
					key,
					homeId,
					home: homeName,
					name: typeof resident["name"] === "string" ? resident["name"] : "",
					parent: "Unknown parent",
					appearance: "Unknown appearance",
					hat: {
						unknown: true,
						present: resident["hat"] != null,
						name: resident["hat"] != null ? "Unknown hat" : "No hat",
					},
					supported: false,
					problem: "opaque",
					reason: childReasons.opaque,
				},
			];
		}
		if (resident.$type !== "StardewValley.Characters.Child") return [];
		const parentId = resident.idOfParent?.toString();
		const parents = owners.filter(
			(owner) =>
				parentId !== undefined &&
				owner.UniqueMultiplayerID?.toString() === parentId,
		);
		const name = resident.name ?? "";
		// Report the first failed boundary so an opaque class never appears
		// editable merely because its fields resemble those of a vanilla child.
		let problem: keyof typeof childReasons | undefined;
		if (!complete) problem = "homes";
		else if (
			nonemptyText(name.trim()) === undefined ||
			characterNames.required.has(name) ||
			all.filter(({ resident: other }) => other.name === name).length !== 1
		)
			problem = "nameMissing";
		else if (parentId === undefined || parentId === "0" || parents.length !== 1)
			problem = "parentMissing";
		else if (
			home.$type !== "StardewValley.Locations.FarmHouse" &&
			home.$type !== "StardewValley.Locations.Cabin"
		)
			problem = "location";
		else if (!dictionariesSupported) problem = "dictionaries";
		const hat =
			resident.hat == null
				? undefined
				: readItemPresentation(resident.hat, catalog);
		const hatRecord = resident.hat;
		// Distinguish a missing hat name from a custom name equal to an English fallback.
		const hatName = readCatalogItem(hatRecord)?.name;
		const hatMetadata = resolveItemMetadata(resident.hat, catalog);
		return [
			{
				key,
				name,
				parentId,
				homeId,
				home: homeName,
				knownParent: parents.length === 1,
				parentName: parents[0]?.name,
				parent:
					parents.length === 1
						? (parents[0]?.name ?? "Unnamed farmer")
						: "Unknown parent",
				daysOld:
					resident.daysOld !== undefined && resident.daysOld >= 0
						? resident.daysOld
						: undefined,
				appearance: `${resident.gender ?? "Unknown gender"}, ${resident.darkSkinned === true ? "dark skin" : resident.darkSkinned === false ? "light skin" : "unknown skin tone"}`,
				// Portraits describe the stored stage; elapsed days are not simulated.
				// Unknown/custom representations keep their text and a neutral initial.
				stage:
					resident.age !== undefined && resident.age >= 0 && resident.age <= 3
						? resident.age
						: undefined,
				gender: resident.gender,
				darkSkinned: resident.darkSkinned,
				// Present imported hats are projected without rebuilding them; keep is
				// the default action even for custom/unrecognized item metadata.
				hat:
					resident.hat == null
						? { present: false, name: "No hat" }
						: {
								present: true,
								descriptionKey: hat?.descriptionKey,
								unknown: hatName == null,
								name: hatName ?? "Unknown hat",
								visual: hat?.visual,
								// Child.draw hides the first idle frame's hair whenever the
								// saved hair mode is nonzero. Catalog metadata is a fallback.
								hideHair:
									hatRecord?.hairDrawType !== undefined
										? hatRecord.hairDrawType !== 0
										: hatMetadata?._type === "Hat"
											? !hatMetadata.showRealHair
											: false,
							},
				supported: problem === undefined,
				problem,
				reason: problem === undefined ? undefined : childReasons[problem],
			},
		];
	});
}
