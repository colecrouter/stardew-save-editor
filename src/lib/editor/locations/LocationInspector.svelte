<script lang="ts">
	import { Result } from "effect";
	import { useAtomValue } from "effect-atom-svelte";
	import { tick } from "svelte";
	import { SvelteMap } from "svelte/reactivity";

	import { asset } from "$app/paths";
	import { getResources } from "$lib/editor/resources.svelte.ts";
	import { readBuildingSprite } from "$lib/ui/art/building-sprite.ts";
	import { buildingSpritesResource } from "$lib/ui/art/building-sprites.ts";
	import { uiAtlases } from "$lib/ui/art/uiAssets.ts";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import { restrictionLabel } from "../inventory/i18n/index.ts";
	import { itemConstructionResource } from "../inventory/item-construction.svelte.ts";
	import ItemMetadataStatus from "../inventory/ItemMetadataStatus.svelte";
	import type { EditorModel } from "../session/editor-model.ts";
	import { storageOwnerName } from "../storage/i18n/labels.svelte.ts";
	import StoragePanel from "../storage/StoragePanel.svelte";
	import ConfirmAction from "../workspace/ConfirmAction.svelte";
	import {
		buildingPlacementNeedsDefaults,
		farmBuildingChoices,
		previewFarmBuilding,
	} from "./building-move.ts";
	import { type FarmSeedChoice, farmSeedsResource } from "./farm-seeds.ts";
	import {
		type FlooringFillMode,
		flooringMaterialChoices,
		flooringMaterials,
		flooringSourceChoices,
		floorSwatchesResource,
		placementPatternTiles,
		planFlooringPlacement,
	} from "./flooring.ts";
	import {
		farmFurnitureChoices,
		farmFurnitureFrame,
		previewFarmFurniture,
	} from "./furniture-placement.ts";
	import {
		type FarmGroupOperation,
		type FarmMoveMember,
		previewFarmGroupMove,
		summarizeFarmGroupSelection,
	} from "./group-move.ts";
	import { discardWarning } from "./i18n/discard.svelte.ts";
	import {
		clumpLabel,
		inspectionItemLabel,
		inspectionLocationLabel,
		terrainLabel,
	} from "./i18n/inspection.svelte.ts";
	import {
		floorLabel,
		materialName,
		removalLabel,
		seedSeason,
		soilLabel,
		vegetationName,
	} from "./i18n/materials.svelte.ts";
	import {
		locationFailure as formatFailure,
		locationProblem as formatProblem,
	} from "./i18n/problems.svelte.ts";
	import { furnitureAtTile, objectMapTile } from "./inspection.ts";
	import type { LocationPanel, MapSelection, MapTile } from "./interaction.ts";
	import LocationMapViewport from "./LocationMapViewport.svelte";
	import LocationSpriteButton from "./LocationSpriteButton.svelte";
	import { MapLoadError } from "./map-load-error.ts";
	import type { LocationMap } from "./map.ts";
	import MapToolIcon from "./MapToolIcon.svelte";
	import {
		canReplaceFarmObject,
		farmObjectChoices,
		fenceChoices,
		isSmallFarmObject,
		planFarmObjectPlacement,
	} from "./object-placement.ts";
	import type { LocationProblem } from "./problems.ts";
	import {
		areaBetween,
		planFarmRemoval,
		type RemovalGroup,
		removalGroups,
		type TileArea,
	} from "./removal.ts";
	import {
		clumpFootprint,
		farmClumps,
		farmSeedsForSeason,
		isFruitTreeAction,
		planFarmSoilEdit,
		soilActions,
		vegetationChoices,
	} from "./soil.ts";
	import {
		clumpFrame,
		fenceFrame,
		fruitTreeFrames,
		springGrassFrames,
		wildTreeFrames,
		type WorldFrame,
	} from "./world-art.ts";

	const resources = getResources();
	const materials = $derived(await resources.materials);

	const { buildingLabel, buildingName } = $derived(
		await resources.buildingLabels,
	);

	const itemNames = $derived(await resources.itemNames);
	const locationNames = $derived(await resources.locationNames);

	// Optional atlas corners must not delay map interaction. Both previews
	// and the viewport keep their named fallbacks if artwork is unavailable.
	let floorSwatches = $state.raw(floorSwatchesResource.ready);
	$effect(() => {
		void floorSwatchesResource.promise.then(
			(value) => {
				floorSwatches = value;
			},
			() => {
				/* Keep the fallback artwork. */
			},
		);
	});

	let { model }: { model: EditorModel } = $props();
	const view = useAtomValue(() => model.atomBindings.view);
	const inspectorId = $props.id();
	const tileDetailsId = `${inspectorId}-tile`;
	let selectedId = $state("");
	const captions = $derived({
		/* @wc-context: Saved place selected in the map inspector */
		location: "Location",
		emptyLayout: /* @wc-include */ "empty layout ID",
	});
	let map = $state.raw<LocationMap>();
	// Keep the failure itself so a language change never restarts a map request.
	let mapFailure = $state.raw<unknown>();
	function mapErrorMessage(error: unknown) {
		if (error instanceof MapLoadError) {
			switch (error.reason) {
				case "layout":
					return "The published map does not match this farm preview.";
				case "drawing":
					return "Map drawing is unavailable.";
				case "tile":
					return "The map contains an unsupported tile.";
				case "asset":
					return `Map asset unavailable: ${error.filename}.`;
			}
		}
		return "Could not load the map.";
	}
	function locationProblem(reason: LocationProblem) {
		return formatProblem(reason, location, itemNames, buildingName);
	}
	function locationFailure(failure: { message: string }) {
		return formatFailure(failure, location, itemNames, buildingName);
	}
	let viewport = $state<ReturnType<typeof LocationMapViewport>>();
	let panel = $state.raw<LocationPanel>({ kind: "inspector" });
	// A transfer captures the selection and revision once. Only a pending
	// transfer has a fixed destination, and only a picker can hold a retry error.
	type TransferSource = {
		locationId: string;
		members: readonly FarmMoveMember[];
		operation: FarmGroupOperation;
		anchor: MapTile;
		revision: number;
	};
	type TransferInteraction =
		| { kind: "idle" }
		| (TransferSource & {
				kind: "picking";
				candidate: MapTile | null;
				error?: { message: string } | null;
		  })
		| (TransferSource & { kind: "applying"; candidate: MapTile });
	let transfer = $state.raw<TransferInteraction>({ kind: "idle" });
	const moving = $derived(transfer.kind === "applying");
	let areaPickerButton = $state<HTMLButtonElement>();
	let movePickerButton = $state<HTMLButtonElement>();
	let copyPickerButton = $state<HTMLButtonElement>();
	let tileDetails = $state<HTMLDivElement>();
	let backButton = $state<HTMLButtonElement>();

	// An explicit area and a normal tile tap both feed the same area commands.
	// Keep the tapped tile through revisions even if its inspected object is removed.
	let area = $state.raw<TileArea>();
	let singleTile = $state.raw<MapTile>();
	const areaScope = $derived(
		area ?? (singleTile && areaBetween(singleTile, singleTile)),
	);
	let firstCorner = $state.raw<MapTile>();
	let pickingArea = $state(false);
	const obstacleGroups = removalGroups.filter(
		(group) => group.id !== "flooring" && group.id !== "objects",
	);
	const removalCategories = $derived([
		{ id: "obstacles", label: "Obstacles" },
		{ id: "flooring", label: "Flooring" },
		{ id: "objects", label: "Objects" },
	] as const);
	let removalCategory =
		$state<(typeof removalCategories)[number]["id"]>("obstacles");
	// Enable all obstacle presets on a fresh location. Explicit toggles persist
	// when the user adjusts the area or switches between removal categories.
	const defaultObstacleGroups = obstacleGroups.map(({ id }) => id);
	let groups = $state<RemovalGroup[]>([...defaultObstacleGroups]);
	let areaTool = $state<"reclaim" | "place" | "ground">("reclaim");
	let chosenFromFloor = $state.raw<readonly string[]>();
	let chosenRemoveFloor = $state.raw<readonly string[]>();
	// Only one destination is active. The Place catalog and the Ground panel
	// keep their choices independently, so a catalog result cannot rewrite
	// the last selection made in Ground.
	type PlacementChoice =
		| { kind: "object"; id: string }
		| Exclude<PlacementEntry, { kind: "furniture" }>
		| (Extract<PlacementEntry, { kind: "furniture" }> & { rotation: number });
	let placementChoice = $state.raw<PlacementChoice>({ kind: "object", id: "" });
	const toFloor = $derived(
		placementChoice.kind === "flooring" ? placementChoice.id : "",
	);
	const placementObjectId = $derived(
		placementChoice.kind === "object" ? placementChoice.id : "",
	);
	const selectedPlacementObject = $derived(
		[...fenceChoices, ...farmObjectChoices].find(
			({ id }) => id === placementObjectId,
		),
	);
	// Keep the two categories' behavior independent. Object replacement
	// matches one source family and excludes empty slots from its preview.
	const objectPlaceModes = $derived([
		{ id: "empty", label: "Empty tiles" },
		{ id: "replace", label: "Replace only" },
	] as const);
	let objectPlaceMode = $state<"empty" | "replace">("empty");
	let replaceObjectId = $state("");
	// Keep the destination search in place while the placement controls change.
	let destinationObjectSearch = $state("");
	const catalogGround = $derived(
		areaTool === "place" && placementChoice.kind === "ground"
			? placementChoice
			: undefined,
	);
	const buildingChoice = $derived(
		placementChoice.kind === "building" ? placementChoice.name : undefined,
	);
	const selectedFurniture = $derived(
		placementChoice.kind === "furniture" ? placementChoice : undefined,
	);
	const groundActive = $derived(
		areaTool === "ground" || catalogGround !== undefined,
	);
	const replacingObjects = $derived(
		placementChoice.kind === "object" && objectPlaceMode === "replace",
	);

	// The palette mixes ordinary items, fences and big craftables. Match the
	// same item family as the placement command, even when names coincide.
	type ObjectChoice =
		| (typeof fenceChoices)[number]
		| (typeof farmObjectChoices)[number];
	function objectName(choice: ObjectChoice) {
		const small = "health" in choice || isSmallFarmObject(choice);
		return materialName(
			materials,
			small ? `(O)${choice.id}` : `(BC)${choice.id}`,
			choice.name,
		);
	}
	function seedName(seed: FarmSeedChoice) {
		return materialName(materials, `(O)${seed.id}`, seed.name);
	}

	const craftableAtlas = uiAtlases.craftables;
	const craftableSheet = asset(craftableAtlas.path);
	// Ordinary objects use the 16-pixel object sheet; big craftables
	// use double-height sprites with one tile of overhang.
	function farmObjectFrame(
		choice: (typeof farmObjectChoices)[number],
	): WorldFrame {
		const small = isSmallFarmObject(choice);
		const atlas = small ? uiAtlases.objects : craftableAtlas;
		const height = small ? 16 : 32;
		return {
			url: small ? asset(uiAtlases.objects.path) : craftableSheet,
			sourceX: (choice.spriteIndex * 16) % atlas.width,
			sourceY: Math.floor((choice.spriteIndex * 16) / atlas.width) * height,
			width: 16,
			height,
			offsetX: 0,
			offsetY: small ? 0 : -1,
		};
	}

	let placeMode = $state<"empty" | "overwrite" | "replace">("empty");
	const placeModes = $derived([
		{ id: "empty", label: "Empty tiles" },
		{ id: "overwrite", label: "Overwrite flooring" },
		{ id: "replace", label: "Replace only" },
	] as const);
	let fillMode = $state<FlooringFillMode>("area");
	const fillModes = $derived([
		{ id: "area", label: "Whole selection" },
		{ id: "perimeter", label: "Perimeter" },
	] as const);
	type AreaEditTool = "remove" | "ground" | "place";
	let pendingAreaEdit = $state<AreaEditTool | null>(null);
	const applyingAreaEdit = $derived(pendingAreaEdit !== null);
	const applyingRemoval = $derived(pendingAreaEdit === "remove");
	const applyingSoil = $derived(pendingAreaEdit === "ground");
	let groundTool = $state<(typeof soilActions)[number]>(soilActions[0]);
	// Keep the choice used by the preview. The command sends its ID and
	// resolves the actual crop against the shared catalog before writing.
	let groundSeed = $state.raw<FarmSeedChoice>();
	let grassStarterId = $state("");
	let wildTreeId = $state("");
	let fruitTreeId = $state("");
	let groundClumpId = $state("");
	// Both callers supply the same soil planner, but a catalog choice carries
	// its own ID and action. The Ground controls keep their own preferences.
	const soilTool = $derived(
		catalogGround
			? { id: catalogGround.action, label: catalogGround.label }
			: groundTool,
	);
	const selectedSeed = $derived(
		catalogGround?.action === "plant" ? catalogGround.seed : groundSeed,
	);
	const seedId = $derived(selectedSeed?.id ?? "");
	const clumpId = $derived(
		catalogGround?.action === "place-clump" ? catalogGround.id : groundClumpId,
	);
	const vegetationOptions = $derived(vegetationChoices(soilTool.id));
	const vegetationId = $derived(
		catalogGround?.id ??
			(soilTool.id === "plant-grass"
				? grassStarterId
				: isFruitTreeAction(soilTool.id)
					? fruitTreeId
					: wildTreeId),
	);
	// Build search from the same choices the placement commands already
	// accept. A result carries its operation so selecting it needs no
	// intermediate category or action choice.
	type PlacementEntry = { id: string; name: string } & (
		| { kind: "flooring" }
		| { kind: "building"; name: (typeof farmBuildingChoices)[number] }
		| { kind: "furniture"; choice: (typeof farmFurnitureChoices)[number] }
		| {
				kind: "ground";
				action: (typeof soilActions)[number]["id"];
				label: string;
				seed?: FarmSeedChoice;
		  }
	);
	const placementCatalog: PlacementEntry[] = [
		...farmBuildingChoices.map(
			(name) => ({ kind: "building", id: name, name }) as const,
		),
		...farmFurnitureChoices.map(
			(choice) =>
				({
					kind: "furniture",
					id: choice.id,
					name: choice.name,
					choice,
				}) as const,
		),
		...flooringMaterials.map(
			({ id, name }) => ({ kind: "flooring", id, name }) as const,
		),
		...soilActions.flatMap((action) => {
			const options =
				action.id === "place-clump" ? farmClumps : vegetationChoices(action.id);
			return (options ?? []).map(({ id, name }) => ({
				kind: "ground" as const,
				action: action.id,
				id,
				name,
				label: action.label,
			}));
		}),
	];
	// Match the placement action too so saplings and mature trees can be
	// found and selected independently in the same destination palette.
	function placementLabel(entry: PlacementEntry) {
		// Localize the palette independently of the IDs stored in the selected command.
		switch (entry.kind) {
			case "building":
				return buildingName(entry.name);
			case "flooring":
				return floorLabel(entry.id, entry.name);
			case "furniture":
				return materialName(materials, `(F)${entry.id}`, entry.name);
			case "ground": {
				const name =
					entry.action === "place-clump"
						? clumpLabel(entry.id)
						: entry.seed
							? seedName(entry.seed)
							: vegetationName(materials, entry.name);
				return `${name} · ${soilLabel(entry.action)}`;
			}
		}
	}

	function placementEntrySelected(entry: PlacementEntry) {
		return (
			placementChoice.kind === entry.kind &&
			placementChoice.id === entry.id &&
			(entry.kind !== "ground" ||
				(placementChoice.kind === "ground" &&
					placementChoice.action === entry.action))
		);
	}

	// Palette filtering can redraw the same building. Keep the promise identity
	// stable until the source request changes so thumbnails stay mounted.
	let thumbnailSource: typeof buildingSpritesResource.promise | undefined;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- The cache preserves promise identity without notifying the view.
	const buildingThumbnails = new Map<
		string,
		Promise<ReturnType<typeof readBuildingSprite>>
	>();
	function buildingThumbnail(name: string) {
		const source = buildingSpritesResource.promise;
		if (source !== thumbnailSource) {
			thumbnailSource = source;
			buildingThumbnails.clear();
		}
		const existing = buildingThumbnails.get(name);
		if (existing) return existing;
		const thumbnail = source.then((catalog) =>
			readBuildingSprite(catalog, name),
		);
		buildingThumbnails.set(name, thumbnail);
		return thumbnail;
	}
	function placementEntrySprite(entry: PlacementEntry) {
		if (entry.kind === "building") return undefined;

		if (entry.kind === "flooring") {
			const swatch = floorSwatches?.get(entry.id);
			return (
				swatch && {
					...swatch,
					url: asset("assets/farm-maps/Flooring.png"),
					width: 16,
					height: 16,
				}
			);
		}
		if (entry.kind === "furniture") {
			const frame = farmFurnitureFrame(entry.choice, 0);
			return {
				url: asset("assets/furniture.png"),
				x: frame.sourceX,
				y: frame.sourceY,
				width: frame.width,
				height: frame.height,
			};
		}
		if (entry.action === "plant") return entry.seed && seedSprite(entry.seed);
		if (entry.action === "place-clump") {
			const frame = clumpFrame(Number(entry.id), seedSheet);
			return {
				url: frame.url,
				x: frame.sourceX,
				y: frame.sourceY,
				width: frame.width,
				height: frame.height,
			};
		}

		const frame =
			entry.action === "plant-grass"
				? entry.id === "1"
					? springGrassFrames[0]
					: undefined
				: isFruitTreeAction(entry.action)
					? fruitTreeFrames(
							entry.id,
							undefined,
							entry.action === "place-fruit-tree" ? 4 : 0,
							false,
							false,
						).at(-1)
					: entry.action === "plant-tree-seed" || entry.action === "place-tree"
						? wildTreeFrames(
								entry.id,
								entry.action === "place-tree" ? 5 : 0,
								false,
								false,
							).at(-1)
						: undefined;
		return (
			frame && {
				url: frame.url,
				x: frame.sourceX,
				y: frame.sourceY,
				width: frame.width,
				height: frame.height,
			}
		);
	}

	function choosePlacement(entry: PlacementEntry) {
		placementChoice =
			entry.kind === "furniture" ? { ...entry, rotation: 0 } : entry;
	}

	function chooseObject(id: string) {
		if (
			![...fenceChoices, ...farmObjectChoices].some((choice) =>
				canReplaceFarmObject(choice.id, id),
			)
		)
			objectPlaceMode = "empty";
		if (placementObjectId !== id) replaceObjectId = "";
		placementChoice = { kind: "object", id };
	}

	const seedAtlas = uiAtlases.objects;
	const seedSheet = asset(seedAtlas.path);
	// Newer seed items use the eight-column Objects_2 sheet.
	const newerSeedSheet = asset("assets/Objects_2.png");

	// Both palettes use the same sprite coordinates for a given seed.
	function seedSprite(seed: FarmSeedChoice) {
		const newer = seed.sheet === "objects2";
		const width = newer ? 128 : seedAtlas.width;
		return {
			url: newer ? newerSeedSheet : seedSheet,
			x: (seed.sprite * 16) % width,
			y: Math.floor((seed.sprite * 16) / width) * 16,
			width: 16,
			height: 16,
		};
	}

	let selected = $state.raw<{
		location: NonNullable<typeof location>;
		target: MapSelection;
	}>();

	// Start on a mapped farm when possible, so opening Locations shows the
	// viewport without requiring a trip through the full location list.
	const locations = $derived(view.current?.locations ?? []);
	const location = $derived(
		locations.find((row) => row.id === selectedId) ??
			locations.find((row) => row.farmMap !== undefined) ??
			locations[0],
	);
	const farmMap = $derived(location?.farmMap);
	// Count only flooring inside the current selection, auto-selecting the
	// source when the player has exactly one supported material to choose from.
	const sourceChoices = $derived(
		areaScope === undefined || placeMode !== "replace" || !map
			? []
			: flooringSourceChoices(location?.terrain ?? [], areaScope, fillMode),
	);
	// Replace offers only source IDs on the selected footprint and pattern.
	// A hidden or stale source cannot drive a replacement preview.
	const objectSourceIds = $derived.by(() => {
		const destination = selectedPlacementObject?.id;
		if (
			!replacingObjects ||
			destination === undefined ||
			!map ||
			!areaScope ||
			pickingArea
		)
			return [];
		const tiles = new Set(
			placementPatternTiles(map, areaScope, fillMode).map(
				({ x, y }) => `${x},${y}`,
			),
		);
		return [
			...new Set(
				(location?.removalTargets ?? []).flatMap((target) =>
					target.collection === "objects" &&
					target.group === "objects" &&
					target.itemId !== undefined &&
					canReplaceFarmObject(target.itemId, destination) &&
					tiles.has(`${target.area.left},${target.area.top}`)
						? [target.itemId]
						: [],
				),
			),
		];
	});
	const validObjectReplacement = $derived(
		objectSourceIds.includes(replaceObjectId),
	);
	const supportsObjectReplacement = $derived(
		selectedPlacementObject &&
			[...fenceChoices, ...farmObjectChoices].some(({ id }) =>
				canReplaceFarmObject(id, selectedPlacementObject.id),
			),
	);
	const placementName = $derived(
		placementChoice.kind === "object"
			? selectedPlacementObject && objectName(selectedPlacementObject)
			: placementLabel(placementChoice),
	);

	// A sole material starts selected. An explicit empty choice stays empty,
	// so the player can also toggle that material off.
	function materialSelection(
		choices: readonly { id: string }[],
		chosen: readonly string[] | undefined,
	) {
		if (chosen !== undefined) return chosen;
		return choices.length === 1 ? choices.map(({ id }) => id) : [];
	}
	const fromFloors = $derived(
		materialSelection(sourceChoices, chosenFromFloor),
	);
	// The obstacle presets and flooring materials keep independent toggles.
	const activeRemovalGroups = $derived<readonly RemovalGroup[]>(
		removalCategory === "obstacles" ? groups : [removalCategory],
	);
	const availableRemoval = $derived(
		areaTool === "reclaim" && !pickingArea && areaScope !== undefined
			? planFarmRemoval(
					location?.removalTargets ?? [],
					areaScope,
					removalCategory === "obstacles"
						? defaultObstacleGroups
						: activeRemovalGroups,
					undefined,
					removalCategory === "objects",
				)
			: [],
	);
	const removeFloorChoices = $derived(
		flooringMaterialChoices(availableRemoval.map(({ material }) => material)),
	);
	const removeFloors = $derived(
		materialSelection(removeFloorChoices, chosenRemoveFloor),
	);
	const removalTargets = $derived(
		areaScope === undefined
			? []
			: planFarmRemoval(
					availableRemoval,
					areaScope,
					activeRemovalGroups,
					removalCategory === "flooring" ? removeFloors : undefined,
				),
	);

	// Protected objects are grouped by their explanation to keep large
	// selections readable. The map highlight only marks actual removals.
	const protectedObjects = $derived.by(() => {
		const counts = new SvelteMap<string, number>();
		for (const { blockedReason } of availableRemoval)
			if (blockedReason !== undefined) {
				const reason = locationProblem(blockedReason);
				counts.set(reason, (counts.get(reason) ?? 0) + 1);
			}
		return counts;
	});

	const removalSprites: Partial<
		Record<
			RemovalGroup,
			{ url: string; x: number; y: number; width: number; height: number }
		>
	> = {
		debris: {
			url: asset(uiAtlases.objects.path),
			x: 96,
			y: 256,
			width: 16,
			height: 16,
		},
		grass: {
			url: asset("assets/farm-maps/grass.png"),
			x: 0,
			y: 0,
			width: 15,
			height: 20,
		},
		trees: {
			url: asset("assets/farm-maps/tree1_spring.png"),
			x: 0,
			y: 0,
			width: 48,
			height: 96,
		},
		"fruit-trees": {
			url: asset("assets/farm-maps/fruitTrees.png"),
			x: 64,
			y: 0,
			width: 48,
			height: 80,
		},
		bushes: {
			url: asset("assets/farm-maps/bushes.png"),
			x: 0,
			y: 0,
			width: 16,
			height: 32,
		},
		"giant-crops": {
			url: asset(uiAtlases.objects.path),
			x: 96,
			y: 176,
			width: 16,
			height: 16,
		},
	};
	// All modes preview the exact tiles that the same command will apply.
	const buildingPreview = $derived(
		areaTool === "place" &&
			buildingChoice &&
			map &&
			location?.farmOccupancy &&
			areaScope &&
			!pickingArea
			? previewFarmBuilding(
					map,
					location.farmOccupancy,
					{ x: areaScope.left, y: areaScope.top },
					buildingChoice,
				)
			: undefined,
	);

	const furniturePreview = $derived(
		areaTool === "place" &&
			selectedFurniture &&
			map &&
			location?.farmOccupancy &&
			areaScope &&
			!pickingArea
			? previewFarmFurniture(
					map,
					location.farmOccupancy,
					areaScope,
					selectedFurniture.choice,
					selectedFurniture.rotation,
				)
			: undefined,
	);
	const placementPreview = $derived.by<
		ReturnType<typeof planFarmObjectPlacement>
	>(() => {
		const empty = { tiles: [], blocked: 0 };
		if (
			areaTool !== "place" ||
			pickingArea ||
			areaScope === undefined ||
			!map ||
			!location?.farmOccupancy
		)
			return empty;
		const occupancy = location.farmOccupancy;
		switch (placementChoice.kind) {
			case "object":
				if (
					!selectedPlacementObject ||
					(replacingObjects && !validObjectReplacement)
				)
					return empty;
				return planFarmObjectPlacement(
					map,
					occupancy,
					areaScope,
					fillMode,
					replacingObjects
						? {
								itemId: replaceObjectId,
								destinationId: selectedPlacementObject.id,
								targets: location.removalTargets ?? [],
							}
						: undefined,
					selectedPlacementObject.id,
				);
			case "flooring":
				return planFlooringPlacement(
					map,
					occupancy,
					location.terrain ?? [],
					areaScope,
					placementChoice.id,
					placeMode === "replace"
						? { kind: "replace", from: fromFloors }
						: { kind: placeMode },
					fillMode,
				);
			default:
				return empty;
		}
	});

	// Soil previews use the same area and revision as the other map edits.
	const soilPreview = $derived(
		groundActive &&
			!pickingArea &&
			areaScope !== undefined &&
			map &&
			location?.farmOccupancy
			? planFarmSoilEdit(
					map,
					location.farmOccupancy,
					location.terrain ?? [],
					areaScope,
					soilTool.id,
					{
						seed: selectedSeed,
						season: location.farmSeason,
						vegetationId,
						clumpId,
					},
				)
			: undefined,
	);

	// If the revision or preview changes while a dialog is open, close it
	// with its old preview so a new batch requires its own confirmation.
	const removalConfirmation = $derived({
		revision: view.current?.revision,
		targets: removalTargets,
		description: discardWarning(removalTargets, location?.sharedChestEndpoints),
	});
	const replacementConfirmation = $derived({
		revision: view.current?.revision,
		destination: selectedPlacementObject?.id,
		description: discardWarning(
			placementPreview.tiles.flatMap((tile) =>
				"discard" in tile && tile.discard ? [{ discard: tile.discard }] : [],
			),
		),
	});

	// Pass the building's footprint to the viewport separately so waiting on
	// the ghost artwork never delays collision hints or other placement art.
	const buildingPlacement = $derived.by(() => {
		if (!buildingChoice || !buildingPreview) return undefined;
		const body = buildingPreview.tiles.filter(({ door }) => !door);
		return {
			name: buildingChoice,
			...buildingPreview.anchor,
			width: Math.max(...body.map(({ x }) => x)) - buildingPreview.anchor.x + 1,
			height:
				Math.max(...body.map(({ y }) => y)) - buildingPreview.anchor.y + 1,
		};
	});
	const placementArt = $derived.by(() => {
		if (buildingPlacement !== undefined) return [];

		if (selectedFurniture && furniturePreview)
			return [
				{
					...furniturePreview.anchor,
					frames: [
						{
							...farmFurnitureFrame(
								selectedFurniture.choice,
								selectedFurniture.rotation,
							),
							url: asset("assets/furniture.png"),
						},
					],
				},
			];
		let frames: readonly WorldFrame[] = [];
		let tiles: readonly MapTile[] = placementPreview.tiles;
		if (soilPreview) {
			tiles = soilPreview.tiles;
			if (soilTool.id === "place-clump" && clumpId !== "")
				frames = [clumpFrame(Number(clumpId), seedSheet)];
			else if (
				soilTool.id === "place-tree" ||
				soilTool.id === "plant-tree-seed"
			)
				frames = wildTreeFrames(
					vegetationId,
					soilTool.id === "place-tree" ? 5 : 0,
					false,
					false,
				);
			else if (isFruitTreeAction(soilTool.id))
				frames = fruitTreeFrames(
					vegetationId,
					undefined,
					soilTool.id === "place-fruit-tree" ? 4 : 0,
					false,
					false,
				);
			else if (soilTool.id === "plant-grass" && vegetationId === "1")
				frames = springGrassFrames;
		} else if (placementChoice.kind === "object" && selectedPlacementObject) {
			const choice = selectedPlacementObject;
			const frame =
				"health" in choice
					? fenceFrame(choice.id, undefined, choice.id === "325")
					: farmObjectFrame(choice);

			if (frame) frames = [frame];
		} else if (placementChoice.kind === "flooring") {
			const swatch = floorSwatches?.get(toFloor);
			if (swatch)
				frames = [
					{
						url: asset("assets/farm-maps/Flooring.png"),
						sourceX: swatch.x,
						sourceY: swatch.y,
						width: 16,
						height: 16,
						offsetX: 0,
						offsetY: 0,
					},
				];
		}
		return frames.length > 0 ? tiles.map((tile) => ({ ...tile, frames })) : [];
	});

	const replacements = $derived(
		placementPreview.tiles.filter(
			(tile) => "previous" in tile && tile.previous !== undefined,
		).length,
	);
	const additions = $derived(placementPreview.tiles.length - replacements);
	const targetCounts = $derived(
		obstacleGroups.map((group) => ({
			...group,
			count: availableRemoval.filter((target) => target.group === group.id)
				.length,
		})),
	);
	const areaOverlay = $derived(
		pickingArea
			? firstCorner && areaBetween(firstCorner, firstCorner)
			: (area ??
					(!selected && singleTile
						? areaBetween(singleTile, singleTile)
						: undefined)),
	);
	const areaPrompt = $derived(
		pickingArea
			? firstCorner
				? "Tap the opposite corner."
				: "Tap the first corner."
			: "",
	);

	$effect(() => {
		const name = farmMap;
		map = undefined;
		mapFailure = undefined;
		if (name === undefined) return;

		// Switching locations cancels pending reads and prevents a late result
		// from replacing the map or status for the newly selected location.
		const controller = new AbortController();
		const { signal } = controller;

		void import("./map.ts")
			.then(({ loadFarmMap }) => loadFarmMap(name, signal))
			.then((result) => {
				if (!signal.aborted) {
					map = result;
				}
			})
			.catch((error: unknown) => {
				if (!signal.aborted) mapFailure = error ?? new Error();
			});

		return () => controller.abort();
	});

	// General object indexes are projection-local. A direct chest can survive
	// slot edits and Undo because Storage owns its path and the tile still
	// identifies the same placed record at that path.
	const selection = $derived.by(() => {
		if (!selected || !location) return null;
		if (selected.location === location) return selected.target;
		if (selected.location.id !== location.id) return null;
		// Tile coordinates survive material changes and Undo. If the inspected
		// record vanished, keep the selection on the tile the player picked.
		if (selected.target.kind === "tile") return selected.target;
		const tappedTile = singleTile
			? { kind: "tile" as const, locationId: location.id, tile: singleTile }
			: null;
		if (selected.target.kind === "building") {
			const index = selected.target.buildingIndex;
			const previous = selected.location.buildings?.find(
				(item) => item.index === index,
			);
			const current = location.buildings?.find((item) => item.index === index);
			// Storage edits preserve a building's footprint and keep its panel open.
			return previous &&
				current &&
				previous.name === current.name &&
				previous.x === current.x &&
				previous.y === current.y
				? selected.target
				: tappedTile;
		}
		if (selected.target.kind !== "object") return tappedTile;
		const index = selected.target.objectIndex;
		const source = selected.location.objects.find(
			(object) => object.index === index,
		);
		const current = location.objects.find((object) => object.index === index);
		return source?.chestOwnerId !== undefined &&
			source.chestOwnerId === current?.chestOwnerId &&
			source.x === current.x &&
			source.y === current.y
			? selected.target
			: tappedTile;
	});
	const selectedObject = $derived(
		selection?.kind === "object"
			? location?.objects.find(
					(object) => object.index === selection.objectIndex,
				)
			: undefined,
	);
	const selectedBuilding = $derived(
		selection?.kind === "building"
			? location?.buildings?.find(
					(building) => building.index === selection.buildingIndex,
				)
			: undefined,
	);

	// A building roof tap can hit outside its footprint. Use the actual tap
	// for tile inspection while Move continues to use the saved anchor.
	const inspectionTile = $derived.by(() => {
		if (selection?.kind === "tile") return selection.tile;
		if (selection?.kind === "building")
			return selection.tile ?? selectedBuilding;
		const { x, y } = selectedObject ?? {};
		return x === undefined || y === undefined ? undefined : { x, y };
	});
	// Offer every other saved object on the inspected tile from the same panel.
	const tileObjects = $derived(
		inspectionTile
			? (location?.objects.filter(
					({ index, x, y }) =>
						index !== selectedObject?.index &&
						x === inspectionTile.x &&
						y === inspectionTile.y,
				) ?? [])
			: [],
	);
	const tileBuildings = $derived(
		inspectionTile
			? (location?.buildings ?? []).filter(
					(building) =>
						building.index !== selectedBuilding?.index &&
						inspectionTile.x >= building.x &&
						inspectionTile.x < building.x + building.width &&
						inspectionTile.y >= building.y &&
						inspectionTile.y < building.y + building.height,
				)
			: [],
	);
	const selectedTerrain = $derived(
		inspectionTile
			? (location?.terrain ?? []).filter(
					(marker) =>
						inspectionTile.x >= marker.x &&
						inspectionTile.x < marker.x + marker.width &&
						inspectionTile.y >= marker.y &&
						inspectionTile.y < marker.y + marker.height,
				)
			: [],
	);
	// Match the viewport's furniture hit region, including overhanging art.
	const tileFurniture = $derived(
		inspectionTile
			? furnitureAtTile(location?.furniture ?? [], inspectionTile)
			: [],
	);

	// A bare tile already has its coordinates in the map strip.
	const hasTileDetails = $derived(
		selectedObject !== undefined ||
			selectedBuilding !== undefined ||
			tileObjects.length > 0 ||
			tileBuildings.length > 0 ||
			tileFurniture.length > 0 ||
			selectedTerrain.length > 0,
	);

	// Let Storage decide whether the exact selected owner has editable slots.
	const chest = $derived(
		view.current?.chests.find(
			(owner) => owner.ownerId === selectedObject?.chestOwnerId,
		),
	);
	// Building-owned storage can have several distinct containers. Use the
	// building path to include only its own chests, not unrelated map objects.
	const buildingChests = $derived(
		selectedBuilding && location
			? (view.current?.chests ?? []).filter(
					(owner) =>
						owner.supported &&
						owner.ownerId.startsWith(
							`chest:locations.${location.id}.buildings.${selectedBuilding.index}.buildingChests.`,
						),
				)
			: [],
	);
	const openChest = $derived.by(() => {
		if (panel.kind !== "contents" || panel.container !== selection)
			return undefined;
		const ownerId = panel.ownerId;
		return chest?.ownerId === ownerId && chest.supported
			? chest
			: buildingChests.find((owner) => owner.ownerId === ownerId);
	});

	const groupOperations = ["move", "copy"] as const;
	// Give each count its noun so French can inflect the entire phrase.
	function groupCount(kind: FarmMoveMember["kind"], count: number) {
		switch (kind) {
			case "object":
				return count === 1
					? /* @wc-include */ `${count} placed object`
					: /* @wc-include */ `${count} placed objects`;
			case "building":
				return count === 1
					? /* @wc-include */ `${count} building`
					: /* @wc-include */ `${count} buildings`;
			case "flooring":
				return count === 1
					? /* @wc-include */ `${count} flooring tile`
					: /* @wc-include */ `${count} flooring tiles`;
			case "soil":
				return count === 1
					? /* @wc-include */ `${count} tilled tile`
					: /* @wc-include */ `${count} tilled tiles`;
			case "tree":
				return count === 1
					? /* @wc-include */ `${count} tree`
					: /* @wc-include */ `${count} trees`;
			case "terrain":
				return count === 1
					? /* @wc-include */ `${count} terrain feature`
					: /* @wc-include */ `${count} terrain features`;
			case "large-terrain":
				return count === 1
					? /* @wc-include */ `${count} bush`
					: /* @wc-include */ `${count} bushes`;
			case "clump":
				return count === 1
					? /* @wc-include */ `${count} large obstacle or crop`
					: /* @wc-include */ `${count} large obstacles and crops`;
			case "furniture":
				return count === 1
					? /* @wc-include */ `${count} furniture item`
					: /* @wc-include */ `${count} furniture items`;
		}
	}
	// An overhang belongs to the selected building's art, outside its saved
	// footprint. Transfer just that building from its anchor while the tile
	// inspector and other area tools keep the actual tapped tile.
	const overhangBuilding = $derived(
		area === undefined &&
			singleTile &&
			selectedBuilding &&
			(singleTile.x < selectedBuilding.x ||
				singleTile.x >= selectedBuilding.x + selectedBuilding.width ||
				singleTile.y < selectedBuilding.y ||
				singleTile.y >= selectedBuilding.y + selectedBuilding.height)
			? selectedBuilding
			: undefined,
	);
	const transferScope = $derived(
		overhangBuilding
			? areaBetween(overhangBuilding, overhangBuilding)
			: areaScope,
	);
	// Use one selection summary for the toolbar and the captured edit source.
	const groupSelection = $derived(
		map && location && transferScope !== undefined && !pickingArea
			? summarizeFarmGroupSelection(
					transferScope,
					overhangBuilding
						? (location.moveMembers ?? []).filter(
								(member) =>
									member.kind === "building" &&
									member.index === overhangBuilding?.index,
							)
						: (location.moveMembers ?? []),
					overhangBuilding ? [] : (location.terrain ?? []),
					location.farmOccupancy?.incomplete !== false,
				)
			: undefined,
	);
	// Revisions and location changes invalidate a picker. Keep a submitted
	// command pending until it settles, even if its own update publishes first.
	const placement = $derived(
		transfer.kind !== "idle" &&
			transfer.locationId === location?.id &&
			transfer.revision === view.current?.revision
			? transfer
			: null,
	);
	const transferActive = $derived(moving || placement !== null);
	$effect(() => {
		if (transfer.kind === "picking" && placement === null)
			transfer = { kind: "idle" };
	});
	const groupPlacementPreview = $derived(
		placement?.candidate && map && location?.farmOccupancy
			? previewFarmGroupMove(
					placement.members,
					placement.anchor,
					placement.candidate,
					location.farmOccupancy,
					map,
					placement.operation,
				)
			: undefined,
	);

	const placementProblem = $derived(
		groupPlacementPreview?.problem &&
			locationProblem(groupPlacementPreview.problem),
	);

	function beginGroupEdit(operation: FarmGroupOperation) {
		const revision = view.current?.revision;
		const scope = transferScope;
		const source = groupSelection;
		if (
			!location ||
			scope === undefined ||
			source?.[operation].status !== "needs-destination" ||
			revision === undefined ||
			transfer.kind !== "idle" ||
			applyingAreaEdit
		)
			return;
		// Capture the source records once. Destination taps only translate them.
		transfer = {
			kind: "picking",
			locationId: location.id,
			members: source.members,
			operation,
			anchor: { x: scope.left, y: scope.top },
			candidate: null,
			revision,
		};
		viewport?.focusMap();
	}

	function pickDestination(tile: MapTile | null) {
		if (placement?.kind !== "picking") return;
		// A different candidate starts a fresh preview and clears any retry error.
		const { error: _error, ...source } = placement;
		transfer = { ...source, candidate: tile };
	}

	async function confirmGroupEdit() {
		const active = placement;
		if (
			active?.kind !== "picking" ||
			!active.candidate ||
			!groupPlacementPreview ||
			applyingAreaEdit ||
			placementProblem !== undefined
		)
			return;

		const { error: _error, ...source } = active;
		const pending = {
			...source,
			kind: "applying",
			candidate: active.candidate,
		} as const;
		// Freeze the previewed destination before submitting the revision-bound
		// command. Pointer picks and Cancel cannot change it while it is pending.
		transfer = pending;
		try {
			const result = await model.commands.execute(
				[
					{
						type:
							pending.operation === "move"
								? "farm-group-move"
								: "farm-group-copy",
						locationIndex: Number(pending.locationId),
						anchor: pending.anchor,
						sources: pending.members.map(({ kind, index, x, y }) => ({
							kind,
							index,
							x,
							y,
						})),
						destination: pending.candidate,
					},
				],
				pending.revision,
			);
			if (!result || Result.isFailure(result)) {
				// Only a still-current preview can be retried after rejection.
				if (placement === pending)
					transfer = {
						...pending,
						kind: "picking",
						error: result?.failure ?? null,
					};
				else if (result)
					model.showNotice(locationFailure(result.failure), "error");
				return;
			}

			// Select the destination on the published save so the original
			// selection cannot accidentally become the next transfer source.
			await tick();
			if (location?.id === pending.locationId)
				select({
					kind: "tile",
					locationId: pending.locationId,
					tile: pending.candidate,
				});
			model.showNotice(
				pending.operation === "move"
					? pending.members.length === 1
						? `Moved ${pending.members.length} item.`
						: `Moved ${pending.members.length} items.`
					: pending.members.length === 1
						? `Copied ${pending.members.length} item.`
						: `Copied ${pending.members.length} items.`,
				"success",
			);
		} finally {
			// A normal rejection may have restored the picker. Every other
			// completion releases the pending interaction and its controls.
			if (transfer === pending) transfer = { kind: "idle" };
		}
	}

	function cancelMove() {
		if (transfer.kind === "picking") transfer = { kind: "idle" };
	}

	async function cancelPickerFromMap() {
		// The trigger is recreated when its picker closes. Wait for the DOM
		// update before restoring keyboard focus to the corresponding control.
		if (placement?.kind === "picking") {
			const operation = placement.operation;
			cancelMove();
			await tick();
			(operation === "move" ? movePickerButton : copyPickerButton)?.focus({
				preventScroll: true,
			});
		} else if (pickingArea) {
			cancelAreaPick();
			await tick();
			areaPickerButton?.focus({ preventScroll: true });
		}
	}

	function beginArea() {
		// Every swipe still belongs to the camera. Only deliberate tile taps
		// advance the two-corner picker.
		firstCorner = undefined;
		pickingArea = true;
		selected = undefined;
		viewport?.focusMap();
	}

	function pickAreaTile(tile: MapTile) {
		if (!pickingArea) return;
		if (!firstCorner) {
			firstCorner = tile;
			return;
		}
		area = areaBetween(firstCorner, tile);
		chosenRemoveFloor = undefined;
		singleTile = undefined;
		chosenFromFloor = undefined;
		firstCorner = undefined;
		pickingArea = false;
	}

	function cancelAreaPick() {
		firstCorner = undefined;
		pickingArea = false;
	}

	// Each tool supplies its preview's command and feedback. The shared
	// submitter owns the pending slot and returns failures to modal callers.
	type AreaEdit = {
		tool: AreaEditTool;
		revision: number;
		command: Parameters<EditorModel["commands"]["execute"]>[0][number];
		success: string;
	};
	async function submitAreaEdit(edit: AreaEdit, confirmed = false) {
		if (pendingAreaEdit !== null || moving) return null;
		pendingAreaEdit = edit.tool;
		try {
			const result = await model.commands.execute(
				[edit.command],
				edit.revision,
			);
			if (result && Result.isSuccess(result)) {
				// Let the map render the committed edit before announcing it.
				await tick();
				model.showNotice(edit.success, "success");
			} else if (result && !confirmed)
				model.showNotice(locationFailure(result.failure), "error");
			return result;
		} finally {
			pendingAreaEdit = null;
		}
	}

	function planRemoval(discardConfirmed = false): AreaEdit | undefined {
		const revision = view.current?.revision;
		const scope = areaScope;
		const count = removalTargets.length;
		if (
			!location ||
			scope === undefined ||
			revision === undefined ||
			count === 0
		)
			return undefined;

		// Describe the exact preview batch before the modal or queued write
		// can yield to another save update.
		const objects = removalTargets.filter(
			({ group }) => group === "objects",
		).length;
		const floors = removalTargets.filter(
			({ group }) => group === "flooring",
		).length;
		const obstacles = count - floors - objects;
		// Join only categories affected by this edit using the editor language.
		const summary = resources.removalList.format(
			[
				obstacles
					? obstacles === 1
						? `${obstacles} obstacle`
						: `${obstacles} obstacles`
					: "",
				objects
					? objects === 1
						? `${objects} object`
						: `${objects} objects`
					: "",
				floors
					? floors === 1
						? `${floors} flooring tile`
						: `${floors} flooring tiles`
					: "",
			].filter(Boolean),
		);

		return {
			tool: "remove",
			revision,
			command: {
				type: "farm-obstacles-remove",
				locationIndex: Number(location.id),
				scope,
				groups: [...activeRemovalGroups],
				discardConfirmed,
				...(removalCategory === "flooring" ? { materials: removeFloors } : {}),
			},
			/* @wc-context: Summary of all categories removed from the map */
			success: `Removed ${summary}.`,
		};
	}

	async function applyRemoval() {
		const edit = planRemoval();
		if (!edit || applyingAreaEdit) return;
		if (removalCategory === "flooring") chosenRemoveFloor = removeFloors;
		await submitAreaEdit(edit);
	}

	function planSoil(): AreaEdit | undefined {
		const revision = view.current?.revision;
		const tiles = soilPreview?.tiles;
		if (!location || revision === undefined || !tiles?.length) return;

		// Soil tools keep their own preview settings but submit one undoable batch.
		const { id } = soilTool;
		const label = soilLabel(id);
		const count = tiles.length;
		const seed = selectedSeed;
		return {
			tool: "ground",
			revision,
			command: {
				type: "farm-soil-edit",
				locationIndex: Number(location.id),
				action: id,
				...(id === "plant" ? { seedId } : {}),
				...(id === "place-clump" ? { clumpId } : {}),
				...(vegetationOptions ? { vegetationId } : {}),
				tiles,
			},
			success:
				id === "plant" && seed
					? count === 1
						? `Planted ${seedName(seed)} on ${count} tile.`
						: `Planted ${seedName(seed)} on ${count} tiles.`
					: id === "place-clump"
						? count === 1
							? `Placed ${count} large obstacle.`
							: `Placed ${count} large obstacles.`
						: id === "remove-crops"
							? count === 1
								? `Removed ${count} crop.`
								: `Removed ${count} crops.`
							: count === 1
								? `${label} applied to ${count} tile.`
								: `${label} applied to ${count} tiles.`,
		};
	}

	async function applySoil() {
		const edit = planSoil();
		if (edit) await submitAreaEdit(edit);
	}

	// A building preview uses only map rules. Delay Apply for building choices
	// that need new interior items while leaving every other tool available.
	const needsPlacementDefaults = $derived(
		areaTool === "place" &&
			placementChoice.kind === "building" &&
			buildingPlacementNeedsDefaults(placementChoice.name),
	);

	// Build the command from the active choice and its exact preview. The
	// footer and confirmation dialog use this same eligibility decision.
	function planPlacement(discardConfirmed = false): AreaEdit | undefined {
		const revision = view.current?.revision;
		if (!location || revision === undefined || areaTool !== "place") return;
		const locationIndex = Number(location.id);
		const { tiles } = placementPreview;
		const base = { tool: "place" as const, revision };
		switch (placementChoice.kind) {
			case "ground":
				return planSoil();
			case "building":
				if (!buildingPreview || buildingPreview.problem !== undefined) return;
				return {
					...base,
					command: {
						type: "farm-building-place",
						locationIndex,
						buildingType: placementChoice.name,
						anchor: buildingPreview.anchor,
					},
					success: `Placed ${placementLabel(placementChoice)}.`,
				};
			case "furniture":
				if (!furniturePreview || furniturePreview.problem !== undefined) return;
				return {
					...base,
					command: {
						type: "farm-furniture-place",
						locationIndex,
						itemId: placementChoice.id,
						rotation: placementChoice.rotation,
						anchor: furniturePreview.anchor,
					},
					success: `Placed ${placementLabel(placementChoice)}.`,
				};
			case "flooring":
				if (tiles.length === 0) return;
				return {
					...base,
					command: {
						type: "farm-flooring-place",
						locationIndex,
						material: placementChoice.id,
						tiles,
					},
					success:
						tiles.length === 1
							? `Placed flooring on ${tiles.length} tile.`
							: `Placed flooring on ${tiles.length} tiles.`,
				};
			case "object": {
				const choice = selectedPlacementObject;
				if (!choice || tiles.length === 0) return;
				return {
					...base,
					command: {
						type:
							"health" in choice ? "farm-fences-place" : "farm-objects-place",
						locationIndex,
						itemId: choice.id,
						...(replacingObjects
							? { replaceItemId: replaceObjectId, discardConfirmed }
							: {}),
						tiles,
					},
					success: replacingObjects
						? tiles.length === 1
							? `Replaced ${tiles.length} object with ${objectName(choice)}.`
							: `Replaced ${tiles.length} objects with ${objectName(choice)}.`
						: tiles.length === 1
							? `Placed ${objectName(choice)} on ${tiles.length} tile.`
							: `Placed ${objectName(choice)} on ${tiles.length} tiles.`,
				};
			}
		}
	}

	const canApplyPlacement = $derived(planPlacement() !== undefined);

	async function applyPlacement() {
		const edit = planPlacement();
		if (!edit || applyingAreaEdit) return;
		if (placementChoice.kind === "flooring" && placeMode === "replace")
			chosenFromFloor = fromFloors;
		await submitAreaEdit(edit);
	}

	// The confirmation describes a specific preview. Keep that command and
	// revision from the moment the dialog opens so it cannot approve a newer batch.
	let confirmedAreaEdit = $state.raw<AreaEdit>();
	function commitConfirmedAreaEdit() {
		const edit = confirmedAreaEdit;
		return edit ? submitAreaEdit(edit, true) : Promise.resolve(null);
	}

	async function showContents(ownerId: string) {
		if (selection?.kind !== "object" && selection?.kind !== "building") return;
		panel = { kind: "contents", container: selection, ownerId };
		await tick();
		backButton?.focus();
	}

	async function closeContents() {
		// Finish any focused slot edit before removing its controls.
		const ownerId = openChest?.ownerId;
		await model.edits.endActive();
		panel = { kind: "inspector" };
		await tick();
		// Restore focus to this container's control if its record still exists.
		// For a disappeared owner, keep focus inside the current inspector.
		const trigger = Array.from(
			tileDetails?.querySelectorAll<HTMLButtonElement>(
				"[data-storage-owner]",
			) ?? [],
		).find((button) => button.dataset["storageOwner"] === ownerId);
		if (trigger) trigger.focus({ preventScroll: true });
		else if (tileDetails) tileDetails.focus();
		else viewport?.focusMap();
	}

	async function inspectRecord(target: MapSelection) {
		// Choosing a record replaces its button with details. Move focus to
		// those details so Tab continues with the new record's actions.
		select(target);
		await tick();
		tileDetails?.focus();
	}

	function select(target: MapSelection) {
		chosenRemoveFloor = undefined;
		// A tap changes the inspected record and supplies one tile to both
		// area actions. Keep explicit rectangles reserved for the area picker.
		area = undefined;
		chosenFromFloor = undefined;
		const point =
			target.kind === "tile"
				? target.tile
				: target.kind === "building"
					? (target.tile ??
						location?.buildings?.find(
							(building) => building.index === target.buildingIndex,
						))
					: location?.objects.find(
							(object) => object.index === target.objectIndex,
						);
		const { x, y } = point ?? {};
		singleTile =
			map &&
			x !== undefined &&
			y !== undefined &&
			[x, y].every(Number.isInteger) &&
			x >= 0 &&
			y >= 0 &&
			x < map.width &&
			y < map.height
				? { x, y }
				: undefined;
		if (location) selected = { location, target };
		cancelMove();
		panel = { kind: "inspector" };
	}

	// Retain direct inspection only for records without a reachable tile,
	// including locations whose map is unavailable or still loading.
	const unmappedObjects = $derived(
		location?.objects.filter((entry) => !map || !objectMapTile(entry, map)) ??
			[],
	);
	const unmappedBuildings = $derived(
		location?.buildings?.filter(
			({ x, y, width, height }) =>
				!map ||
				x >= map.width ||
				y >= map.height ||
				x + width <= 0 ||
				y + height <= 0,
		) ?? [],
	);
</script>

{#snippet materialButton(
	material: { id: string; name: string },
	pressed: boolean,
	disabled: boolean,
	choose: () => void,
	count?: number,
)}
	{const swatch = $derived(floorSwatches?.get(material.id))}
	<LocationSpriteButton
		name={count === undefined
			? floorLabel(material.id, material.name)
			: `${floorLabel(material.id, material.name)} (${count})`}
		{pressed}
		{disabled}
		{choose}
		sprite={swatch && {
			...swatch,
			url: asset("assets/farm-maps/Flooring.png"),
			width: 16,
			height: 16,
		}}
		fallback={material.id}
	/>
{/snippet}

{#snippet sourcePalette(
	choices: readonly { id: string; name: string; count: number }[],
	selectedMaterials: readonly string[],
	change: (ids: readonly string[]) => void,
)}
	<div class="sprite-palette">
		{#each choices as material (material.id)}
			{const pressed = $derived(selectedMaterials.includes(material.id))}
			{@render materialButton(
				material,
				pressed,
				false,
				() =>
					change(
						pressed
							? selectedMaterials.filter((id) => id !== material.id)
							: [...selectedMaterials, material.id],
					),
				material.count,
			)}
		{/each}
	</div>

	{#if choices.some(({ id }) => selectedMaterials.includes(id))}
		<p class="palette-summary">
			{choices
				.filter(({ id }) => selectedMaterials.includes(id))
				.map(({ id, name, count }) => `${floorLabel(id, name)} (${count})`)
				.join(" · ")}
		</p>
	{/if}
{/snippet}

{#snippet placementProblems(
	label: string,
	problems: Iterable<string | LocationProblem>,
)}
	<details>
		<summary>{label}</summary>

		<ul>
			{#each problems as problem (problem)}
				<li>
					{typeof problem === "string" ? problem : locationProblem(problem)}
				</li>
			{/each}
		</ul>
	</details>
{/snippet}

{#snippet objectPalette(
	value: string,
	choose: (id: string) => void,
	query: string,
	search: ((query: string) => void) | undefined,
	label: string,
	includeAllPlacements = false,
	allowedIds?: readonly string[],
)}
	{const searchTerm = $derived(query.trim().toLowerCase())}
	{const matches = $derived(
		(choice: ObjectChoice) =>
			objectName(choice).toLowerCase().includes(searchTerm) ||
			choice.name.toLowerCase().includes(searchTerm) ||
			choice.id.toLowerCase().includes(searchTerm),
	)}
	{const fences = $derived(
		fenceChoices.filter(
			(choice) =>
				(allowedIds === undefined || allowedIds.includes(choice.id)) &&
				matches(choice),
		),
	)}
	{const craftables = $derived(
		farmObjectChoices.filter(
			(choice) =>
				(allowedIds === undefined || allowedIds.includes(choice.id)) &&
				matches(choice),
		),
	)}
	{const matchesPlacement = $derived((entry: PlacementEntry) =>
		searchTerm
			.split(/\s+/)
			.every((term) =>
				`${placementLabel(entry)} ${entry.name} ${entry.kind === "ground" ? entry.label : ""} ${entry.id}`
					.toLowerCase()
					.includes(term),
			),
	)}
	{const otherPlacements = $derived(
		includeAllPlacements ? placementCatalog.filter(matchesPlacement) : [],
	)}
	{const hasOtherMatches = $derived(
		fences.length + craftables.length + otherPlacements.length > 0,
	)}

	{#if search}
		<label>
			{label}

			<input
				class="study-input"
				type="search"
				value={query}
				oninput={(event) => search?.(event.currentTarget.value)}
			/>
		</label>
	{/if}

	{#if !includeAllPlacements && !hasOtherMatches}
		<p>No matching objects.</p>
	{/if}

	<div
		class={["sprite-palette", { "placement-matches": includeAllPlacements }]}
	>
		{#each fences as fence (fence.id)}
			{const frame = $derived(
				fenceFrame(fence.id, undefined, fence.id === "325"),
			)}
			<LocationSpriteButton
				name={objectName(fence)}
				pressed={fence.id === value}
				sprite={frame && {
					url: frame.url,
					x: frame.sourceX,
					y: frame.sourceY,
					width: frame.width,
					height: frame.height,
				}}
				fallback={fence.id}
				choose={() => choose(fence.id)}
			/>
		{/each}
		{#each craftables as craftable (craftable.id)}
			{const frame = $derived(farmObjectFrame(craftable))}
			<LocationSpriteButton
				name={objectName(craftable)}
				pressed={craftable.id === value}
				sprite={{
					url: frame.url,
					x: frame.sourceX,
					y: frame.sourceY,
					width: frame.width,
					height: frame.height,
				}}
				fallback={objectName(craftable)}
				choose={() => choose(craftable.id)}
			/>
		{/each}
		{#each otherPlacements as entry (`${entry.kind}:${entry.kind === "ground" ? entry.action : ""}:${entry.id}`)}
			<LocationSpriteButton
				name={placementLabel(entry)}
				pressed={placementEntrySelected(entry)}
				sprite={placementEntrySprite(entry)}
				spritePromise={entry.kind === "building"
					? buildingThumbnail(entry.name)
					: undefined}
				fallback={placementLabel(entry)}
				choose={() => choosePlacement(entry)}
			/>
		{/each}
		{#if includeAllPlacements}
			<!-- Keep non-seed choices and search usable while seed results join
			     the palette. The Ground picker awaits the same request. -->
			<ResourceView request={farmSeedsResource.promise}>
				{#snippet loading()}
					<p role="status">Loading seeds…</p>
				{/snippet}
				{#snippet ready(catalog)}
					{const seeds = $derived(
						catalog.choices
							.map(
								(seed) =>
									({
										kind: "ground",
										action: "plant",
										label: /* @wc-ignore */ "Plant",
										id: seed.id,
										name: seed.name,
										seed,
									}) as const,
							)
							.filter(matchesPlacement),
					)}

					{#each seeds as entry (entry.id)}
						<LocationSpriteButton
							name={placementLabel(entry)}
							pressed={placementEntrySelected(entry)}
							sprite={seedSprite(entry.seed)}
							fallback={placementLabel(entry)}
							choose={() => choosePlacement(entry)}
						/>
					{/each}

					{#if !hasOtherMatches && seeds.length === 0}
						<p>No matching objects.</p>
					{/if}
				{/snippet}
				{#snippet rejected()}
					<StudyAlert
						tone="danger"
						live="assertive"
						compact
					>
						<p>
							Seeds could not be loaded. Other placement choices remain
							available.
						</p>
					</StudyAlert>
				{/snippet}
			</ResourceView>
		{/if}
	</div>
{/snippet}

{#snippet selectionActions()}
	{#if !transferActive}
		<!-- The selection strip shares the canvas edge with the picker prompt. -->
		<div
			class="map-action-bar map-selection-bar"
			role="group"
			aria-label="Area tools"
		>
			{#if !pickingArea}
				<button
					class="study-kit study-button"
					type="button"
					disabled={applyingAreaEdit || transferActive}
					aria-label={area ? "Adjust area" : "Select area"}
					title={area ? "Adjust area" : "Select area"}
					bind:this={areaPickerButton}
					onclick={beginArea}
				>
					<MapToolIcon name="select-area" />
				</button>
			{/if}
			{#if areaScope && !pickingArea}
				<strong class="selection-chip">
					{singleTile
						? `Tile ${singleTile.x}, ${singleTile.y}`
						: `${areaScope.right - areaScope.left + 1} × ${areaScope.bottom - areaScope.top + 1} tiles`}
				</strong>
				<button
					class="study-kit study-button"
					type="button"
					disabled={applyingAreaEdit || transferActive}
					aria-label="Clear selection"
					onclick={() => {
						area = undefined;
						singleTile = undefined;
						selected = undefined;
						chosenRemoveFloor = undefined;
						chosenFromFloor = undefined;
					}}
				>
					Clear
				</button>
			{/if}
			{#if pickingArea}
				<span
					class="selection-chip"
					role="status"
				>
					{areaPrompt}
				</span>
				<button
					class="study-kit study-button"
					type="button"
					onclick={cancelAreaPick}
				>
					Cancel selection
				</button>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet mapActions(showEditTools: boolean)}
	{#if placement}
		<div
			class="map-action-bar"
			role="group"
			aria-label="Transfer actions"
		>
			<button
				class="study-kit study-button"
				type="button"
				disabled={moving ||
					!groupPlacementPreview ||
					placementProblem !== undefined}
				onclick={() => void confirmGroupEdit()}
			>
				{placement.operation === "move" ? "Move here" : "Copy here"}
			</button>
			<button
				class="study-kit study-button"
				type="button"
				disabled={moving}
				onclick={cancelMove}
			>
				Cancel
			</button>
		</div>
	{:else if showEditTools && !transferActive}
		<div
			class="map-action-bar"
			role="group"
			aria-label="Map edit tools"
		>
			<button
				class="study-kit study-button area-mode-button"
				aria-label="Remove"
				title="Remove"
				type="button"
				aria-pressed={areaTool === "reclaim"}
				disabled={applyingAreaEdit}
				onclick={() => (areaTool = "reclaim")}
			>
				<MapToolIcon name="remove" />
			</button>

			<button
				class="study-kit study-button area-mode-button"
				aria-label="Place"
				title="Place"
				type="button"
				aria-pressed={areaTool === "place"}
				disabled={applyingAreaEdit}
				onclick={() => (areaTool = "place")}
			>
				<MapToolIcon name="place" />
			</button>
			<button
				class="study-kit study-button area-mode-button"
				aria-label="Ground"
				title="Ground"
				type="button"
				aria-pressed={areaTool === "ground"}
				disabled={applyingAreaEdit}
				onclick={() => (areaTool = "ground")}
			>
				<MapToolIcon name="ground" />
			</button>

			<button
				class="study-kit study-button"
				aria-label="Move"
				title={groupSelection?.move.count
					? `Move (${groupSelection.move.count})`
					: "Move"}
				type="button"
				disabled={groupSelection?.move.status !== "needs-destination" ||
					applyingAreaEdit}
				bind:this={movePickerButton}
				onclick={() => beginGroupEdit("move")}
			>
				<MapToolIcon name="move" />
			</button>
			<button
				class="study-kit study-button"
				aria-label="Copy"
				title={groupSelection?.copy.count
					? `Copy (${groupSelection.copy.count})`
					: "Copy"}
				type="button"
				disabled={groupSelection?.copy.status !== "needs-destination" ||
					applyingAreaEdit}
				bind:this={copyPickerButton}
				onclick={() => beginGroupEdit("copy")}
			>
				<MapToolIcon name="copy" />
			</button>
		</div>
	{/if}
{/snippet}

<h1>Locations</h1>

<!-- Keep the viewport mounted while Contents replaces the inspector so its
     camera, asset and selection survive returning from a nested action. -->
<section
	class="location-inspector"
	aria-label="Location inspector"
	hidden={openChest !== undefined}
>
	<ItemMetadataStatus {model} />

	{#if location}
		<label class="location-picker">
			<span>{captions.location}</span>
			<select
				class="study-input"
				value={location.id}
				disabled={moving || applyingAreaEdit}
				onchange={(event) => {
					selectedId = event.currentTarget.value;
					chosenRemoveFloor = undefined;
					selected = undefined;
					cancelMove();
					area = undefined;
					singleTile = undefined;
					chosenFromFloor = undefined;
					groups = [...defaultObstacleGroups];
					cancelAreaPick();
				}}
			>
				{#each locations as row (row.id)}
					<!-- Keep the save identity selected as translated names arrive. -->
					<option value={row.id}>
						{inspectionLocationLabel(row, locationNames)}
					</option>
				{/each}
			</select>
		</label>

		<div class={["map-workspace", { "has-map": farmMap !== undefined }]}>
			<div class="map-pane">
				{#if farmMap !== undefined}
					<!-- Reserve the viewport and shortcut row as soon as the farm has a map.
					     Loading and errors use the same frame as the interactive map. -->
					<div class="map-frame">
						{#if map}
							<LocationMapViewport
								bind:this={viewport}
								{map}
								{location}
								{selection}
								select={(target) => {
									if (!moving && !applyingAreaEdit && !pickingArea)
										select(target);
								}}
								area={areaOverlay}
								areaPrompt={location.removalTargets === undefined
									? areaPrompt
									: ""}
								{pickingArea}
								{pickAreaTile}
								removalTargets={placement ? [] : removalTargets}
								placementTargets={placement
									? []
									: buildingPreview
										? buildingPreview.tiles.map((tile) => ({
												...tile,
												blocked: buildingPreview?.problem !== undefined,
											}))
										: furniturePreview
											? furniturePreview.tiles.map((tile) => ({
													...tile,
													blocked: furniturePreview?.problem !== undefined,
												}))
											: soilPreview && soilTool.id === "place-clump"
												? soilPreview.tiles.flatMap(clumpFootprint)
												: (soilPreview?.tiles ?? placementPreview.tiles)}
								{floorSwatches}
								{placementArt}
								{buildingPlacement}
								{placement}
								{placementProblem}
								blockedPlacementTiles={groupPlacementPreview?.blockedTiles}
								{pickDestination}
								cancelPicker={() => void cancelPickerFromMap()}
							>
								{#snippet toolbar()}
									{#if location.removalTargets !== undefined}
										{@render selectionActions()}
									{/if}

									{@render mapActions(location.removalTargets !== undefined)}
								{/snippet}
							</LocationMapViewport>
						{:else}
							<p
								class="map-placeholder"
								role="status"
							>
								{mapFailure === undefined
									? "Loading map…"
									: mapErrorMessage(mapFailure)}
							</p>
						{/if}
					</div>

					<details class="keyboard-shortcuts">
						<summary>Keyboard shortcuts</summary>
						<ul>
							<li>
								<kbd>Arrows</kbd>
								Move the tile cursor
							</li>
							<li>
								<kbd>Shift</kbd>
								+
								<kbd>Arrows</kbd>
								Pan the map
							</li>
							<li>
								<kbd>Enter</kbd>
								Select the tile, area corner, or destination
							</li>
							<li>
								<kbd>Escape</kbd>
								Cancel the active picker
							</li>
							<li>
								<kbd>+</kbd>
								/
								<kbd>−</kbd>
								Zoom
							</li>
						</ul>
						<p>Scroll over the map or pinch to zoom.</p>
					</details>
				{:else if location.farmLayout !== undefined}
					<p>
						No map preview is available for this farm layout ({location.farmLayout ||
							captions.emptyLayout}).
					</p>
				{:else}
					<p>This location has no map preview.</p>
				{/if}
			</div>

			<div class="map-tools">
				<div class="tools-content">
					{#if !transferActive && hasTileDetails}
						<div
							class="selection"
							role="region"
							aria-labelledby={tileDetailsId}
							tabindex="-1"
							bind:this={tileDetails}
						>
							{#if selectedObject}
								<strong id={tileDetailsId}>
									{inspectionItemLabel(selectedObject, itemNames)}
								</strong>
								{#if !singleTile}
									<span>
										Tile {selectedObject.x ?? "?"}, {selectedObject.y ?? "?"}
									</span>
								{/if}

								{#if chest?.supported}
									<button
										class="study-kit study-button"
										type="button"
										data-storage-owner={chest.ownerId}
										onclick={() => void showContents(chest.ownerId)}
									>
										Open container
									</button>
								{:else if chest?.reason}
									<span>{chest.reason && restrictionLabel(chest.reason)}</span>
								{/if}
							{:else if selectedBuilding}
								<strong id={tileDetailsId}>
									{buildingLabel(selectedBuilding)}
								</strong>
								{#if !singleTile}
									<span>Tile {selectedBuilding.x}, {selectedBuilding.y}</span>
								{/if}
								<span>
									{selectedBuilding.width} × {selectedBuilding.height} tiles
								</span>
								{#each buildingChests as owner (owner.ownerId)}
									<button
										class="study-kit study-button"
										type="button"
										data-storage-owner={owner.ownerId}
										onclick={() => void showContents(owner.ownerId)}
									>
										Open <span data-sentry-mask="">
											{storageOwnerName(owner, itemNames, locationNames)}
										</span>
									</button>
								{/each}

								{#if selectedBuilding.doors !== undefined}
									<span>Keep both door approaches clear.</span>
								{:else}
									<span>
										{selectedBuilding.moveReason
											? locationProblem(selectedBuilding.moveReason)
											: "Some saved obstacles have unknown footprints."}
									</span>
								{/if}
							{:else if selection?.kind === "tile"}
								<!-- The map strip already shows these coordinates. Keep this
								     label for assistive technology and mapless inspection. -->
								<strong
									id={tileDetailsId}
									hidden={singleTile !== undefined}
								>
									Tile {selection.tile.x}, {selection.tile.y}
								</strong>
							{/if}

							{#each tileObjects as object (object.index)}
								<button
									class="study-kit study-button"
									type="button"
									onclick={() =>
										void inspectRecord({
											kind: "object",
											locationId: location.id,
											objectIndex: object.index,
										})}
								>
									{inspectionItemLabel(object, itemNames)}
								</button>
							{/each}
							<!-- A placed-object selection can jump to a building on the same
				     tile without opening the tile inspector first. -->
							{#if inspectionTile}
								{#each tileBuildings as building (building.index)}
									<button
										class="study-kit study-button"
										type="button"
										onclick={() =>
											void inspectRecord({
												kind: "building",
												locationId: location.id,
												buildingIndex: building.index,
												tile: inspectionTile,
											})}
									>
										{buildingLabel(building)}
									</button>
								{/each}
							{/if}

							<!-- Keep the shared tile details in the current selection so
				     inspecting an object never adds a second navigation step. -->
							{#each tileFurniture as item (item.index)}
								<span>
									{inspectionItemLabel(item, itemNames)} · {item.width} × {item.height}
									tiles
								</span>
							{/each}

							{#each selectedTerrain as marker (marker.id)}
								<span>
									{terrainLabel(marker)}
								</span>
							{/each}
						</div>
					{/if}

					{#if placement?.kind === "picking" && placement.error !== undefined}
						<StudyAlert
							tone="danger"
							live="assertive"
							compact
						>
							<p>
								{placement.error
									? locationFailure(placement.error)
									: "The edit could not be applied."}
							</p>
						</StudyAlert>
					{/if}

					{#if map && location.removalTargets !== undefined && !transferActive}
						{#if groupSelection}
							<div
								class="selection group-selection-summary"
								role="group"
								aria-label="Move and Copy selection"
							>
								{#if groupSelection.members.length > 0}
									<p>
										{Object.entries(groupSelection.counts)
											.filter(([, count]) => count > 0)
											.map(([kind, count]) =>
												groupCount(kind as FarmMoveMember["kind"], count),
											)
											.join(", ")} in selection.
									</p>
								{/if}

								{#if groupSelection.copy.count > 0 && groupSelection.members.some((member) => member.sharedStorage === true)}
									<p>Copied shared chests open the same team inventory.</p>
								{/if}

								{#if groupSelection.members.length === 0 && groupSelection.staying.size === 0}
									<p>No records with known footprints in selection.</p>
								{/if}

								{#if groupSelection.staying.size > 0}
									<p>
										Stays in place:
										{Array.from(
											groupSelection.staying.values(),
											({ marker, count }) =>
												`${count} ${terrainLabel(marker).toLowerCase()}`,
										).join(", ")}.
									</p>
								{/if}

								{#each groupOperations as operation (operation)}
									{#if groupSelection[operation].problems.size > 0}
										{@render placementProblems(
											operation === "move"
												? "Move unavailable"
												: "Copy unavailable",
											groupSelection[operation].problems,
										)}
									{/if}
								{/each}
							</div>
						{/if}

						{#if areaTool === "reclaim"}
							<section
								class="selection area-action-panel"
								aria-label="Remove"
							>
								<fieldset
									class="area-action-palette"
									disabled={applyingAreaEdit}
								>
									<legend>Remove category</legend>

									<div class="sprite-palette">
										{#each removalCategories as category (category.id)}
											<button
												class="study-kit study-button area-mode-button"
												type="button"
												aria-pressed={removalCategory === category.id}
												onclick={() => (removalCategory = category.id)}
											>
												{category.label}
											</button>
										{/each}
									</div>
								</fieldset>

								{#if removalCategory === "obstacles"}
									<fieldset
										class="area-action-palette"
										disabled={areaScope === undefined ||
											pickingArea ||
											applyingAreaEdit}
									>
										<legend>Obstacle presets</legend>
										<div class="sprite-palette">
											{#each targetCounts as group (group.id)}
												<LocationSpriteButton
													name={`${removalLabel(group.id)} (${group.count})`}
													pressed={groups.includes(group.id)}
													sprite={removalSprites[group.id]}
													fallback={removalLabel(group.id).slice(0, 1)}
													choose={() => {
														groups = groups.includes(group.id)
															? groups.filter((id) => id !== group.id)
															: [...groups, group.id];
													}}
												/>
											{/each}
										</div>

										{#if groups.length > 0}
											<p class="palette-summary">
												{targetCounts
													.filter(({ id }) => groups.includes(id))
													.map(
														({ id, count }) => `${removalLabel(id)} (${count})`,
													)
													.join(" · ")}
											</p>
										{/if}
									</fieldset>
								{:else if removalCategory === "flooring" && removeFloorChoices.length > 0}
									<fieldset
										class="area-action-palette"
										disabled={pickingArea || applyingAreaEdit}
									>
										<legend>Materials to remove</legend>

										{@render sourcePalette(
											removeFloorChoices,
											removeFloors,
											(ids) => (chosenRemoveFloor = ids),
										)}
									</fieldset>
								{/if}
								{#if removalCategory === "objects" && protectedObjects.size > 0}
									<details>
										<summary>
											{availableRemoval.length - removalTargets.length} protected
											in selection
										</summary>

										<ul>
											{#each protectedObjects as [reason, count] (reason)}
												<li>{count} × {reason}</li>
											{/each}
										</ul>
									</details>
								{/if}

								<div class="area-action-footer">
									<p
										class="area-action-status"
										role="status"
									>
										{#if pickingArea || areaScope === undefined}
											Select a tile or area to preview removals.
										{:else if removalCategory === "flooring" && removeFloorChoices.length === 0}
											No removable flooring in this selection.
										{:else if removalCategory === "flooring" && removeFloors.length === 0}
											Choose flooring materials to remove.
										{:else if removalCategory === "flooring"}
											{removalTargets.length === 1
												? `${removalTargets.length} flooring tile to remove.`
												: `${removalTargets.length} flooring tiles to remove.`}
										{:else if removalCategory === "objects"}
											{removalTargets.length === 1
												? `${removalTargets.length} object to remove.`
												: `${removalTargets.length} objects to remove.`}
										{:else if groups.length === 0}
											Choose what to remove.
										{:else if removalTargets.length === 0}
											Nothing removable matches this selection.
										{:else}
											{removalTargets.length} selected for removal.
										{/if}
									</p>

									{#if removalConfirmation.description !== ""}
										{#key removalConfirmation}
											<ConfirmAction
												formatError={locationFailure}
												title="Remove selection?"
												description={removalConfirmation.description}
												label="Remove selection"
												triggerClass="study-kit study-button area-action-apply"
												disabled={applyingAreaEdit}
												prepare={() => (confirmedAreaEdit = planRemoval(true))}
												commit={commitConfirmedAreaEdit}
											/>
										{/key}
									{:else}
										<button
											class="study-kit study-button area-action-apply"
											type="button"
											disabled={applyingAreaEdit || removalTargets.length === 0}
											onclick={() => void applyRemoval()}
										>
											{applyingRemoval
												? "Removing…"
												: removalCategory === "flooring"
													? "Remove flooring"
													: removalCategory === "objects"
														? "Remove objects"
														: "Reclaim"}
										</button>
									{/if}
								</div>
							</section>
						{:else if areaTool === "ground"}
							<section
								class="selection area-action-panel"
								aria-label="Ground"
							>
								{#if areaTool === "ground"}
									<fieldset
										class="area-action-palette"
										disabled={applyingAreaEdit}
									>
										<legend>Ground action</legend>

										<div class="sprite-palette">
											{#each soilActions as action (action.id)}
												<button
													class="study-kit study-button area-mode-button"
													type="button"
													aria-pressed={soilTool.id === action.id}
													onclick={() => (groundTool = action)}
												>
													{soilLabel(action.id)}
												</button>
											{/each}
										</div>
									</fieldset>
								{/if}

								{#if areaTool === "ground" && soilTool.id === "plant"}
									<fieldset
										class="area-action-palette"
										disabled={applyingAreaEdit}
									>
										<legend>
											Seed to plant{location.farmSeason
												? ` · ${seedSeason(location.farmSeason)}`
												: ""}
										</legend>

										<ResourceView request={farmSeedsResource.promise}>
											{#snippet loading()}
												<p role="status">Loading seeds…</p>
											{/snippet}
											{#snippet ready(catalog)}
												<div class="sprite-palette">
													{#each farmSeedsForSeason(catalog.choices, location.farmSeason) as seed (seed.id)}
														<LocationSpriteButton
															name={`${seedName(seed)} (${seed.seasons.map(seedSeason).join("/")})`}
															pressed={seed.id === seedId}
															sprite={seedSprite(seed)}
															fallback={seedName(seed)}
															choose={() => (groundSeed = seed)}
														/>
													{/each}
												</div>
											{/snippet}
											{#snippet rejected()}
												<StudyAlert
													tone="danger"
													live="assertive"
													compact
												>
													<p>
														Seeds could not be loaded. Other Ground tools remain
														available.
													</p>
												</StudyAlert>
											{/snippet}
										</ResourceView>

										{#if selectedSeed}
											<p class="palette-summary">
												{seedName(selectedSeed)} · {selectedSeed.seasons
													.map(seedSeason)
													.join("/")}
											</p>
										{/if}
									</fieldset>
								{/if}

								{#if areaTool === "ground" && soilTool.id === "place-clump"}
									<label>
										Large obstacle

										<select
											class="study-input"
											bind:value={groundClumpId}
										>
											<option value="">Choose an obstacle</option>

											{#each farmClumps as clump (clump.id)}
												<option value={clump.id}>{clumpLabel(clump.id)}</option>
											{/each}
										</select>
									</label>
								{/if}

								{#if areaTool === "ground" && vegetationOptions}
									<label>
										{soilTool.id === "plant-grass"
											? "Grass starter"
											: "Tree species"}

										<select
											class="study-input"
											value={vegetationId}
											onchange={(event) => {
												if (soilTool.id === "plant-grass")
													grassStarterId = event.currentTarget.value;
												else if (isFruitTreeAction(soilTool.id))
													fruitTreeId = event.currentTarget.value;
												else wildTreeId = event.currentTarget.value;
											}}
										>
											<option value="">Choose an option</option>

											{#each vegetationOptions as option (option.id)}
												<option value={option.id}>
													{vegetationName(materials, option.name)}
												</option>
											{/each}
										</select>
									</label>
								{/if}

								{#if soilPreview && soilPreview.skipped.size > 0}
									<details>
										<summary>Skipped tiles</summary>

										<ul>
											{#each soilPreview.skipped as [reason, count] (reason)}
												<li>{locationProblem(reason)} ({count})</li>
											{/each}
										</ul>
									</details>
								{/if}

								<div class="area-action-footer">
									<p
										class="area-action-status"
										role="status"
									>
										{#if soilTool.id === "plant" && location.farmSeason === undefined}
											The saved season is unknown.
										{:else if soilTool.id === "plant" && seedId === ""}
											Choose a seed to plant.
										{:else if soilTool.id === "plant" && location.farmSeason !== undefined && soilPreview && [...soilPreview.skipped.keys()].some((reason) => reason.kind === "outOfSeason")}
											This seed cannot be planted in {seedSeason(
												location.farmSeason,
											)}.
										{:else if soilPreview}
											{const eligible = $derived(soilPreview.tiles.length)}
											{const skipped = $derived(
												Array.from(soilPreview.skipped.values()).reduce(
													(sum, count) => sum + count,
													0,
												),
											)}
											{soilTool.id === "remove-crops"
												? eligible === 1
													? `${eligible} crop to remove, ${skipped} skipped.`
													: `${eligible} crops to remove, ${skipped} skipped.`
												: `${eligible} eligible, ${skipped} skipped.`}
										{:else}
											Select a tile or area.
										{/if}
									</p>

									<button
										class="study-kit study-button area-action-apply"
										type="button"
										disabled={applyingAreaEdit || !soilPreview?.tiles.length}
										onclick={() => void applySoil()}
									>
										{applyingSoil ? "Applying…" : soilLabel(soilTool.id)}
									</button>
								</div>
							</section>
						{:else}
							<section
								class="selection area-action-panel"
								aria-label="Place"
							>
								<fieldset
									class="area-action-palette"
									disabled={applyingAreaEdit}
								>
									<legend>Object to place</legend>

									{@render objectPalette(
										placementObjectId,
										chooseObject,
										destinationObjectSearch,
										(query) => (destinationObjectSearch = query),
										"Search placeable objects",
										true,
									)}

									<p class="palette-summary">
										{placementName ?? "Choose an object to place."}
									</p>
								</fieldset>
								{#if selectedFurniture}
									<div class="sprite-palette">
										<button
											class="study-kit study-button"
											type="button"
											disabled={applyingAreaEdit}
											onclick={() => {
												if (placementChoice.kind === "furniture")
													placementChoice = {
														...placementChoice,
														rotation: (placementChoice.rotation + 1) % 4,
													};
											}}
										>
											Rotate
										</button>
										<span>{selectedFurniture.rotation * 90}°</span>
									</div>
								{:else if placementName && !catalogGround && !buildingChoice}
									<fieldset
										class="area-action-palette"
										disabled={areaScope === undefined ||
											pickingArea ||
											applyingAreaEdit}
									>
										<legend>
											{placementChoice.kind === "flooring"
												? "Place flooring"
												: "Place objects"}
										</legend>

										{#if placementChoice.kind === "flooring"}
											<fieldset class="material-group">
												<legend>Placement behavior</legend>

												<div class="sprite-palette">
													{#each placeModes as mode (mode.id)}
														<button
															class="study-kit study-button area-mode-button"
															type="button"
															aria-pressed={placeMode === mode.id}
															onclick={() => (placeMode = mode.id)}
														>
															{mode.label}
														</button>
													{/each}
												</div>
											</fieldset>
										{:else if supportsObjectReplacement}
											<fieldset class="material-group">
												<legend>Placement behavior</legend>

												<div class="sprite-palette">
													{#each objectPlaceModes as mode (mode.id)}
														<button
															class="study-kit study-button area-mode-button"
															type="button"
															aria-pressed={objectPlaceMode === mode.id}
															onclick={() => (objectPlaceMode = mode.id)}
														>
															{mode.label}
														</button>
													{/each}
												</div>
											</fieldset>
										{/if}

										<fieldset class="material-group">
											<legend>Pattern</legend>

											<div class="sprite-palette">
												{#each fillModes as mode (mode.id)}
													<button
														class="study-kit study-button area-mode-button"
														type="button"
														aria-pressed={fillMode === mode.id}
														onclick={() => {
															fillMode = mode.id;
															chosenFromFloor = undefined;
														}}
													>
														{mode.label}
													</button>
												{/each}
											</div>
										</fieldset>

										{#if placementChoice.kind === "flooring" && placeMode === "replace" && sourceChoices.length > 0}
											<fieldset class="material-group">
												<legend>Replace materials</legend>

												{@render sourcePalette(
													sourceChoices,
													fromFloors,
													(ids) => (chosenFromFloor = ids),
												)}
											</fieldset>
										{/if}
										{#if replacingObjects && objectSourceIds.length > 0}
											<fieldset class="material-group">
												<legend>Object to replace</legend>
												{@render objectPalette(
													replaceObjectId,
													(id) => (replaceObjectId = id),
													"",
													undefined,
													"",
													false,
													objectSourceIds,
												)}
											</fieldset>
										{/if}
									</fieldset>
								{/if}
								{#if catalogGround && soilPreview && soilPreview.skipped.size > 0}
									{@render placementProblems(
										"Skipped placements",
										Array.from(
											soilPreview.skipped,
											([reason, count]) =>
												`${locationProblem(reason)} (${count})`,
										),
									)}
								{:else if placementPreview.problems?.length}
									{@render placementProblems(
										"Skipped placements",
										placementPreview.problems,
									)}
								{/if}

								{#snippet placementFooter(defaultsMessage: string | undefined)}
									<!-- Keep the preview in the footer so it never wraps alongside the palette. -->
									<div class="area-action-footer">
										<p
											class="area-action-status"
											role="status"
										>
											{#if pickingArea || areaScope === undefined}
												Select a tile or area to preview placement.
											{:else if buildingChoice}
												{buildingPreview?.problem
													? locationProblem(buildingPreview.problem)
													: (defaultsMessage ?? "Ready to place.")}
											{:else if selectedFurniture}
												{furniturePreview?.problem
													? locationProblem(furniturePreview.problem)
													: "Ready to place."}
											{:else if catalogGround}
												{soilPreview?.tiles.length ?? 0} to place.
											{:else if location.farmOccupancy?.incomplete}
												Some saved objects have unknown footprints.
											{:else if placementChoice.kind === "object" && !selectedPlacementObject}
												Choose an object to place.
											{:else if replacingObjects && objectSourceIds.length === 0}
												No compatible objects in this selection.
											{:else if replacingObjects && !validObjectReplacement}
												Choose an object to replace.
											{:else if placementChoice.kind === "flooring" && placeMode === "replace" && sourceChoices.length === 0}
												No supported flooring matches the selection pattern.
											{:else if placementChoice.kind === "flooring" && placeMode === "replace" && fromFloors.length === 0}
												Choose materials to replace.
											{:else if placementChoice.kind === "flooring" && toFloor === ""}
												Choose a material to place.
											{:else if placementChoice.kind === "flooring" && placeMode === "replace" && fromFloors.every((id) => id === toFloor)}
												Choose a different replacement material.
											{:else}
												{#if additions > 0}
													<span class="preview-add">{additions} to add</span>
												{/if}
												{#if replacements > 0}
													<span class="preview-replace">
														{replacements} to replace
													</span>
												{/if}
												{#if placementPreview.blocked > 0}
													<span>{placementPreview.blocked} blocked</span>
												{/if}
												{#if placementPreview.tiles.length === 0 && placementPreview.blocked === 0}
													No changes in this selection.
												{/if}
											{/if}
										</p>

										{#if replacementConfirmation.description !== ""}
											{#key replacementConfirmation}
												<ConfirmAction
													formatError={locationFailure}
													title="Replace objects?"
													description={replacementConfirmation.description}
													label="Replace objects"
													triggerLabel="Apply"
													triggerClass="study-kit study-button area-action-apply"
													disabled={applyingAreaEdit}
													prepare={() =>
														(confirmedAreaEdit = planPlacement(true))}
													commit={commitConfirmedAreaEdit}
												/>
											{/key}
										{:else}
											<button
												class="study-kit study-button area-action-apply"
												type="button"
												disabled={applyingAreaEdit ||
													!canApplyPlacement ||
													!!defaultsMessage}
												onclick={() => void applyPlacement()}
											>
												{applyingAreaEdit ? "Applying…" : "Apply"}
											</button>
										{/if}
									</div>
								{/snippet}

								<!-- Keep the map and placement choices interactive while the
									Apply footer waits for a building's interior item defaults. -->
								{#if needsPlacementDefaults}
									<ResourceView
										request={itemConstructionResource.indoorItemsPromise}
									>
										{#snippet loading()}
											{@render placementFooter(
												"Loading building item defaults…",
											)}
										{/snippet}
										{#snippet ready()}
											{@render placementFooter(undefined)}
										{/snippet}
										{#snippet rejected()}
											{@render placementFooter(
												"Could not load building item defaults.",
											)}
										{/snippet}
									</ResourceView>
								{:else}
									{@render placementFooter(undefined)}
								{/if}
							</section>
						{/if}
					{/if}
				</div>
			</div>
		</div>

		{#if !transferActive && !pickingArea && (unmappedObjects.length || unmappedBuildings.length)}
			<details>
				<summary>Records without map tiles</summary>
				<div class="selection">
					{#each unmappedObjects as object (object.index)}
						<button
							class="study-kit study-button"
							type="button"
							onclick={() =>
								void inspectRecord({
									kind: "object",
									locationId: location.id,
									objectIndex: object.index,
								})}
						>
							{inspectionItemLabel(object, itemNames)}
						</button>
					{/each}
					{#each unmappedBuildings as building (building.index)}
						<button
							class="study-kit study-button"
							type="button"
							onclick={() =>
								void inspectRecord({
									kind: "building",
									locationId: location.id,
									buildingIndex: building.index,
								})}
						>
							{buildingLabel(building)}
						</button>
					{/each}
				</div>
			</details>
		{/if}
	{:else}
		<p>No saved locations are available.</p>
	{/if}
</section>

{#if openChest}
	<section aria-label="Selected chest contents">
		<button
			bind:this={backButton}
			class="study-kit study-button"
			type="button"
			onclick={() => void closeContents()}
		>
			Back to map
		</button>

		{#key openChest.ownerId}
			<StoragePanel
				{model}
				onlyOwnerId={openChest.ownerId}
			/>
		{/key}
	</section>
{/if}

<style>
	.location-inspector {
		container-type: inline-size;
	}

	.location-picker {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px 12px;
		margin-block-end: 8px;
	}

	.location-picker select {
		inline-size: auto;
		max-inline-size: 100%;
	}

	.map-workspace {
		display: grid;
		gap: 8px;
		align-items: start;
	}

	.map-pane,
	.map-tools {
		min-inline-size: 0;
	}

	.has-map {
		--tile-viewport-height: clamp(240px, 48dvh, 540px);
	}

	.map-frame {
		border: 1px solid #ba8c52;
	}

	/* Match the viewport's height so swapping in the map leaves the tools
	   and the keyboard shortcut row in place. */
	.map-placeholder {
		display: grid;
		place-items: center;
		box-sizing: border-box;
		block-size: var(--tile-viewport-height);
		margin: 0;
		padding: 12px;
		background: #fff0ce;
		color: #311304;
		text-align: center;
	}

	.keyboard-shortcuts {
		margin-block: 6px;
	}

	.keyboard-shortcuts li {
		margin-block: 4px;
	}

	.keyboard-shortcuts kbd {
		display: inline-block;
		min-inline-size: 1.4em;
		padding: 0.1em 0.4em;
		border: 1px solid #946538;
		border-block-end-width: 2px;
		border-radius: 4px;
		background: #fff3d5;
		color: #45290e;
		font:
			600 0.85em/1.3 ui-monospace,
			monospace;
		text-align: center;
		white-space: nowrap;
	}

	.tools-content {
		display: grid;
		gap: 6px;
	}

	/* The overlay sits above the map's fixed controls. Only the buttons
	   receive input, so the gaps between them still pan and select tiles. */
	.map-action-bar {
		position: absolute;
		z-index: 1;
		inset: auto 8px 8px;
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		pointer-events: none;
	}

	.map-action-bar button {
		pointer-events: auto;
		min-inline-size: 44px;
	}

	.map-selection-bar {
		inset: 8px 8px auto;
		align-items: center;
	}

	.selection-chip {
		padding: 4px 8px;
		border: 1px solid #ba8c52;
		background: #fff0ce;
		color: #311304;
	}

	/* Size the layout against the editor's available width. Tool palettes
	   scroll in their own pane so the map stays visible during an edit. */
	@container (min-width: 56rem) {
		.has-map {
			--map-height: clamp(320px, 57dvh, 640px);
			--tile-viewport-height: var(--map-height);
			grid-template-columns: minmax(0, 1fr) minmax(19rem, 28%);
		}

		.has-map .map-tools {
			/* Keep the panel in view while its own settings can still scroll. */
			position: sticky;
			inset-block-start: 8px;
			max-block-size: min(calc(var(--map-height) + 5rem), calc(100dvh - 16px));
			overflow: auto;
			scrollbar-gutter: stable;
		}
	}

	.selection {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
		padding: 8px;
		border: 1px solid #ba8c52;
	}

	button {
		min-height: 44px;
	}

	.group-selection-summary {
		display: grid;
		gap: 4px;
	}

	.group-selection-summary p {
		margin: 0;
	}

	.area-action-panel {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		container-type: inline-size;
	}

	.area-action-footer {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 8px 12px;
		padding-top: 8px;
		border-top: 1px solid #ba8c52;
	}

	.placement-matches {
		max-block-size: 14rem;
		overflow: auto;
		padding: 2px;
	}

	.area-action-status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		margin: 0;
		font-size: 0.85rem;
	}

	.area-action-status span,
	.area-action-apply,
	.area-action-footer :global(.area-action-apply) {
		white-space: nowrap;
	}

	/* A narrow panel gives the summary its own row and keeps the action
	   full width. Preview counts can change without squeezing the button. */
	@container (max-width: 28rem) {
		.area-action-footer {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.area-action-palette {
		min-inline-size: 0;
	}

	.material-group {
		border: 0;
		margin: 0 0 8px;
		padding: 0;
		min-inline-size: 0;
	}

	.sprite-palette {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	/* Change the pressed surface within the existing button bounds so mode
	   changes keep the palette and preview controls in place. */
	.area-mode-button[aria-pressed="true"] {
		--button-ink: #183e3a;
		--button-border: #37797c;
		--button-surface: #d4e9df;
		--button-hover: #e2f2e9;
		--button-top: #b5d2c8;
		--button-bottom: #92bab0;
	}

	/* Match the preview colors while keeping the text readable on the panel. */
	.preview-add {
		border-bottom: 3px solid #35bdc2;
	}

	.preview-replace {
		border-bottom: 3px solid #ba67d2;
	}

	.palette-summary {
		margin: 6px 0 0;
		font-size: 0.85rem;
	}

	label {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-block: 8px;
	}

	select,
	input {
		max-width: 100%;
	}
</style>
