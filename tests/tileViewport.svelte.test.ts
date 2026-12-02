import { fireEvent, render } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { expect, it, vi } from "vitest";

import TileViewport from "../src/lib/ui/TileViewport.svelte";
import { installSyntheticPointerCapture } from "./helpers/synthetic-pointer-capture.ts";

installSyntheticPointerCapture();

it("keeps scene input in tile coordinates and camera navigation in the viewport", async () => {
	const scene = createRawSnippet(() => ({
		render: () => '<div style="width: 80px; height: 80px">Scene</div>',
	}));
	const overlay = createRawSnippet(() => ({
		render: () => '<div role="status">Choose a tile</div>',
	}));
	const onTile = vi.fn();
	const onTileArrow = vi.fn(() => true);
	const { component, getByRole, getByText } = render(TileViewport, {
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

	// Fit places the center of this even-sized map on tile (4, 4).
	component.fit();
	const bounds = map.getBoundingClientRect();
	const pointer = {
		clientX: bounds.left + map.clientWidth / 2 + 1,
		clientY: bounds.top + map.clientHeight / 2 + 1,
		pointerId: 1,
		button: 0,
	};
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
