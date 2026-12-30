import { Effect, Result } from "effect";

import type {
	Value as SavedGame,
	T_StardewValley_Farmer,
} from "../../../../generated/save-format/save.ts";
import type { CalendarEdit } from "../calendar/calendar-document.ts";
import { farmers } from "../farmers/saved-farmers.ts";
import type { InventoryLocation } from "../inventory/equipment.ts";
import type { InventorySlotRequest } from "../inventory/inventory-lifecycle.ts";
import type { InventoryMoveRequest } from "../inventory/inventory-movement.ts";
import {
	applyInventoryMutation,
	type InventoryIdentityState,
	isInventoryMutation,
} from "../inventory/inventory-transition.ts";
import type { SavedItem } from "../inventory/inventory-values.ts";
import {
	type IndoorItemConstruction,
	itemConstructionResource,
} from "../inventory/item-construction.svelte.ts";
import {
	applyFarmBuildingPlacement,
	buildingPlacementNeedsDefaults,
	type PlaceFarmBuilding,
} from "../locations/building-move.ts";
import { farmMapRulesResource } from "../locations/farm-map-rules.ts";
import {
	type FarmSeedCatalog,
	farmSeedsResource,
} from "../locations/farm-seeds.ts";
import {
	applyFarmFlooringPlacement,
	type PlaceFarmFlooring,
} from "../locations/flooring.ts";
import {
	applyFarmFurniture,
	type PlaceFarmFurniture,
} from "../locations/furniture-placement.ts";
import {
	applyFarmGroupEdit,
	type EditFarmGroup,
} from "../locations/group-move.ts";
import {
	farmMapForSavedFarm,
	type FarmMapRules,
} from "../locations/map-rules.ts";
import {
	applyFarmObjectPlacement,
	type PlaceFarmObjects,
} from "../locations/object-placement.ts";
import {
	applyFarmRemoval,
	type RemoveFarmObstacles,
} from "../locations/removal.ts";
import { applyFarmSoilEdit, type EditFarmSoil } from "../locations/soil.ts";
import { MutationError } from "./mutation-error.ts";
import { record, samePlainData, savedScalarId } from "./plain-data.ts";
import type { ReviewMetadata } from "./transaction-annotations.ts";

export { MutationError } from "./mutation-error.ts";

// Authored records have no extension payload. Removing the generated extension
// index here lets constructors catch misspelled fields without restricting imports.
export type KnownFields<T> = {
	[
		K in keyof T as string extends K ? never : number extends K ? never : K
	]: T[K];
};
// The generated model owns saved fields, including optional fields and opaque
// subclasses. Only the host envelope is refined by SaveCodec on import; cabin
// placeholders and farmhands need not have a complete playable inventory.
export type {
	T_StardewValley_Item as Item,
	T_StardewValley_GameLocation as Location,
} from "../../../../generated/save-format/save.ts";

export type Farmer = T_StardewValley_Farmer;
export type HostFarmer = Farmer & {
	name: string;
	farmName: string;
	money: number;
	UniqueMultiplayerID: bigint;
	items: NonNullable<Farmer["items"]>;
};
/** A decoded cabin placeholder becomes eligible for the host slot only when
 * it carries the same required fields checked by the import envelope. */
export function isHostFarmer(farmer: Farmer): farmer is HostFarmer {
	return (
		typeof farmer.name === "string" &&
		typeof farmer.farmName === "string" &&
		typeof farmer.money === "number" &&
		Number.isFinite(farmer.money) &&
		typeof farmer.UniqueMultiplayerID === "bigint" &&
		Array.isArray(farmer.items)
	);
}
export type EditorGame = SavedGame & {
	player: HostFarmer;
	farmhands: NonNullable<SavedGame["farmhands"]>;
};
export interface SaveDocument {
	SaveGame: EditorGame;
}
/** Positional/core actions ready for the operation adapter; handle requests resolve in the queue first. */
export type ResolvedMutation =
	| {
			type: "equipment-swap";
			ownerId: string;
			slot: InventoryLocation;
			toOwnerId: string;
			toSlot: InventoryLocation;
	  }
	| {
			type: "item-swap";
			ownerId: string;
			slot: number;
			toOwnerId: string;
			toSlot: number;
	  }
	| CalendarEdit
	| EditFarmGroup
	| RemoveFarmObstacles
	| PlaceFarmFlooring
	| EditFarmSoil
	| PlaceFarmObjects
	| PlaceFarmFurniture
	| PlaceFarmBuilding
	| { type: "bundle-complete"; bundleId: 13 }
	| { type: "item-place"; ownerId: string; slot: number; item: SavedItem }
	| {
			type: "item-remove";
			ownerId: string;
			slot: number;
			entityId?: string | undefined;
	  }
	| {
			type: "item-move";
			ownerId: string;
			slot: number;
			entityId?: string | undefined;
			toOwnerId: string;
			toSlot: number;
	  }
	| { type: "money"; farmerId: string; value: number }
	| {
			type: "item-stack";
			ownerId: string;
			slot: number;
			itemId: string;
			/** Session-owned identity; resolved by the history session before applying. */
			entityId?: string | undefined;
			value: number;
	  }
	| { type: "inventory-organize"; ownerId: string }
	| {
			type: "inventory-transfer";
			ownerId: string;
			sources: readonly { ownerId: string; entityId: string }[];
	  }
	| { type: "chest-type"; ownerId: string; itemId: string }
	| { type: "farm-name"; value: string }
	| { type: "reorder"; ownerId: string; order: readonly number[] };
/** Public execution inputs include instance handles whose positions may change before the queue runs. */
export type MutationRequest =
	| ResolvedMutation
	| InventorySlotRequest
	| InventoryMoveRequest;
export interface Change {
	path: string;
	before: unknown;
	after: unknown;
}
/** Staged operation metadata. Preparation creates it; publication may still fail or be cancelled. */
export interface OperationChange {
	intent: ResolvedMutation;
	description?: NonNullable<ReviewMetadata["description"]>;
	label: string;
	review: "standalone" | "compact";
	changes: Change[];
}
/** Detached operation state used during preparation and by comparison executors; not proof of commit. */
export interface SessionState {
	document: SaveDocument;
	history: OperationChange[];
	/** Operation-owned state, carried alongside XML and never exported into it. */
	domainState?: DomainState | undefined;
	/** Paired inventory records/handles are staged by one transition owner. */
	inventory?: InventoryIdentityState | undefined;
}
export type DomainValue =
	| null
	| boolean
	| number
	| bigint
	| string
	| DomainValue[]
	| { [key: string]: DomainValue };
export type DomainState = Record<string, DomainValue>;
export { farmers, emptySlot } from "../farmers/saved-farmers.ts";

/** Prepare expected rejections as values; unexpected exceptions remain defects
 * when this planner is lifted into the Effect operation boundary. */
export function applyResult(
	document: SaveDocument,
	mutation: ResolvedMutation,
	inventory?: InventoryIdentityState,
	map?: FarmMapRules,
	construction?: IndoorItemConstruction,
	seeds?: FarmSeedCatalog,
): Result.Result<
	{
		label: string;
		review: OperationChange["review"];
		description?: NonNullable<ReviewMetadata["description"]>;
		inventory?: InventoryIdentityState | undefined;
	},
	MutationError
> {
	if (
		mutation.type === "farm-group-move" ||
		mutation.type === "farm-group-copy"
	)
		return applyFarmGroupEdit(document, mutation, inventory, map);
	if (mutation.type === "farm-obstacles-remove")
		return applyFarmRemoval(document, mutation, inventory);
	if (
		mutation.type === "farm-fences-place" ||
		mutation.type === "farm-objects-place"
	)
		return applyFarmObjectPlacement(document, mutation, inventory, map);
	if (mutation.type === "farm-building-place")
		return applyFarmBuildingPlacement(document, mutation, map, construction);
	if (mutation.type === "farm-furniture-place")
		return applyFarmFurniture(document, mutation, map);
	if (mutation.type === "farm-soil-edit")
		return applyFarmSoilEdit(document, mutation, map, seeds);
	if (mutation.type === "farm-flooring-place")
		return applyFarmFlooringPlacement(document, mutation, map);
	if (isInventoryMutation(mutation))
		return applyInventoryMutation(document, mutation, inventory);
	if (mutation.type === "bundle-complete")
		return Result.fail(
			new MutationError("Bundle operations require the bundle domain adapter"),
		);
	if (mutation.type === "calendar-date" || mutation.type === "calendar-weather")
		return Result.fail(
			new MutationError(
				"Calendar operations require the calendar domain adapter",
			),
		);
	if (mutation.type === "farm-name") {
		if (typeof mutation.value !== "string" || !(mutation.value.trim() !== ""))
			return Result.fail(new MutationError("Farm name is empty"));
		for (const farmer of farmers(document)) farmer.farmName = mutation.value;
		return Result.succeed({
			// Legacy commands keep the same display facts as the settings panel.
			description: { kind: "farm-edit", change: { name: mutation.value } },
			label: `Rename farm to ${mutation.value}`,
			review: "standalone",
		});
	}
	// Owner identity is checked without coercing opaque imported identifiers.
	const matches = farmers(document).filter((farmer) => {
		const id = savedScalarId(farmer.UniqueMultiplayerID);
		return id !== undefined && id === mutation.farmerId;
	});
	const farmer = matches[0];
	if (!farmer || matches.length !== 1)
		return Result.fail(
			new MutationError("Farmer ID must resolve exactly once"),
		);
	if (
		!Number.isInteger(mutation.value) ||
		mutation.value < 0 ||
		mutation.value > 2147483647
	)
		return Result.fail(new MutationError("Money must be a nonnegative int32"));
	farmer.money = mutation.value;
	return Result.succeed({
		// Preserve the name at the time of the edit, including a missing name.
		description: {
			kind: "character-edit",
			field: "money",
			value: mutation.value,
			...(typeof farmer.name === "string" && { farmer: farmer.name }),
		},
		label: `Set ${farmer.name}'s money`,
		review: "standalone",
	});
}

/** Synchronous compatibility for the retained plain comparison executor only.
 * Application commands use prepareEffect and never bridge thrown validation. */
export function apply(document: SaveDocument, mutation: ResolvedMutation) {
	return Result.getOrThrow(applyResult(document, mutation));
}

// Discovery implementation, not a complete semantic diff engine. Arrays are deliberately
// recorded as complete values so a reorder never loses unknown or hidden entries.
export function diff(before: unknown, after: unknown, path = ""): Change[] {
	if (samePlainData(before, after)) return [];
	if (record(before) && record(after)) {
		const left = before;
		const right = after;
		return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap(
			(key) =>
				diff(
					left[key],
					right[key],
					`${path}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`,
				),
		);
	}
	return [
		{ path, before: structuredClone(before), after: structuredClone(after) },
	];
}

// Both executors use precisely the same draft/commit protocol. Effect does not
// itself roll back ordinary JavaScript writes.
/** Stage record and identity changes together without publishing partial state. */
export function prepareResult(
	state: SessionState,
	input: ResolvedMutation,
	inspect: (draft: SaveDocument) => void = () => {},
	map?: FarmMapRules,
	construction?: IndoorItemConstruction,
	seeds?: FarmSeedCatalog,
): Result.Result<SessionState, MutationError> {
	const mutation = structuredClone(input);
	const draft = structuredClone(state.document);
	const inventory = state.inventory
		? structuredClone(state.inventory)
		: undefined;
	const result = applyResult(
		draft,
		mutation,
		inventory,
		map,
		construction,
		seeds,
	);
	if (Result.isFailure(result)) return Result.fail(result.failure);
	inspect(draft); // Trusted comparison fault injection runs before publication.
	const { inventory: preparedInventory, ...presentation } = result.success;
	const changes = diff(state.document, draft);
	// Equal serialized records can still represent a permutation of item handles.
	// Preserve that prepared transition instead of silently dropping its identities.
	if (
		changes.length === 0 &&
		JSON.stringify(preparedInventory ?? state.inventory) ===
			JSON.stringify(state.inventory)
	)
		return Result.succeed(state);
	return Result.succeed({
		...state,
		document: draft,
		...(preparedInventory ? { inventory: preparedInventory } : {}),
		history: [...state.history, { intent: mutation, ...presentation, changes }],
	});
}

/** The production action path shares the typed failure/defect policy of programs. */
export const prepareEffect = Effect.fn("Editor.prepareAction")(function* (
	state: SessionState,
	input: ResolvedMutation,
	map?: FarmMapRules,
) {
	// Only placements with built-in items need the constructor. Resolve it
	// before drafting any world changes, then revalidate footprint and save.
	const construction =
		input.type === "farm-building-place" &&
		buildingPlacementNeedsDefaults(input.buildingType)
			? yield* itemConstructionResource.loadIndoorItems.pipe(
					Effect.mapError(
						(cause) =>
							new MutationError(
								"Could not load building item defaults.",
								cause,
							),
					),
				)
			: undefined;
	// Select rules from the current transaction snapshot. Removal follows
	// saved records only, and unrelated commands never start the map request.
	const name =
		map === undefined &&
		"locationIndex" in input &&
		input.type !== "farm-obstacles-remove"
			? farmMapForSavedFarm(state.document, input.locationIndex)
			: undefined;
	// Every farm tool may need the saved layout, but a direct plant command
	// also needs crop data. Start both requests together before drafting.
	const loadRules =
		name === undefined
			? Effect.succeed(map)
			: farmMapRulesResource
					.load(name)
					.pipe(
						Effect.mapError(
							(cause) =>
								new MutationError("Could not load farm map rules.", cause),
						),
					);
	if (input.type === "farm-soil-edit" && input.action === "plant") {
		const [rules, seeds] = yield* Effect.all(
			[
				loadRules,
				farmSeedsResource.load.pipe(
					Effect.mapError(
						(cause) => new MutationError("Could not load farm seeds.", cause),
					),
				),
			],
			{ concurrency: 2 },
		);
		return yield* Effect.fromResult(
			prepareResult(state, input, undefined, rules, construction, seeds),
		);
	}

	const rules = yield* loadRules;
	return yield* Effect.fromResult(
		prepareResult(state, input, undefined, rules, construction),
	);
});

/** Historical plain-executor adapter; it intentionally retains synchronous throws. */
export function prepare(
	state: SessionState,
	input: ResolvedMutation,
	inspect: (draft: SaveDocument) => void = () => {},
): SessionState {
	return Result.getOrThrow(prepareResult(state, input, inspect));
}
