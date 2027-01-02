<script lang="ts">
	import { type Snippet, untrack } from "svelte";
	import { SvelteMap } from "svelte/reactivity";

	import { asset } from "$app/paths";
	import { getResources } from "$lib/editor/resources.svelte.ts";
	import { readBuildingSprite } from "$lib/ui/art/building-sprite.ts";
	import {
		type BuildingSprites,
		buildingSpritesResource,
	} from "$lib/ui/art/building-sprites.ts";
	import { uiAtlases } from "$lib/ui/art/uiAssets.ts";
	import ResourceView from "$lib/ui/kit/ResourceView.svelte";
	import TileViewport from "$lib/ui/viewport/TileViewport.svelte";

	import BackpackItemVisual from "../inventory/BackpackItemVisual.svelte";
	import type { FlooringPlacementTile } from "./flooring.ts";
	import {
		type FarmGroupOperation,
		farmMoveCells,
		type FarmMoveMember,
	} from "./group-move.ts";
	import {
		inspectionItemLabel,
		memberLabel,
		terrainLabel,
	} from "./i18n/inspection.svelte.ts";
	import {
		furnitureAtTile,
		type LocationInspection,
		objectMapTile,
	} from "./inspection.ts";
	import type { MapSelection, MapTile } from "./interaction.ts";
	import type { LocationMap } from "./map.ts";
	import MapToolIcon from "./MapToolIcon.svelte";
	import type { RemovalTarget, TileArea } from "./removal.ts";
	import type { TerrainMarker } from "./terrain.ts";
	import { clumpFrame, type WorldFrame } from "./world-art.ts";

	const resources = getResources();

	let {
		map,
		location,
		selection,
		select,
		placement,
		placementProblem,
		blockedPlacementTiles,
		area,
		areaPrompt,
		pickingArea,
		pickAreaTile,
		removalTargets,
		placementTargets,
		placementArt,
		buildingPlacement,
		floorSwatches,
		pickDestination,
		cancelPicker,
		toolbar,
	}: {
		map: LocationMap;
		location: LocationInspection;
		selection: MapSelection | null;
		select: (target: MapSelection) => void;
		placement: {
			members: readonly FarmMoveMember[];
			operation: FarmGroupOperation;
			anchor: MapTile;
			candidate: MapTile | null;
		} | null;
		placementProblem: string | undefined;
		blockedPlacementTiles: ReadonlySet<string> | undefined;
		area: TileArea | undefined;
		areaPrompt: string;
		pickingArea: boolean;
		pickAreaTile: (tile: MapTile) => void;
		removalTargets: readonly RemovalTarget[];
		placementTargets: readonly (FlooringPlacementTile & {
			blocked?: boolean;
		})[];
		buildingPlacement?: BuildingArtTarget | undefined;
		placementArt: readonly (MapTile & { frames: readonly WorldFrame[] })[];
		floorSwatches: ReadonlyMap<string, { x: number; y: number }> | undefined;
		pickDestination: (tile: MapTile | null) => void;
		cancelPicker: () => void;
		toolbar?: Snippet;
	} = $props();

	const { buildingLabel, buildingName } = $derived(
		await resources.buildingLabels,
	);

	const itemNames = $derived(await resources.itemNames);

	// Canvas bindings can arrive after the localized scene resolves.
	let viewport = $state<ReturnType<typeof TileViewport>>();
	let background = $state<HTMLCanvasElement>();
	const keyboardHintId = $props.id();
	let mapFocused = $state(false);
	let cursor = $state.raw<MapTile>();

	const furnitureSheet = asset("assets/furniture.png");
	const craftableSheet = asset(uiAtlases.craftables.path);
	// Only objects with a selectable tile can participate in map hit testing.
	const markers = $derived(
		location.objects.flatMap((object) => {
			const tile = objectMapTile(object, map);
			return tile ? [{ object, ...tile, frame: objectFrame(object) }] : [];
		}),
	);
	/** The inventory atlas carries the idle world frame for simple craftables. */
	function objectFrame(
		object: LocationInspection["objects"][number],
	): WorldFrame | undefined {
		if (object.worldFrame) return object.worldFrame;
		const visual = object.visual;
		if (
			visual?.sheet !== /* @wc-ignore */ "Craftables.png" ||
			visual.layers.length !== 1 ||
			visual.layers[0]?.tint !== undefined ||
			visual.sourceRect.width !== 16 ||
			visual.sourceRect.height !== 32
		)
			return undefined;
		const { x, y, width, height } = visual.sourceRect;
		return {
			url: craftableSheet,
			sourceX: x,
			sourceY: y,
			width,
			height,
			offsetX: 0,
			offsetY: -1,
		};
	}
	// Saved terrain is separate from both the base raster and Reclaim targets.
	const terrainMarkers = $derived(
		(location.terrain ?? [])
			.filter(
				({ x, y, width, height }) =>
					x >= 0 &&
					y >= 0 &&
					x + width <= map.width &&
					y + height <= map.height,
			)
			.map((marker) =>
				marker.clumpSprite === undefined
					? marker
					: {
							...marker,
							frames: [
								clumpFrame(marker.clumpSprite, asset(uiAtlases.objects.path)),
							],
						},
			),
	);
	// Workspace sheets can be missing from a partial export. Keep the
	// existing marker or icon until its world sheet has loaded.
	const loadedWorldSheets = new SvelteMap<string, boolean>();
	$effect(() => {
		const urls = new Set([
			...terrainMarkers.flatMap(
				({ frames }) => frames?.map(({ url }) => url) ?? [],
			),
			...markers.flatMap(({ object }) =>
				object.worldFrame ? [object.worldFrame.url] : [],
			),
		]);
		const listeners = new AbortController();
		for (const url of urls) {
			if (untrack(() => loadedWorldSheets.has(url))) continue;
			const image = new Image();
			image.addEventListener("load", () => loadedWorldSheets.set(url, true), {
				once: true,
				signal: listeners.signal,
			});
			image.addEventListener("error", () => loadedWorldSheets.set(url, false), {
				once: true,
				signal: listeners.signal,
			});
			image.src = url;
		}
		return () => listeners.abort();
	});

	const terrainWithArt = $derived(
		terrainMarkers
			.filter(
				({ frames }) =>
					frames?.some(({ url }) => loadedWorldSheets.get(url) === true) ===
					true,
			)
			.sort(
				(a, b) =>
					Number(a.kind !== "grass") - Number(b.kind !== "grass") || a.y - b.y,
			),
	);
	const terrainArtIds = $derived(new Set(terrainWithArt.map(({ id }) => id)));

	const selectedMarker = $derived(
		selection?.kind === "object"
			? markers.find(({ object }) => object.index === selection.objectIndex)
			: undefined,
	);
	// World sprites use 16 source pixels per tile and can overhang the
	// footprint. Keep both rectangles so roof hits never affect placement.
	const spriteScale = $derived(map.tileSize / 16);
	const buildings = $derived(location.buildings ?? []);
	type BuildingArtTarget = MapTile & {
		name: string;
		width: number;
		height: number;
	};
	function buildingFrame(
		catalog: BuildingSprites,
		building: BuildingArtTarget,
	): WorldFrame | undefined {
		const sprite = readBuildingSprite(
			catalog,
			building.name,
			location.greenhouseRepaired,
		);
		if (!sprite) return undefined;
		return {
			url: sprite.url,
			sourceX: sprite.x,
			sourceY: sprite.y,
			width: sprite.width,
			height: sprite.height,
			offsetX: (building.width - sprite.width / 16) / 2,
			offsetY: building.height - sprite.height / 16,
		};
	}
	// Candidate coordinates change while dragging. Resolve each source by its
	// saved index without scanning the entire map again for every member.
	const ghostSources = $derived({
		buildings: new Map(buildings.map((item) => [item.index, item])),
		furniture: new Map(location.furniture?.map((item) => [item.index, item])),
		objects: new Map(location.objects.map((item) => [item.index, item])),
		terrain: new Map(terrainMarkers.map((item) => [item.id, item])),
	});

	// The farmhouse footprint includes porch tiles. Saved props on those tiles
	// stand in front of the farmhouse art even when their anchor row is higher.
	function porchDepth(x: number, y: number, depth: number) {
		const house = buildings.find(
			(building) =>
				building.name === /* @wc-ignore */ "Farmhouse" &&
				x >= building.x &&
				x < building.x + building.width &&
				y >= building.y &&
				y < building.y + building.height,
		);
		return house ? Math.max(depth, house.y + house.height - 1) : depth;
	}
	// Sort by the front row of each saved footprint, including multi-tile
	// buildings and furniture. Sprite overhang does not change depth.
	const foreground = $derived(
		[
			...buildings.map((building) => ({
				kind: "building" as const,
				key: `building:${building.index}`,
				depth: building.y + building.height - 1,
				building,
			})),
			...(location.furniture ?? []).map((item) => ({
				kind: "furniture" as const,
				key: `furniture:${item.index}`,
				depth: porchDepth(item.x, item.y, item.y + item.height - 1),
				item,
			})),
			...terrainWithArt.flatMap((marker) =>
				(marker.frames ?? []).flatMap((frame, index) =>
					frame.tallSapling === true
						? [
								{
									kind: "sapling" as const,
									key: `${marker.id}:${index}`,
									marker,
									frame,
									y: marker.y,
									depth: marker.y,
								},
							]
						: [],
				),
			),
			...markers.map((marker) => ({
				...marker,
				kind: "object" as const,
				key: `object:${marker.object.index}`,
				depth: porchDepth(marker.x, marker.y, marker.y),
			})),
		].sort((a, b) => a.depth - b.depth),
	);

	const selectedBuilding = $derived(
		selection?.kind === "building"
			? buildings.find((building) => building.index === selection.buildingIndex)
			: undefined,
	);
	const selectedTile = $derived(
		selection?.kind === "tile"
			? selection.tile
			: (selectedBuilding ?? selectedMarker),
	);

	$effect(() => {
		background?.getContext("2d")?.drawImage(map.canvas, 0, 0);
	});

	$effect(() => {
		// Tracking the selection itself allows reselecting a list row to reveal
		// it again. Camera movement and republished marker data stay untracked.
		if (!selection || !viewport) return;
		untrack(() => {
			if (selectedTile) viewport?.revealTile(selectedTile);
		});
	});

	/** Focus the map after an inspector action starts keyboard picking. */
	export function focusMap() {
		viewport?.focus();
	}

	function tapTile(tile: MapTile) {
		cursor = tile;
		if (pickingArea) {
			pickAreaTile(tile);
			return;
		}
		if (placement) {
			pickDestination(tile);
			return;
		}
		const matches = markers.filter(({ x, y }) => x === tile.x && y === tile.y);
		// Placed objects keep hit priority on their own tile. Furniture overlapping
		// a building opens the tile inspector so both records stay reachable.
		const furnitureHit =
			furnitureAtTile(location.furniture ?? [], tile).length > 0;
		// A lone building footprint otherwise selects the building.
		const buildingMatches = buildings.filter(
			(building) =>
				tile.x >= building.x &&
				tile.x < building.x + building.width &&
				tile.y >= building.y &&
				tile.y < building.y + building.height,
		);
		// Roofs participate only when their artwork is already available. A
		// synchronous peek keeps tile selection independent of asset timing.
		const catalog =
			matches.length === 0 &&
			!furnitureHit &&
			buildingMatches.length === 0 &&
			buildings.length > 0
				? buildingSpritesResource.ready
				: undefined;
		const roofMatches =
			catalog === undefined
				? []
				: buildings.filter((row) => {
						const frame = buildingFrame(catalog, row);
						if (!frame) return false;
						const x = row.x + frame.offsetX;
						return (
							tile.x + 1 > x &&
							tile.x < x + frame.width / 16 &&
							tile.y + 1 > row.y + frame.offsetY &&
							tile.y < row.y
						);
					});
		const buildingsHit =
			buildingMatches.length > 0 ? buildingMatches : roofMatches;
		const building =
			matches.length === 0 && !furnitureHit && buildingsHit.length === 1
				? buildingsHit[0]
				: undefined;
		if (building) {
			select({
				kind: "building",
				locationId: location.id,
				buildingIndex: building.index,
				tile,
			});
			return;
		}
		// Ambiguous tiles stay selected as tiles. The inspector lists all matching records.
		const object = matches.length === 1 ? matches[0]?.object : undefined;
		select(
			object
				? { kind: "object", locationId: location.id, objectIndex: object.index }
				: { kind: "tile", locationId: location.id, tile },
		);
	}

	// Announce a concise occupant name while the visible cursor moves. Tile
	// activation still opens the inspector for every overlapping record.
	const cursorOccupant = $derived.by(() => {
		if (!mapFocused || !cursor) return undefined;
		const tile = cursor;
		const item =
			markers.find(({ x, y }) => x === tile.x && y === tile.y)?.object ??
			furnitureAtTile(location.furniture ?? [], tile)[0];
		if (item) return inspectionItemLabel(item, itemNames);

		// Footprints can span multiple tiles. Give buildings precedence over
		// the terrain beneath them, just as for the visible map.
		const coversCursor = ({
			x,
			y,
			width,
			height,
		}: MapTile & { width: number; height: number }) =>
			tile.x >= x && tile.x < x + width && tile.y >= y && tile.y < y + height;
		const building = buildings.find(coversCursor);
		if (building) return buildingLabel(building);
		const marker = terrainMarkers.find(coversCursor);
		return marker && terrainLabel(marker);
	});

	function focusChanged(focused: boolean) {
		mapFocused = focused;
		// Start at the current selection when possible, or at the visible
		// center. The cursor can then move independently of the selection.
		if (focused && viewport) cursor ??= selectedTile ?? viewport.centerTile();
	}

	function mapEditKey(event: KeyboardEvent) {
		if (event.key === /* @wc-ignore */ "Escape" && (placement || pickingArea)) {
			event.preventDefault();
			cancelPicker();
		} else if (event.key === /* @wc-ignore */ "Enter") {
			event.preventDefault();
			// Holding Enter must not pick both corners or repeat an activation.
			if (!event.repeat && viewport) tapTile(cursor ?? viewport.centerTile());
		}
	}

	function stepTile(direction: MapTile) {
		// Reveal newly focused tiles without changing the selection or
		// destination preview. Enter shares the same dispatch as a pointer tap.
		if (!viewport) return false;
		const current = cursor ?? viewport.centerTile();
		const tile = {
			x: Math.min(map.width - 1, Math.max(0, current.x + direction.x)),
			y: Math.min(map.height - 1, Math.max(0, current.y + direction.y)),
		};
		cursor = tile;
		viewport.revealTile(tile, "whole");
		return true;
	}
</script>

{#snippet worldArt(
	x: number,
	y: number,
	frame: WorldFrame,
	kind: string,
	name: string,
)}
	<div
		class={["world-art", { flipped: frame.flipped === true }]}
		data-world-art={kind}
		data-world-name={name}
		style:left={`${(x + frame.offsetX) * map.tileSize}px`}
		style:top={`${(y + frame.offsetY) * map.tileSize}px`}
		style:width={`${frame.width}px`}
		style:height={`${frame.height}px`}
		style:--sprite={`url("${frame.url}")`}
		style:--sprite-position={`${-frame.sourceX}px ${-frame.sourceY}px`}
		style:--sprite-scale={spriteScale}
	></div>
{/snippet}

{#snippet buildingArt(
	building: BuildingArtTarget,
	dx: number,
	dy: number,
	kind: "building" | "preview",
)}
	<ResourceView request={buildingSpritesResource.promise}>
		{#snippet ready(catalog)}
			{const frame = $derived(buildingFrame(catalog, building))}

			{#if frame}
				{@render worldArt(
					building.x + dx,
					building.y + dy,
					frame,
					kind,
					building.name,
				)}
			{/if}
		{/snippet}
		{#snippet rejected()}
			<!-- The saved footprint or placement outline still represents the building. -->
		{/snippet}
	</ResourceView>
{/snippet}

{#snippet scene()}
	<div
		style:--tile-size={`${map.tileSize}px`}
		style:--floor-image={`url(${asset("assets/farm-maps/Flooring.png")})`}
		style:--soil-image={`url(${asset("assets/farm-maps/hoeDirt.png")})`}
	>
		<canvas
			bind:this={background}
			width={map.canvas.width}
			height={map.canvas.height}
		></canvas>

		{#each terrainMarkers.filter(({ id }) => !terrainArtIds.has(id)) as marker (marker.id)}
			{const swatch = $derived(
				marker.material === undefined
					? undefined
					: floorSwatches?.get(marker.material),
			)}
			<div
				class={[
					"terrain-marker",
					{
						planted: marker.planted === true,
						"hidden-soil": marker.hiddenSoil === true,
						"watered-soil": marker.soil?.moisture === 1,
						swatch: swatch !== undefined,
					},
				]}
				data-terrain={marker.kind}
				style:--floor-position={swatch
					? `${-swatch.x}px ${-swatch.y}px`
					: undefined}
				style:left={`${marker.x * map.tileSize}px`}
				style:top={`${marker.y * map.tileSize}px`}
				style:width={`${marker.width * map.tileSize}px`}
				style:height={`${marker.height * map.tileSize}px`}
			></div>
		{/each}

		<!-- Keep grounded terrain art opaque below the placed objects. -->
		{#each terrainWithArt as marker (marker.id)}
			{#each marker.frames ?? [] as frame, index (index)}
				{#if !frame.canopy && !frame.tallSapling}
					{@render worldArt(
						marker.x,
						marker.y,
						frame,
						marker.kind,
						marker.label,
					)}
				{/if}
			{/each}
		{/each}

		<div class="grid"></div>

		{#if area}
			<div
				class="area-outline"
				style:left={`${area.left * map.tileSize}px`}
				style:top={`${area.top * map.tileSize}px`}
				style:width={`${(area.right - area.left + 1) * map.tileSize}px`}
				style:height={`${(area.bottom - area.top + 1) * map.tileSize}px`}
			></div>
		{/if}
		{#each removalTargets as target (`${target.collection}:${target.index}`)}
			<div
				class="removal-target"
				style:left={`${target.area.left * map.tileSize}px`}
				style:top={`${target.area.top * map.tileSize}px`}
				style:width={`${(target.area.right - target.area.left + 1) * map.tileSize}px`}
				style:height={`${(target.area.bottom - target.area.top + 1) * map.tileSize}px`}
			></div>
		{/each}

		{#each foreground as entry (entry.key)}
			{#if entry.kind === "building"}
				{const { building } = $derived(entry)}
				<div
					class="building-footprint"
					style:left={`${building.x * map.tileSize}px`}
					style:top={`${building.y * map.tileSize}px`}
					style:width={`${building.width * map.tileSize}px`}
					style:height={`${building.height * map.tileSize}px`}
				>
					<span class="footprint-label">{buildingLabel(building)}</span>
				</div>

				{@render buildingArt(building, 0, 0, "building")}
			{:else if entry.kind === "furniture"}
				{const { item } = $derived(entry)}
				{#if item.sprite}
					{const sprite = $derived(item.sprite)}
					{@render worldArt(
						item.x,
						item.y,
						{
							...sprite,
							url: furnitureSheet,
							offsetX: sprite.x - item.x,
							offsetY: sprite.y - item.y,
						},
						"furniture",
						item.name,
					)}
				{:else}
					<div
						class="furniture-footprint"
						data-furniture={item.name}
						style:left={`${item.x * map.tileSize}px`}
						style:top={`${item.y * map.tileSize}px`}
						style:width={`${item.width * map.tileSize}px`}
						style:height={`${item.height * map.tileSize}px`}
					>
						<span class="footprint-label">
							{inspectionItemLabel(item, itemNames)}
						</span>
					</div>
				{/if}
			{:else if entry.kind === "sapling"}
				{@render worldArt(
					entry.marker.x,
					entry.y,
					entry.frame,
					entry.marker.kind,
					entry.marker.label,
				)}
			{:else}
				{const { object, x, y, frame } = $derived(entry)}
				{#if frame && (!object.worldFrame || loadedWorldSheets.get(frame.url))}
					{@render worldArt(x, y, frame, "object", object.name)}
				{:else}
					<div
						class="marker"
						style:left={`${x * map.tileSize}px`}
						style:top={`${y * map.tileSize}px`}
					>
						{#if object.visual}
							<BackpackItemVisual
								visual={object.visual}
								size={map.tileSize}
							/>
						{:else}
							<!-- Keep unsprited records pickable without hiding the map under icons. -->
							<span class="unknown-marker"></span>
						{/if}
					</div>
				{/if}
			{/if}
		{/each}

		<!-- Composite crowns together before applying opacity so overlapping
		     trees cannot build up opacity. Selection and edit overlays stay above. -->
		<div class="canopy-layer">
			{#each terrainWithArt as marker (marker.id)}
				{#each marker.frames ?? [] as frame, index (index)}
					{#if frame.canopy}
						{@render worldArt(
							marker.x,
							marker.y,
							frame,
							marker.kind,
							marker.label,
						)}
					{/if}
				{/each}
			{/each}
		</div>

		<!-- Mark the matching tiles above scenery so previews stay readable
		     wherever a placed object or canopy overlaps a path. -->
		{#each placementTargets as tile (`${tile.x},${tile.y}`)}
			<div
				class={[
					"flooring-target",
					{
						replace: tile.previous !== undefined,
						blocked: tile.blocked === true,
					},
				]}
				style:left={`${tile.x * map.tileSize}px`}
				style:top={`${tile.y * map.tileSize}px`}
			></div>
		{/each}

		<!-- Ghost art adds orientation and identity without intercepting taps.
		     The footprint overlay remains the source of collision feedback. -->
		<div
			class="placement-ghosts"
			aria-hidden="true"
		>
			{#if placement?.candidate}
				{const dx = $derived(placement.candidate.x - placement.anchor.x)}
				{const dy = $derived(placement.candidate.y - placement.anchor.y)}
				{#each placement.members as member (`${member.kind}:${member.index}`)}
					{#if member.kind === "furniture"}
						{const item = $derived(ghostSources.furniture.get(member.index))}
						{#if item?.sprite}
							{const sprite = $derived(item.sprite)}
							{@render worldArt(
								item.x + dx,
								item.y + dy,
								{
									...sprite,
									url: furnitureSheet,
									offsetX: sprite.x - item.x,
									offsetY: sprite.y - item.y,
								},
								"preview",
								item.name,
							)}
						{/if}
					{:else if member.kind === "building"}
						{const item = $derived(ghostSources.buildings.get(member.index))}

						{#if item}
							{@render buildingArt(item, dx, dy, "preview")}
						{/if}
					{:else if member.kind === "object"}
						{const item = $derived(ghostSources.objects.get(member.index))}
						{#if item}
							{const frame = $derived(objectFrame(item))}
							{#if frame && (!item.worldFrame || loadedWorldSheets.get(frame.url))}
								{@render worldArt(
									member.x + dx,
									member.y + dy,
									frame,
									"preview",
									item.name,
								)}
							{:else if item.visual}
								<div
									class="marker"
									style:left={`${(member.x + dx) * map.tileSize}px`}
									style:top={`${(member.y + dy) * map.tileSize}px`}
								>
									<BackpackItemVisual
										visual={item.visual}
										size={map.tileSize}
									/>
								</div>
							{/if}
						{/if}
					{:else}
						{const prefix = $derived(
							member.kind === "clump"
								? "clump"
								: member.kind === "large-terrain"
									? "bush"
									: "terrain",
						)}
						{const marker = $derived(
							ghostSources.terrain.get(`${prefix}:${member.index}`),
						)}
						{#if marker}
							{#each marker.frames ?? [] as frame, index (index)}
								{@render worldArt(
									marker.x + dx,
									marker.y + dy,
									frame,
									"preview",
									marker.label,
								)}
							{/each}
							{const swatch = $derived(
								marker.material === undefined
									? undefined
									: floorSwatches?.get(marker.material),
							)}
							{#if swatch}
								{@render worldArt(
									marker.x + dx,
									marker.y + dy,
									{
										url: asset("assets/farm-maps/Flooring.png"),
										sourceX: swatch.x,
										sourceY: swatch.y,
										width: 16,
										height: 16,
										offsetX: 0,
										offsetY: 0,
									},
									"preview",
									marker.label,
								)}
							{/if}
						{/if}
					{/if}
				{/each}
			{:else if !placement}
				{#if buildingPlacement}
					{@render buildingArt(buildingPlacement, 0, 0, "preview")}
				{/if}

				{#each placementArt as tile (`${tile.x},${tile.y}`)}
					{#each tile.frames as frame, index (index)}
						{@render worldArt(tile.x, tile.y, frame, "preview", "")}
					{/each}
				{/each}
			{/if}
		</div>

		{#if placement}
			<!-- Show the full group at its source, including any coop clipped by the selection. -->
			{#each placement.members as member (`${member.kind}:${member.index}`)}
				<div
					class="selected"
					style:left={`${member.x * map.tileSize}px`}
					style:top={`${member.y * map.tileSize}px`}
					style:width={`${member.width * map.tileSize}px`}
					style:height={`${member.height * map.tileSize}px`}
				></div>
			{/each}

			{#if placement.candidate}
				{#each farmMoveCells(placement.members, placement.anchor, placement.candidate, map) as cell (`${cell.member.kind}:${cell.member.index}:${cell.x},${cell.y}`)}
					<div
						class={[
							"candidate",
							{
								"door-approach": cell.door,
								blocked:
									blockedPlacementTiles?.has(`${cell.x},${cell.y}`) === true,
							},
						]}
						style:left={`${cell.x * map.tileSize}px`}
						style:top={`${cell.y * map.tileSize}px`}
					></div>
				{/each}
			{/if}
		{/if}

		{#if selectedTile}
			<div
				class="selected"
				style:left={`${selectedTile.x * map.tileSize}px`}
				style:top={`${selectedTile.y * map.tileSize}px`}
				style:width={selectedBuilding
					? `${selectedBuilding.width * map.tileSize}px`
					: undefined}
				style:height={selectedBuilding
					? `${selectedBuilding.height * map.tileSize}px`
					: undefined}
			></div>
			{#each selectedBuilding?.doors ?? [] as door (`${door.x},${door.y}`)}
				<div
					class="selected door-approach"
					style:left={`${(selectedTile.x + door.x) * map.tileSize}px`}
					style:top={`${(selectedTile.y + door.y) * map.tileSize}px`}
				></div>
			{/each}
		{/if}
		{#if mapFocused && cursor}
			<div
				class="selected keyboard-cursor"
				style:left={`${cursor.x * map.tileSize}px`}
				style:top={`${cursor.y * map.tileSize}px`}
			></div>
		{/if}
	</div>
{/snippet}

{#snippet overlay()}
	<div
		class="keyboard-status"
		role="status"
	>
		{#if mapFocused && cursor}
			{#if cursorOccupant}
				Tile {cursor.x}, {cursor.y}. {cursorOccupant}.
			{:else}
				Tile {cursor.x}, {cursor.y}.
			{/if}
		{/if}
	</div>
	{#if areaPrompt}
		<div
			class="placement-status"
			role="status"
		>
			{areaPrompt}
		</div>
	{/if}

	{#if placement}
		<!-- Keep feedback in the viewport while a finger covers the candidate.
		     The status never captures a gesture or changes the map's dimensions. -->
		<div
			class="placement-status"
			role="status"
		>
			<strong>
				{#if placement.members.length === 1 && placement.members[0]}
					{const name = $derived(
						memberLabel(
							placement.members[0],
							location,
							itemNames,
							buildingName,
						),
					)}
					{placement.operation === "move" ? `Move ${name}` : `Copy ${name}`}
				{:else}
					{placement.operation === "move"
						? `Move ${placement.members.length} items`
						: `Copy ${placement.members.length} items`}
				{/if}
			</strong>
			{#if placement.candidate}
				<span>Tile {placement.candidate.x}, {placement.candidate.y}</span>
				{#if placementProblem}<span>
						{placementProblem} Choose another tile.
					</span>{/if}
			{:else}
				<span>Choose the top-left destination tile.</span>
			{/if}
		</div>
	{/if}
{/snippet}

<!-- Keep editor controls outside the gesture target so clicking a tool
     cannot start a drag or select the tile under it. -->
<div class="map-surface">
	<TileViewport
		bind:this={viewport}
		width={map.width}
		height={map.height}
		tileSize={map.tileSize}
		label="Farm map"
		describedBy={keyboardHintId}
		onFocusChange={focusChanged}
		{scene}
		{overlay}
		onTile={tapTile}
		onKey={mapEditKey}
		onTileArrow={stepTile}
	/>

	<div
		class="zoom-controls"
		aria-label="Map zoom"
		role="group"
	>
		<button
			class="study-kit study-button"
			type="button"
			onclick={() => viewport?.zoomFromCenter(0.8)}
			aria-label="Zoom out"
			title="Zoom out"
		>
			<MapToolIcon name="zoom-out" />
		</button>
		<button
			class="study-kit study-button"
			type="button"
			onclick={() => viewport?.fit()}
			aria-label="Fit map"
			title="Fit map"
		>
			<MapToolIcon name="fit-map" />
		</button>
		<button
			class="study-kit study-button"
			type="button"
			onclick={() => viewport?.zoomFromCenter(1.25)}
			aria-label="Zoom in"
			title="Zoom in"
		>
			<MapToolIcon name="zoom-in" />
		</button>
	</div>

	{@render toolbar?.()}
</div>

<p
	id={keyboardHintId}
	class="keyboard-status"
>
	Arrow keys move the tile cursor. Enter selects. Escape cancels a picker.
</p>

<style>
	.map-surface {
		position: relative;
	}

	.keyboard-status {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.keyboard-cursor {
		z-index: 4;
		outline: 2px dashed white;
		outline-offset: -2px;
	}

	canvas {
		display: block;
		max-width: none;
		image-rendering: pixelated;
	}

	.grid {
		position: absolute;
		inset: 0;
		background-image:
			linear-gradient(to right, #211b183d 1px, transparent 1px),
			linear-gradient(to bottom, #211b183d 1px, transparent 1px);
		background-size: var(--tile-size) var(--tile-size);
	}

	.marker,
	.candidate,
	.selected {
		position: absolute;
		width: var(--tile-size);
		height: var(--tile-size);
	}

	.unknown-marker {
		position: absolute;
		inset: 25%;
		background: #fff2a9;
		border: 1px solid #30271e;
		border-radius: 50%;
		box-sizing: border-box;
	}

	.selected {
		box-sizing: border-box;
		border: 2px solid #fff2a9;
		box-shadow: 0 0 0 1px #30271e;
	}

	/* Use different silhouettes for saved terrain so the preview tint can
	   remain a separate overlay with a single meaning. */
	.terrain-marker {
		position: absolute;
		--marker-shape: 18%;
		--marker-fill: #877461;
	}

	.terrain-marker::after {
		content: "";
		position: absolute;
		inset: 12%;
		border: 1px solid #33271c;
		border-radius: var(--marker-shape);
		background: var(--marker-fill);
	}

	.terrain-marker[data-terrain="grass"] {
		--marker-shape: 70% 18%;
		--marker-fill: #8bbf4a;
	}

	.terrain-marker[data-terrain="tree"],
	.terrain-marker[data-terrain="bush"] {
		--marker-shape: 50%;
		--marker-fill: #39783d;
	}

	.terrain-marker[data-terrain="fruit-tree"],
	.terrain-marker[data-terrain="giant-crop"] {
		--marker-shape: 50%;
		--marker-fill: #74629f;
	}

	.terrain-marker[data-terrain="flooring"],
	.terrain-marker[data-terrain="soil"]:not(.hidden-soil) {
		image-rendering: pixelated;
	}

	/* Keep a visible fallback for missing swatches, and let mapped paths
	   blend with the ground through transparent pixels in the atlas. */
	.terrain-marker[data-terrain="flooring"]:not(.swatch) {
		background-color: #a7967d;
	}

	.terrain-marker[data-terrain="flooring"].swatch {
		background: var(--floor-image) no-repeat var(--floor-position);
	}

	.terrain-marker[data-terrain="soil"]:not(.hidden-soil) {
		background: #9b5d2f var(--soil-image) no-repeat;
	}

	.terrain-marker[data-terrain="soil"].watered-soil {
		background-color: #62402c;
		background-blend-mode: multiply;
	}

	.terrain-marker[data-terrain="flooring"]::after,
	.terrain-marker[data-terrain="soil"]::after {
		content: none;
	}

	.terrain-marker.planted::after {
		content: "";
		inset: 22% 30%;
		border-radius: 8% 68%;
		background: #71b942;
	}

	.area-outline,
	.removal-target {
		position: absolute;
		box-sizing: border-box;
		border: 1px solid;
	}

	.area-outline {
		border-color: #97d8ff;
		background: #3799c52e;
	}

	.removal-target {
		z-index: 1;
		border-color: #ffb9a5;
		background: #972d2370;
	}

	.building-footprint {
		position: absolute;
		box-sizing: border-box;
		border: 1px dashed #664621;
		background: #a87d4444;
	}

	.placement-ghosts {
		position: absolute;
		inset: 0;
		z-index: 2;
		opacity: 0.55;
		pointer-events: none;
	}

	.flooring-target {
		position: absolute;
		z-index: 1;
		width: var(--tile-size);
		height: var(--tile-size);
		box-sizing: border-box;
		border: 1px solid #b0fcff;
		background: #35bdc266;
		pointer-events: none;
	}

	.flooring-target.blocked {
		background: #a9233c66;
		outline: 1px solid #9e3040;
	}

	.flooring-target.replace {
		border-color: #f1c6ff;
		background: #ba67d288;
	}

	.canopy-layer {
		position: absolute;
		inset: 0;
		opacity: 0.38;
		pointer-events: none;
	}

	.world-art {
		position: absolute;
		background-image: var(--sprite);
		background-position: var(--sprite-position);
		background-repeat: no-repeat;
		image-rendering: pixelated;
		transform: scale(var(--sprite-scale));
		transform-origin: top left;
	}

	.world-art.flipped {
		transform: translateX(calc(100% * var(--sprite-scale)))
			scale(calc(-1 * var(--sprite-scale)), var(--sprite-scale));
	}

	.furniture-footprint {
		position: absolute;
		box-sizing: border-box;
		border: 1px solid #fff1bd;
		background: #68456cbf;
	}

	.footprint-label {
		display: block;
		overflow: hidden;
		color: #fff7df;
		background: #33241ad9;
		font: 8px/1.4 sans-serif;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.door-approach {
		border-style: dashed;
	}

	.candidate {
		box-sizing: border-box;
		border: 2px solid #e7ffc2;
		background: #44752c88;
	}

	.candidate.blocked {
		border-color: #ffb9a5;
		background: #972d2388;
	}

	.placement-status {
		position: absolute;
		inset: 8px 8px auto;
		width: fit-content;
		max-width: calc(100% - 16px);
		box-sizing: border-box;
		padding: 6px 8px;
		border: 1px solid #ba8c52;
		background: #fff0ce;
		color: #311304;
		pointer-events: none;
	}

	.placement-status span {
		display: block;
	}

	/* Center the zoom rail between the selection and edit overlays. Its
	   gaps stay transparent to map gestures, as do the other tool strips. */
	.zoom-controls {
		position: absolute;
		z-index: 1;
		inset: 50% 8px auto auto;
		transform: translateY(-50%);
		display: grid;
		gap: 4px;
		pointer-events: none;
	}

	.zoom-controls button {
		pointer-events: auto;
		min-inline-size: 44px;
		min-block-size: 44px;
	}
</style>
