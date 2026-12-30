import { readAppearances } from "../appearance/appearance-operations.ts";
import { appearanceReviewFields } from "../appearance/appearance-review.ts";
import {
	type CalendarViewState,
	readCalendarView,
} from "../calendar/calendar-document.ts";
import { formatDate, weatherLabel } from "../calendar/calendar.ts";
import { professionDefinitions } from "../character/character-data.ts";
import { readCharacters } from "../character/character-operations.ts";
import { characterRecord } from "../character/character-review.ts";
import {
	type CommunityRequirementView,
	readCommunity,
} from "../community/community-data.ts";
import type { CommunityRecord } from "../community/community-review.ts";
import { readEvents } from "../events/event-operations.ts";
import { VanillaEventsById } from "../events/Events.ts";
import { readChildren } from "../family/children-data.ts";
import type { ChildrenComparison } from "../family/children-review.ts";
import {
	type PregnancyComparison,
	pregnancyState,
} from "../family/pregnancy-review.ts";
import { readBuildings } from "../farm/building-data.ts";
import type { BuildingComparison } from "../farm/building-review.ts";
import {
	type FarmSettings,
	readFarmSettings,
} from "../farm/farm-operations.ts";
import { readFarmerRoster } from "../farmers/farmer-roster-data.ts";
import { inventoryQualities } from "../inventory/inventory-policy.ts";
import type { ItemMetadata } from "../inventory/item-metadata.ts";
import { resolveItemMetadata } from "../inventory/resolve-item-metadata.ts";
import { compareMap } from "../locations/map-comparison.ts";
import { inspectPets, readPets } from "../pets/pet-data.ts";
import { progressRecords } from "../progress/progress-projection.ts";
import type { ProgressComparison } from "../progress/progress-review.ts";
import { readRecipes } from "../progress/recipe-operations.ts";
import { readQiOrders } from "../quests/qi-order-operations.ts";
import type { QiRecord } from "../quests/qi-review.ts";
import { readQuestJournals } from "../quests/quest-operations.ts";
import type { QuestComparison } from "../quests/quest-review.ts";
import { readRelationships } from "../relationships/relationship-operations.ts";
import type { RelationshipsComparison } from "../relationships/relationships-review.ts";
import { farmers, type SaveDocument } from "../session/domain.ts";
import type { HistoryState } from "../session/history.ts";
import { nonemptyText, record, savedScalarId } from "../session/plain-data.ts";
import { savedTypeId } from "../session/saved-types.ts";
import {
	type RecipeComparison,
	type ReviewChange,
	type ReviewFeature,
	reviewFeatures,
	type ReviewGroup,
	type ReviewValue,
	type ReviewView,
} from "./review-contract.ts";
import { projectInventoryReview } from "./review-inventory.ts";

// Optional presentation members may be omitted or explicitly unavailable.
// These transient projections do not encode presence of serialized save fields.
interface ReviewRecord {
	readonly qi?: QiRecord;
	readonly quest?: QuestComparison;
	readonly building?: BuildingComparison;
	readonly children?: ChildrenComparison;
	readonly pregnancy?: PregnancyComparison;
	readonly relationships?: RelationshipsComparison;
	readonly progress?: ProgressComparison;
	readonly recipe?: RecipeComparison;
	readonly community?: CommunityRecord;
	// Retain each feature's field identities alongside technical captions.
	readonly appearanceFields?: ReturnType<typeof appearanceReviewFields>;
	readonly character?: ReturnType<typeof characterRecord>;
	readonly farmFields?: ReadonlyMap<string, keyof FarmSettings>;
	// Source identities and raw roles keep comparisons independent of locale.
	readonly eventId?: string;
	readonly farmerHost?: boolean;
	readonly pet?: { readonly name: string | undefined };
	readonly key: string;
	readonly subject: string;
	readonly label: string;
	readonly fields: Readonly<Record<string, ReviewValue | undefined>>;
	/** Saved identity lets the Qi section resolve its own catalog label. */
	readonly qiOrderKey?: string;
	readonly calendar?: Pick<CalendarViewState, "date" | "today" | "tomorrow">;
	/** Only explicit serialized leaves are claimed; derived and opaque side effects remain visible. */
	readonly paths?:
		| Readonly<Record<string, readonly string[] | undefined>>
		| undefined;
}
interface FeatureProjection {
	readonly changes: readonly ReviewChange[];
	readonly coveredPaths: readonly string[];
}
interface FeatureDefinition {
	readonly label: string;
	readonly records: (
		document: SaveDocument,
		catalog?: ItemMetadata,
	) => readonly ReviewRecord[];
}
// Match technical field captions to stable identifiers while the record
// kind is known. Both animals and buildings can have a name change.
function buildingField(
	row: BuildingComparison,
	label: string,
): BuildingComparison {
	if (row.kind === "building") {
		const fields: Readonly<Record<string, typeof row.field>> = {
			Building: "name",
			Capacity: "capacity",
			Repaired: "repaired",
		};
		const field = fields[label];
		return field === undefined ? row : { ...row, field };
	}
	const fields: Readonly<Record<string, typeof row.field>> = {
		Name: "name",
		Type: "type",
		"Days owned": "daysOwned",
		Friendship: "friendship",
		Happiness: "happiness",
		Fullness: "fullness",
		Gender: "gender",
		Reproduction: "reproduction",
		"Golden Animal Cracker": "cracker",
	};
	const field = fields[label];
	return field === undefined ? row : { ...row, field };
}
const farmLabels = {
	name: "Farm name",
	profitPercent: "Profit margin (%)",
	monsters: "Monsters at night",
	mineRewards: "Mine rewards",
} satisfies Record<keyof FarmSettings, string>;
// Farm settings use a fixed set of keys. Resolve the report's labels once
// so the UI can format each field using its original domain key.
const farmFields = new Map<string, keyof FarmSettings>();
for (const key of Object.keys(farmLabels)) {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- farmLabels is a closed literal checked against every FarmSettings key.
	const field = key as keyof FarmSettings;
	farmFields.set(farmLabels[field], field);
}
const farmPaths = {
	name: ["/SaveGame/player/farmName"],
	profitPercent: ["/SaveGame/player/difficultyModifier"],
	monsters: ["/SaveGame/shouldSpawnMonsters"],
	mineRewards: ["/SaveGame/shuffleMineChests"],
} satisfies Record<keyof FarmSettings, readonly string[]>;
const scalar = (value: unknown): value is ReviewValue =>
	value === null ||
	typeof value === "string" ||
	typeof value === "boolean" ||
	(typeof value === "number" && Number.isFinite(value));

// Review can inspect opaque records, so check the owner shape before reading its ID.
function ownerIdentity(owner: unknown): string | undefined {
	return record(owner)
		? savedScalarId(owner["UniqueMultiplayerID"])
		: undefined;
}

/** Resolve serialized owner positions privately; no raw owner/field data enters the view. */
function ownerPaths(document: SaveDocument): Map<string, string> {
	const owners = farmers(document);
	const paths = new Map<string, string>();
	const duplicates = new Set<string>();
	for (const [index, owner] of owners.entries()) {
		const key = ownerIdentity(owner);
		if (key === undefined) continue;
		if (paths.has(key)) duplicates.add(key);
		paths.set(
			key,
			index === 0 ? "/SaveGame/player" : `/SaveGame/farmhands/${index - 1}`,
		);
	}
	for (const id of duplicates) paths.delete(id);
	return paths;
}

/** Describe actual donated requirements without leaking saved item IDs as the main vocabulary. */
function donationLabel(
	item: CommunityRequirementView,
	catalog?: ItemMetadata,
): string {
	if (item.currency) return `${item.quantity.toLocaleString()}g`;
	const name = /^-\d+$/.test(item.itemId)
		? `Any item in category ${item.itemId}`
		: (resolveItemMetadata(
				{
					itemId: item.itemId,
					$type: savedTypeId("Object"),
				},
				catalog,
			)?.name ?? `Item ${item.itemId}`);
	const quality =
		item.quality !== 0
			? ` (${inventoryQualities.find((row) => row.value === item.quality)?.label ?? `quality ${item.quality}`})`
			: "";
	return `${item.quantity} × ${name}${quality}`;
}

const definitions = {
	farm: {
		label: "Farm settings",
		records: (document) => {
			const view = readFarmSettings(document);
			return [
				{
					key: "farm",
					farmFields,
					subject: "Farm",
					label: "Farm settings",
					fields: Object.fromEntries(
						Object.entries(farmLabels).map(([key, label]) => [
							label,
							// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.entries enumerates the complete typed farmLabels map; its keys are exactly FarmSettings fields.
							view[key as keyof FarmSettings],
						]),
					),
					paths: Object.fromEntries(
						Object.entries(farmLabels).map(([key, label]) => [
							label,
							// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The complete typed label and path maps share exactly the FarmSettings keys.
							farmPaths[key as keyof FarmSettings],
						]),
					),
				},
			];
		},
	},
	calendar: {
		label: "Date and weather",
		records: (document) => {
			// The existing calendar adapter owns saved enum/weather representations.
			const view = readCalendarView(document.SaveGame);
			return [
				{
					key: "calendar",
					calendar: view,
					subject: "Farm",
					label: "Date and weather",
					fields: {
						Date: formatDate(view.date),
						Today: weatherLabel(view.today),
						Tomorrow: weatherLabel(view.tomorrow),
					},
					paths: {
						Date: [
							"/SaveGame/year",
							"/SaveGame/currentSeason",
							"/SaveGame/dayOfMonth",
						],
						Today: [
							"/SaveGame/isRaining",
							"/SaveGame/isSnowing",
							"/SaveGame/isLightning",
							"/SaveGame/isDebrisWeather",
							"/SaveGame/isGreenRain",
						],
						Tomorrow: ["/SaveGame/weatherForTomorrow"],
					},
				},
			];
		},
	},
	character: {
		label: "Character",
		records: (document) => {
			const paths = ownerPaths(document);
			const owners = farmers(document);
			return readCharacters(document)
				.filter((owner) => owner.supported)
				.map((owner) => {
					const raw = owners.find(
						(candidate) => ownerIdentity(candidate) === owner.farmerId,
					);
					const path = paths.get(owner.farmerId);
					return {
						key: owner.farmerId,
						subject: owner.name,
						label: "Character",
						character: characterRecord(owner),
						fields: {
							Gold: typeof raw?.money === "number" ? raw.money : undefined,
							...Object.fromEntries(
								// Gold already claims the farmer's money path above. The
								// Current funds control edits that same value.
								owner.details.numbers
									.filter((field) => field.key !== "money")
									.map((field) => [field.label, field.value]),
							),
							...Object.fromEntries(
								owner.details.wallet.map((field) => [
									field.label,
									field.available ? field.value : undefined,
								]),
							),
							"Backpack slots": owner.details.backpackSize,
							"House level": owner.details.houseLevel,
							...Object.fromEntries(
								owner.skills.flatMap((skill) => [
									[`${skill.label} level`, skill.level],
									[`${skill.label} experience`, skill.xp],
								]),
							),
							Professions: owner.professions.supported
								? (nonemptyText(
										owner.professions.values
											.map(
												(id) =>
													professionDefinitions.find(
														(profession) => profession.id === id,
													)?.name ?? `Unknown profession ${id}`,
											)
											.join(", "),
									) ?? "None")
								: undefined,
							"Mastery experience": owner.mastery.xp,
							"Mastery levels spent": owner.mastery.spent,
						},
						paths:
							path != null && path !== ""
								? {
										Gold: [`${path}/money`],
										"Backpack slots": [`${path}/maxItems`],
										"House level": [`${path}/houseUpgradeLevel`],
									}
								: {},
					};
				});
		},
	},
	// The relationship catalog includes villagers absent from the save. Only
	// actual membership participates in added/removed relationship summaries.
	relationships: {
		label: "Relationships",
		records: (document, catalog) => [
			// A resident's saved address stays stable during editing. Claim only
			// explicit scalar leaves; linked dictionaries and opaque hats remain inspectable.
			...readChildren(document, catalog).map((child) => ({
				key: `child:${child.key}`,
				subject: child.home,
				children: { name: child.name, home: child.homeId, hat: child.hat },
				label: "Child",
				fields: {
					"Child name": child.name,
					Gender: child.gender,
					"Dark skin": child.darkSkinned,
					"Days old": child.daysOld,
					"Development stage": child.stage,
					Hat: child.hat.name,
				},
				paths: {
					"Child name": [`${child.key}/name`],
					Gender: [`${child.key}/gender`],
					"Dark skin": [`${child.key}/darkSkinned`],
					"Days old": [`${child.key}/daysOld`],
					"Development stage": [`${child.key}/age`],
				},
			})),
			...readRelationships(document)
				.filter((owner) => owner.supported)
				.flatMap((owner) => [
					...owner.relationships
						.filter((row) => row.present)
						.map((row) => ({
							key: JSON.stringify([owner.farmerId, row.name]),
							subject: owner.name,
							label: row.name,
							relationships: { name: row.name, farmer: owner.name },
							fields: {
								"Friendship points": row.points,
								"Gifts this week": row.gifts,
							},
						})),
					// Due dates are absolute facts. Do not include relative days here:
					// moving the calendar alone must not imply a pregnancy edit.
					...(owner.pregnancy.kind === "none"
						? []
						: [
								{
									key: JSON.stringify([
										owner.farmerId,
										"pregnancy",
										owner.pregnancy.targetKey,
									]),
									subject: owner.name,
									pregnancy: {
										farmer: owner.name,
										spouse: owner.pregnancy.spouse,
										villager: owner.pregnancy.kind === "villager",
										before: undefined,
										after: pregnancyState(owner.pregnancy),
										field: "couple" as const,
									},
									label: `Family planning with ${owner.pregnancy.spouse ?? "Other farmer"}`,
									fields: {
										"Expecting a baby": owner.pregnancy.expecting,
										"Baby due date": owner.pregnancy.dueDate ?? null,
									},
								},
							]),
				]),
		],
	},
	quests: {
		label: "Quest journal",
		records: (document) =>
			readQuestJournals(document)
				.filter((owner) => owner.supported)
				.flatMap((owner) =>
					owner.quests.map((quest) => ({
						key: JSON.stringify([owner.farmerId, quest.renderKey]),
						subject: owner.name,
						label: quest.title,
						// Preserve custom titles and missing-name flags for presentation.
						quest: {
							kind: "quest-edit" as const,
							title: quest.title,
							id: quest.id,
							untitled: quest.untitled,
							unknown: quest.unknown,
							unnamed: owner.unnamed,
						},
						fields: {
							Status: quest.completed ? "Reward waiting" : "Active",
							"Gold reward": quest.secret ? undefined : quest.reward,
							"Days left":
								quest.timed && !quest.completed ? quest.daysLeft : undefined,
						},
					})),
				),
	},
	// Catalog-only challenges are not saved offers or active orders.
	qi: {
		label: "Qi orders",
		records: (document) =>
			readQiOrders(document)
				.rows.filter((row) => row.state !== undefined || row.offered)
				.map((row) => ({
					key: row.key,
					qiOrderKey: row.key,
					qi: {
						key: row.key,
						name: row.name,
						state: row.state,
						offered: row.offered,
						dueDate: row.dueDate,
					},
					subject: "Farm",
					label: row.name,
					fields: {
						Status:
							row.state === "InProgress"
								? "Active"
								: row.state === "Complete"
									? "Reward waiting"
									: (row.state ?? "Board offer"),
						Offered: row.offered,
						Deadline: row.deadline,
					},
				})),
	},
	community: {
		label: "Community Center and Joja",
		records: (document, catalog) => {
			const view = readCommunity(document);
			return [
				{
					key: "route",
					subject: "Farm",
					label: "Restoration route",
					community: { type: "route" as const, membership: view.membership },
					fields: {
						Route:
							view.membership === undefined
								? undefined
								: view.membership
									? "Joja membership"
									: "Community Center",
						"Movie Theater": view.theater,
					},
				},
				...view.bundles
					.filter(
						(bundle) => bundle.supported || bundle.rewardIdentified === true,
					)
					.map((bundle) => ({
						key: bundle.key,
						subject: "Community Center",
						label: bundle.name,
						community: {
							type: "bundle" as const,
							name: bundle.name,
							// Keep only the fallback name with each saved item. Review
							// can retranslate donations without retaining the catalog.
							requirements: bundle.requirements.map((item) => ({
								...item,
								objectName: resolveItemMetadata(
									{ itemId: item.itemId, $type: savedTypeId("Object") },
									catalog,
								)?.name,
							})),
						},
						fields: {
							Completed: bundle.completed,
							"Donations needed": bundle.needed,
							Requirements: bundle.requirements
								.map((item) => donationLabel(item, catalog))
								.join(", "),
							"Reward available":
								bundle.rewardSupported || bundle.rewardIdentified === true
									? bundle.rewardAvailable
									: undefined,
							Donations:
								nonemptyText(
									bundle.requirements
										.filter((item) => item.submitted)
										.map((item) => donationLabel(item, catalog))
										.join(", "),
								) ?? "None",
						},
					})),
				...view.rooms.map((room) => ({
					key: `room:${room.id}`,
					subject: "Farm",
					label: room.name,
					community: { type: "room" as const, room: room.id },
					fields: { Restored: room.restored },
				})),
			];
		},
	},
	pets: {
		label: "Pets",
		records: (document) => {
			// Claim only editable leaves. Bowl, mail and unknown pet data
			// must remain visible as raw changes if another operation touches them.
			const graph = inspectPets(document);
			return readPets(document)
				.filter((pet) => pet.supported)
				.map((pet) => {
					const path = graph.pets.find((row) => row.id === pet.id)?.path;
					return {
						key: pet.key,
						subject: "Pet",
						pet: { name: pet.nameEditable ? pet.name : undefined },
						label: pet.name,
						fields: {
							Name: pet.nameEditable ? pet.name : undefined,
							Friendship: pet.friendship,
							Type:
								pet.appearance.value != null && pet.appearance.value !== ""
									? pet.type
									: undefined,
							Breed:
								pet.appearance.value != null && pet.appearance.value !== ""
									? pet.breed
									: undefined,
						},
						paths:
							path != null && path !== ""
								? {
										Name: [`${path}/name`],
										Friendship: [`${path}/friendshipTowardFarmer`],
										Type: [`${path}/petType`],
										Breed: [`${path}/whichBreed`],
									}
								: undefined,
					};
				});
		},
	},
	buildings: {
		label: "Buildings and animals",
		records: (document) => {
			const view = readBuildings(document);
			return [
				...view.buildings.map((building) => ({
					key: building.id,
					subject: building.location,
					label: building.name,
					building: {
						kind: "building" as const,
						name: building.name,
						nameMissing: building.nameMissing,
						location: building.location,
					},
					fields: {
						Building: building.name,
						Capacity: building.capacity,
						Repaired: building.repaired,
					},
				})),
				...[
					...view.buildings.flatMap((building) => building.animals),
					...view.unhoused,
				].map((animal) => ({
					key: `animal:${animal.id}`,
					subject: animal.location,
					label: animal.name,
					building: {
						kind: "animal" as const,
						name: animal.name,
						nameFallback: animal.nameFallback,
						type: animal.type,
						typeMissing: animal.typeMissing,
						location: animal.location,
					},
					fields: {
						Name: animal.name,
						Type: animal.type,
						"Days owned": animal.daysOwned,
						Friendship: animal.friendship,
						Happiness: animal.happiness,
						Fullness: animal.fullness,
						Gender: animal.gender,
						Reproduction: animal.reproduction,
						"Golden Animal Cracker": animal.cracker,
					},
				})),
			];
		},
	},
	farmhands: {
		label: "Farmhands",
		records: (document) =>
			readFarmerRoster(document).players.map((player) => ({
				key: player.farmerId,
				subject: player.name,
				label: "Farm role",
				farmerHost: player.host,
				fields: { Role: player.host ? "Host" : "Farmhand", Home: player.home },
			})),
	},
	progress: { label: "Progress", records: progressRecords },
	// Known recipe membership is distinct from the complete editor catalog.
	recipes: {
		label: "Recipes",
		records: (document) =>
			readRecipes(document)
				.filter((owner) => owner.supported)
				.flatMap((owner) =>
					(["cooking", "crafting"] as const).flatMap((kind) =>
						owner[kind].flatMap((row): ReviewRecord[] => {
							const records: ReviewRecord[] = [];
							const common = { subject: owner.name, label: row.name };
							// Presence represents knowledge. Cooking production can survive
							// forgetting a recipe, so it must have its own comparison key.
							if (row.known)
								records.push({
									...common,
									key: JSON.stringify([owner.farmerId, kind, row.name]),
									recipe: { kind, name: row.name, field: "knowledge" },
									fields: {
										Kind:
											kind === "cooking" ? "Cooking recipe" : "Crafting recipe",
									},
								});
							// An omitted cooking entry differs from an explicitly saved zero.
							// Unknown crafting entries may exist on only one side.
							if (row.countSupported || (kind === "crafting" && !row.known))
								records.push({
									...common,
									key: JSON.stringify([
										owner.farmerId,
										kind,
										row.name,
										"count",
									]),
									recipe: { kind, name: row.name, field: "count" },
									fields: {
										Count:
											kind === "cooking" && !row.hasCookedEntry
												? null
												: row.count,
									},
								});
							return records;
						}),
					),
				),
	},
	events: {
		label: "Events",
		records: (document) =>
			readEvents(document)
				.filter((owner) => owner.supported)
				.flatMap((owner) =>
					owner.seen.map((event) => ({
						key: JSON.stringify([owner.farmerId, event.id]),
						subject: owner.name,
						eventId: event.id,
						label: VanillaEventsById.get(event.id)?.name ?? `Event ${event.id}`,
						fields: { Status: "Seen" },
					})),
				),
	},
	appearance: {
		label: "Appearance",
		records: (document) => {
			const paths = ownerPaths(document);
			return readAppearances(document)
				.filter((owner) => owner.supported)
				.map((owner) => {
					const path = paths.get(owner.farmerId);
					return {
						key: owner.farmerId,
						subject: owner.name,
						label: "Appearance",
						appearanceFields: appearanceReviewFields(owner),
						fields: {
							Name: owner.texts.name.value,
							"Favorite thing": owner.texts.favorite.value,
							Gender: owner.gender.value,
							...Object.fromEntries(
								// Review describes the stored ID without asking for picker data.
								owner.numbers.map((field) => [
									field.key === "hair" ? "Hairstyle ID" : field.label,
									field.value,
								]),
							),
							...Object.fromEntries(
								owner.colors.map((field) => [field.label, field.value]),
							),
						},
						paths:
							path != null && path !== ""
								? {
										Name: [`${path}/name`],
										"Favorite thing": [`${path}/favoriteThing`],
										Gender: [`${path}/gender`],
									}
								: {},
					};
				});
		},
	},
} satisfies Record<
	Exclude<ReviewFeature, "inventory" | "locations">,
	FeatureDefinition
>;

/** Decode complete pointer segments before matching; slash escapes and index prefixes are distinct. */
export function isReviewPathCovered(
	path: string,
	coveredPaths: readonly string[],
): boolean {
	const segments = decodeReviewPointer(path);
	return coveredPaths.some((candidate) => {
		const prefix = decodeReviewPointer(candidate);
		return (
			prefix.length > 0 &&
			prefix.length <= segments.length &&
			prefix.every((part, index) => part === segments[index])
		);
	});
}
function decodeReviewPointer(path: string): string[] {
	return path === "" || !path.startsWith("/")
		? []
		: path
				.slice(1)
				.split("/")
				.map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
}
function rawAt(document: SaveDocument, path: string): unknown {
	let value: unknown = document;
	for (const segment of decodeReviewPointer(path)) {
		if (Array.isArray(value)) value = value[Number(segment)];
		else if (record(value) && Object.hasOwn(value, segment))
			value = value[segment];
		else return;
	}
	return value;
}
// Calendar uses fixed field keys. Carry the same pair of snapshots used for
// the comparison instead of parsing a formatted English date or weather name.
function calendarPair(a: ReviewRecord, b: ReviewRecord, key: string) {
	if (!a.calendar || !b.calendar) return {};
	if (key === "Date")
		return {
			calendar: {
				field: "date",
				before: a.calendar.date,
				after: b.calendar.date,
			},
		} as const;
	if (key === "Today" || key === "Tomorrow") {
		const field = key === "Today" ? "today" : "tomorrow";
		return {
			calendar: { field, before: a.calendar[field], after: b.calendar[field] },
		} as const;
	}
	return {};
}

/** Only changed domain fields claim their explicit scalar leaves. No opaque child is inferred away. */
function compareRecords(
	before: readonly ReviewRecord[],
	after: readonly ReviewRecord[],
	state: HistoryState,
): FeatureProjection {
	const changes: ReviewChange[] = [],
		coveredPaths: string[] = [];
	const old = new Map(before.map((row) => [row.key, row]));
	const next = new Map(after.map((row) => [row.key, row]));
	// Duplicate domain identities cannot establish a before/after pairing safely.
	const duplicates = new Set<string>();
	for (const rows of [before, after]) {
		const seen = new Set<string>();
		for (const row of rows) {
			if (seen.has(row.key)) duplicates.add(row.key);
			seen.add(row.key);
		}
	}
	for (const key of new Set([...old.keys(), ...next.keys()])) {
		if (duplicates.has(key)) continue;
		const a = old.get(key),
			b = next.get(key),
			target = b ?? a;
		if (!target) continue;
		if (!a || !b) {
			changes.push({
				_tag: b ? "EntityAdded" : "EntityRemoved",
				subject: target.subject,
				// A removed record supplies its own identity even after its slot is gone.
				...(target.appearanceFields && { appearance: true as const }),
				...(target.quest && { quest: target.quest }),
				...(target.qi && { qi: { before: a?.qi, after: b?.qi } }),
				...(target.building && { building: target.building }),
				...(target.children && { children: target.children }),
				...(target.relationships && { relationships: target.relationships }),
				// A removed couple contributes the original state only.
				...(target.pregnancy && {
					pregnancy: b
						? target.pregnancy
						: {
								...target.pregnancy,
								before: target.pregnancy.after,
								after: undefined,
							},
				}),
				...(target.progress && { progress: target.progress }),
				...(target.recipe && { recipe: target.recipe }),
				...(target.community && { community: target.community }),
				...(target.pet && { pet: target.pet }),
				...(target.eventId !== undefined && { eventId: target.eventId }),
				...(target.farmerHost !== undefined && {
					farmerHost: target.farmerHost,
				}),
				label: target.label,
				...(target.qiOrderKey === undefined
					? {}
					: { qiOrder: { key: target.qiOrderKey } }),
				value:
					target.recipe?.field === "count"
						? (target.fields["Count"] ?? 0)
						: (target.fields["Status"] ??
							target.fields["Kind"] ??
							target.label),
			});
			continue;
		}
		for (const label of new Set([
			...Object.keys(a.fields),
			...Object.keys(b.fields),
		])) {
			const previous = a.fields[label] ?? null,
				current = b.fields[label] ?? null;
			if (previous === current) continue;
			// Preserve raw profession IDs for locale-specific comparisons.
			// Resolve the changed field only after pairing the same farmer.
			const appearance = b.appearanceFields?.[label];
			const farmField = b.farmFields?.get(label);
			changes.push({
				_tag: "FieldChanged",
				...calendarPair(a, b, label),
				// Status, offers and deadlines come from the two compared saves.
				// Presentation must not depend on which notice is currently open.
				...(a.qi &&
					b.qi && { qi: { before: a.qi, after: b.qi, field: label } }),
				...(b.quest &&
					(label === "Status" ||
						label === "Gold reward" ||
						label === "Days left") && { quest: { ...b.quest, field: label } }),
				...(b.building && { building: buildingField(b.building, label) }),
				// Pair display facts from both revisions so hat and due-date
				// comparisons never depend on the latest selected family.
				...(a.children &&
					b.children && {
						children: {
							...b.children,
							field: label,
							previousHat: a.children.hat,
						},
					}),
				...(b.relationships &&
					(label === "Friendship points" || label === "Gifts this week") && {
						relationships: { ...b.relationships, field: label },
					}),
				...(a.pregnancy &&
					b.pregnancy && {
						pregnancy: {
							...b.pregnancy,
							before: a.pregnancy.after,
							field: label === "Baby due date" ? "date" : "expecting",
						},
					}),
				...(b.progress && { progress: b.progress }),
				...(b.recipe && { recipe: b.recipe }),
				...(a.community &&
					b.community && {
						community: {
							field: label,
							before: a.community,
							after: b.community,
						},
					}),
				...(appearance !== undefined && { appearance }),
				...(farmField !== undefined && { farmField }),
				...(b.character &&
					a.character && {
						character: {
							field: b.character.fields[label] ?? label,
							// Only profession rows need the underlying IDs.
							...(label === "Professions" && {
								before: a.character.professions,
								after: b.character.professions,
							}),
						},
					}),
				// Pair on the stable record key. Only the field being compared
				// determines how to display its original and current values.
				...(b.pet &&
					(label === "Name" ||
						label === "Friendship" ||
						label === "Type" ||
						label === "Breed") && { pet: { ...b.pet, field: label } }),
				...(b.farmerHost !== undefined &&
					a.farmerHost !== undefined &&
					(label === "Role" || label === "Home") && {
						farmerField: label,
						...(label === "Role" && {
							farmerRole: { before: a.farmerHost, after: b.farmerHost },
						}),
					}),
				subject: b.subject,
				label:
					b.label === "Farm settings" ||
					b.label === "Character" ||
					b.label === "Appearance" ||
					b.label === "Date and weather"
						? label
						: `${b.label} · ${label}`,
				...(b.qiOrderKey === undefined
					? {}
					: { qiOrder: { key: b.qiOrderKey, field: label } }),
				before: previous,
				after: current,
			});
			for (const path of new Set([
				...(a.paths?.[label] ?? []),
				...(b.paths?.[label] ?? []),
			])) {
				const rawBefore = rawAt(state.baseline, path),
					rawAfter = rawAt(state.document, path);
				if (
					(rawBefore === undefined || scalar(rawBefore)) &&
					(rawAfter === undefined || scalar(rawAfter))
				)
					coveredPaths.push(path);
			}
		}
	}
	return { changes, coveredPaths };
}

/** Compare the imported and committed save to produce detached review data.
 * An optional catalog enriches item labels and presentation on both sides
 * of the comparison. Without it, review uses saved labels and ID fallbacks.
 */
export function projectReview(
	state: HistoryState,
	catalog?: ItemMetadata,
): ReviewView {
	if (!(state.net.length > 0))
		return { revision: state.revision, groups: [], otherChanges: [] };
	const inventory = projectInventoryReview(state, catalog);
	const projections = Object.fromEntries(
		Object.entries(definitions).map(([feature, definition]) => [
			feature,
			compareRecords(
				definition.records(state.baseline, catalog),
				definition.records(state.document, catalog),
				state,
			),
		]),
	);
	const coveredPaths = [
		...inventory.coveredPaths,
		...Object.values(projections).flatMap(
			(projection) => projection.coveredPaths,
		),
	];
	const groups = reviewFeatures.flatMap<ReviewGroup>((feature) => {
		if (feature === "locations") {
			// Skip the farm scan for edits outside locations. A coalesced
			// ancestor patch can still contain a complete map replacement.
			if (
				!state.net.some(
					({ path }) =>
						path === "" ||
						path === "/SaveGame" ||
						path === "/SaveGame/locations" ||
						path.startsWith("/SaveGame/locations/"),
				)
			)
				return [];
			const changes = compareMap(state.baseline, state.document, catalog);
			return changes.length > 0
				? [{ feature, label: "Farm map", changes }]
				: [];
		}
		const projection =
			feature === "inventory" ? inventory : projections[feature];
		if (!projection || projection.changes.length === 0) return [];
		return [
			{
				feature,
				label:
					feature === "inventory" ? "Inventory" : definitions[feature].label,
				changes: projection.changes,
			},
		];
	});
	// A coalesced parent patch is retained unless a projector explicitly accounts
	// for that whole object. Descendant coverage cannot hide unknown siblings.
	const otherChanges = state.net.filter(
		(patch) => !isReviewPathCovered(patch.path, coveredPaths),
	);
	return {
		revision: state.revision,
		groups,
		otherChanges: structuredClone(otherChanges),
	};
}
