import { render } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { createCatalogItem } from "../helpers/item-catalog.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import {
	dispatchDragPointer,
	installSyntheticPointerCapture,
} from "../helpers/synthetic-pointer-capture.ts";
import { parser } from "../integration/helpers/codec.ts";
import { fullSaveXml } from "../integration/helpers/full-save.ts";
import StorageHarness from "./StorageHarness.svelte";

it("scrolls a held Storage drag at pane edges and cancels without editing the save", async () => {
	const document = parser.parse(fullSaveXml);
	const wood = createCatalogItem("Wood");
	if (!wood) throw new Error("Missing Wood fixture item");
	// One placed chest gives the actual Storage panel an occupied drag source;
	// controlled pane geometry below keeps this edge calculation independent
	// of the browser viewport and the fixture's small amount of content.
	Object.assign(document.SaveGame, {
		locations: [
			{
				$type: "StardewValley.GameLocation",
				name: "Farm",
				objects: [
					{
						key: { X: 1, Y: 2 },
						value: {
							$type: "StardewValley.Objects.Chest",
							playerChest: true,
							name: "Supplies",
							itemId: "130",
							specialChestType: "None",
							items: [wood],
						},
					},
				],
			},
		],
	});
	const opened = await openTestEditor(document);
	const page = render(StorageHarness, { model: opened.model });
	const source = page.getByRole("button", { name: "Slot 1: Wood" });
	const pane = source.closest<HTMLDivElement>(".containers");
	if (!pane) throw new Error("Missing Storage scroll pane");
	let frame: FrameRequestCallback | undefined;
	const schedule = vi
		.spyOn(window, "requestAnimationFrame")
		.mockImplementation((callback) => {
			frame = callback;
			return 42;
		});
	const cancel = vi
		.spyOn(window, "cancelAnimationFrame")
		.mockImplementation(() => {});
	const pageScroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
	const hit = vi
		.spyOn(globalThis.document, "elementFromPoint")
		.mockReturnValue(source);
	const rect = vi
		.spyOn(pane, "getBoundingClientRect")
		.mockReturnValue(new DOMRect(0, 300, 600, 400));
	vi.stubGlobal("innerHeight", 900);
	pane.style.overflowY = "auto";
	Object.defineProperties(pane, {
		clientHeight: { configurable: true, value: 400 },
		scrollHeight: { configurable: true, value: 1200 },
	});
	// Model the same scroll range as the controlled dimensions. Otherwise the
	// browser clamps against the small fixture's actual, unrelated layout.
	let scrollTop = 200;
	Object.defineProperty(pane, "scrollTop", {
		configurable: true,
		get: () => scrollTop,
		set: (value: number) => {
			scrollTop = Math.max(0, Math.min(800, value));
		},
	});
	try {
		const before = await opened.model.snapshot();
		dispatchDragPointer(source, "pointerdown", {
			pointerId: 12,
			pointerType: "touch",
			clientX: 30,
			clientY: 450,
		});
		dispatchDragPointer(source, "pointermove", {
			pointerId: 12,
			pointerType: "touch",
			clientX: 30,
			clientY: 310,
		});
		// Both pane edges are far from the viewport edges. This proves the pane's
		// own bounds drive scrolling rather than the old viewport-only threshold.
		expect(schedule).toHaveBeenCalled();
		if (!frame) throw new Error("Missing held-drag animation frame");
		frame(0);
		expect(pane.scrollTop).toBeLessThan(200);
		const afterUp = pane.scrollTop;
		dispatchDragPointer(source, "pointermove", {
			pointerId: 12,
			pointerType: "touch",
			clientX: 30,
			clientY: 690,
		});
		frame(16);
		expect(pane.scrollTop).toBeGreaterThan(afterUp);
		expect(pageScroll).not.toHaveBeenCalled();
		dispatchDragPointer(source, "pointercancel", {
			pointerId: 12,
			pointerType: "touch",
		});
		expect(cancel).toHaveBeenCalledWith(42);
		const scheduleCount = schedule.mock.calls.length;
		const cancelledPosition = pane.scrollTop;
		// Even a callback already dequeued when cancellation arrived must stop
		// without scrolling again or leaving another animation frame scheduled.
		frame(32);
		expect(schedule).toHaveBeenCalledTimes(scheduleCount);
		expect(pane.scrollTop).toBe(cancelledPosition);
		const after = await opened.model.snapshot();
		expect(after.entries).toHaveLength(0);
		expect(after.document).toEqual(before.document);
	} finally {
		page.unmount();
		hit.mockRestore();
		rect.mockRestore();
		pageScroll.mockRestore();
		schedule.mockRestore();
		cancel.mockRestore();
		vi.unstubAllGlobals();
		await opened.close();
	}
});

installSyntheticPointerCapture();
