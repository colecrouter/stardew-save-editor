import { fireEvent, render } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { expect, it, vi } from "vitest";

import type {
	MapSelection,
	MapTile,
} from "../src/lib/editor/locations/interaction.ts";
import LocationMapViewport from "../src/lib/editor/locations/LocationMapViewport.svelte";
import TileViewport from "../src/lib/ui/viewport/TileViewport.svelte";
import { installSyntheticPointerCapture } from "./helpers/synthetic-pointer-capture.ts";

installSyntheticPointerCapture();

it("keeps scene input in tile coordinates and camera navigation in the viewport", async () => {
	const scene = createRawSnippet(() => ({
		render: () => '<div style="width: 80px; height: 80px">Scene</div>',
	}));
	const overlay = createRawSnippet(() => ({
		render: () => '<div role="status">Choose a tile</div>',
	}));
	const onTile = vi.fn<(tile: MapTile) => void>();
	const onTileArrow = vi.fn<(direction: MapTile) => boolean>(() => true);
	const { getByRole, getByText } = render(TileViewport, {
		width: 8,
		height: 8,
		tileSize: 10,
		label: "Tile test map",
		scene,
		overlay,
		onTile,
		onTileArrow,
	});
	const map = getByRole("application", { name: "Tile test map" });
	const world = getByText("Scene").parentElement;
	if (!world) throw new Error("Missing transformed scene");

	// The initial fit places the center of this even-sized map on tile (4, 4).
	const bounds = map.getBoundingClientRect();
	const pointer = {
		clientX: bounds.left + map.clientWidth / 2 + 1,
		clientY: bounds.top + map.clientHeight / 2 + 1,
		pointerId: 1,
		button: 0,
	};
	// Hover zoom leaves keyboard focus and the tile selection alone.
	const beforeWheel = world.style.transform;
	const wheel = {
		clientX: pointer.clientX,
		clientY: pointer.clientY,
		deltaY: -120,
	};
	expect(await fireEvent.wheel(map, wheel)).toBe(false);
	expect(world.style.transform).not.toBe(beforeWheel);
	expect(document.activeElement).not.toBe(map);
	expect(onTile).not.toHaveBeenCalled();

	await fireEvent.pointerDown(map, pointer);
	await fireEvent.pointerUp(map, pointer);
	expect(onTile).toHaveBeenCalledExactlyOnceWith({ x: 4, y: 4 });
	expect(getByRole("status").textContent).toBe("Choose a tile");

	// The scene owns its edit cursor. Shift still moves only the camera.
	const fitted = world.style.transform;
	await fireEvent.keyDown(map, { key: "ArrowRight" });
	expect(onTileArrow).toHaveBeenCalledExactlyOnceWith({ x: 1, y: 0 });
	expect(world.style.transform).toBe(fitted);
	await fireEvent.keyDown(map, { key: "ArrowRight", shiftKey: true });
	expect(onTileArrow).toHaveBeenCalledTimes(1);
	expect(world.style.transform).not.toBe(fitted);
});

it("uses Enter to activate the farm cursor in each picker", async () => {
	const canvas = document.createElement("canvas");
	canvas.width = 80;
	canvas.height = 80;
	const mask = new Set<number>();
	const select = vi.fn<(target: MapSelection) => void>();
	const pickAreaTile = vi.fn<(tile: MapTile) => void>();
	const pickDestination = vi.fn<(tile: MapTile | null) => void>();
	const cancelPicker = vi.fn<() => void>();
	const toolbar = createRawSnippet(() => ({
		render: () => '<button type="button">Map tool</button>',
	}));
	const { getByRole, findByRole, rerender } = render(LocationMapViewport, {
		toolbar,
		map: {
			canvas,
			width: 8,
			height: 8,
			tileSize: 10,
			placement: mask,
			buildable: mask,
			diggable: mask,
			water: mask,
			noCrabPots: mask,
			noTrees: mask,
			noGrass: mask,
			noSprinklers: mask,
		},
		location: {
			id: "0",
			name: "Farm",
			parts: [{ id: "Farm" }],
			readable: true,
			objects: [],
		},
		selection: null,
		select,
		placement: null,
		placementProblem: undefined,
		blockedPlacementTiles: undefined,
		area: undefined,
		areaPrompt: "",
		pickingArea: false,
		pickAreaTile,
		removalTargets: [],
		placementTargets: [],
		placementArt: [],
		floorSwatches: new Map<string, { x: number; y: number }>(),
		pickDestination,
		cancelPicker,
	});
	const map = await findByRole("application", { name: "Farm map" });
	const tool = getByRole("button", { name: "Map tool" });
	// Pointer events from the overlaid controls must never reach the map.
	expect(map.contains(tool)).toBe(false);
	await fireEvent.pointerDown(tool, { pointerId: 1, button: 0 });
	await fireEvent.pointerUp(tool, { pointerId: 1, button: 0 });
	expect(select).not.toHaveBeenCalled();
	const zoom = getByRole("button", { name: "Zoom in" });
	expect(map.contains(zoom)).toBe(false);
	await fireEvent.click(zoom);
	expect(select).not.toHaveBeenCalled();
	await fireEvent.click(getByRole("button", { name: "Fit map" }));
	map.focus();

	// Moving the cursor leaves the active selection and preview untouched.
	await fireEvent.keyDown(map, { key: "ArrowLeft" });
	expect(select).not.toHaveBeenCalled();
	await fireEvent.keyDown(map, { key: "Enter" });
	expect(select).toHaveBeenCalledExactlyOnceWith({
		kind: "tile",
		locationId: "0",
		tile: { x: 3, y: 4 },
	});

	await rerender({ pickingArea: true });
	await fireEvent.keyDown(map, { key: "Enter" });
	await fireEvent.keyDown(map, { key: "Enter", repeat: true });
	expect(pickAreaTile).toHaveBeenCalledExactlyOnceWith({ x: 3, y: 4 });
	await fireEvent.keyDown(map, { key: "Escape" });
	expect(cancelPicker).toHaveBeenCalledTimes(1);

	await rerender({
		pickingArea: false,
		placement: {
			members: [],
			operation: "move",
			anchor: { x: 3, y: 4 },
			candidate: null,
		},
	});
	await fireEvent.keyDown(map, { key: "ArrowUp" });
	expect(pickDestination).not.toHaveBeenCalled();
	await fireEvent.keyDown(map, { key: "Enter" });
	expect(pickDestination).toHaveBeenCalledExactlyOnceWith({ x: 3, y: 3 });
});
