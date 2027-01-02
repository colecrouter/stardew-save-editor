import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { backpackFixture } from "../helpers/fixtures/inventory.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import {
	dispatchDragPointer,
	installSyntheticPointerCapture,
} from "../helpers/synthetic-pointer-capture.ts";
import BackpackHarness from "./BackpackHarness.svelte";

// DOM scroll state tests complement browser geometry measurements: selection
// resets only its own detail viewport, while revisions preserve reading position.
it("starts new slot details at the top without resetting inventory scroll or reading position on edits", async () => {
	const opened = await openTestEditor(backpackFixture());
	const page = render(BackpackHarness, { model: opened.model });
	await page.findAllByRole("button", { name: /^Slot \d+:/ });
	try {
		const inspector = page.getByRole("group", {
			name: "Selected slot details",
		});
		const possessions = page.container.querySelector(".possessions");
		if (!(possessions instanceof HTMLElement))
			throw new Error("Missing inventory pane");
		// Native scrolling clamps to the rendered content range. Give both
		// surfaces overflow so these assertions exercise actual reading positions.
		Object.assign(possessions.style, {
			height: "120px",
			maxHeight: "120px",
			overflowY: "auto",
		});
		Object.assign(inspector.style, {
			height: "20px",
			maxHeight: "20px",
			overflowY: "auto",
		});
		await fireEvent.click(page.getByRole("button", { name: "Slot 4: Empty" }));
		inspector.scrollTop = 260;
		possessions.scrollTop = 100;
		await fireEvent.click(
			page.getByRole("button", { name: "Slot 5: Parsnip" }),
		);
		expect(inspector.scrollTop).toBe(0);
		expect(possessions.scrollTop).toBe(100);
		inspector.scrollTop = 120;
		await fireEvent.input(page.getByRole("spinbutton", { name: "Quantity" }), {
			target: { value: "18" },
		});
		await waitFor(async () =>
			expect(
				(await opened.model.snapshot()).document.SaveGame.player.items[4],
			).toMatchObject({ stack: 18 }),
		);
		expect(inspector.scrollTop).toBe(120);
		expect(possessions.scrollTop).toBe(100);
		await fireEvent.click(page.getByRole("button", { name: "Hat: Empty" }));
		expect(inspector.scrollTop).toBe(0);
		expect(possessions.scrollTop).toBe(100);
	} finally {
		page.unmount();
		await opened.close();
	}
});

// The broad hit-test root contains the scrollable slot pane. A held finger must
// scroll that descendant at its own edge, without moving the page when saturated.
it("edge-scrolls the inventory pane inside the drag root and cancels cleanly", async () => {
	const opened = await openTestEditor(backpackFixture());
	const page = render(BackpackHarness, { model: opened.model });
	await page.findAllByRole("button", { name: /^Slot \d+:/ });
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
	const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
	const source = page.getByRole("button", { name: "Slot 5: Parsnip" });
	const hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(source);
	const pane = page.container.querySelector(".possessions");
	if (!(pane instanceof HTMLElement)) throw new Error("Missing inventory pane");
	pane.style.overflowY = "auto";
	const bounds = vi
		.spyOn(pane, "getBoundingClientRect")
		.mockReturnValue(new DOMRect(0, 200, 300, 300));
	let top = 0;
	Object.defineProperty(pane, "scrollTop", {
		configurable: true,
		get: () => top,
		set: (value: number) => {
			top = Math.max(0, Math.min(100, value));
		},
	});
	try {
		dispatchDragPointer(source, "pointerdown", {
			pointerId: 28,
			pointerType: "touch",
			clientX: 30,
			clientY: 300,
		});
		dispatchDragPointer(source, "pointermove", {
			pointerId: 28,
			pointerType: "touch",
			clientX: 30,
			clientY: 490,
		});
		expect(frame).toBeDefined();
		frame?.(0);
		expect(top).toBeGreaterThan(0);
		expect(scroll).not.toHaveBeenCalled();
		top = 100;
		frame?.(1);
		expect(top).toBe(100);
		expect(scroll).not.toHaveBeenCalled();
		dispatchDragPointer(source, "pointercancel", {
			pointerId: 28,
			pointerType: "touch",
		});
		expect(cancel).toHaveBeenCalledWith(42);
		expect((await opened.model.snapshot()).entries).toHaveLength(0);
	} finally {
		page.unmount();
		bounds.mockRestore();
		hit.mockRestore();
		scroll.mockRestore();
		schedule.mockRestore();
		cancel.mockRestore();
		await opened.close();
	}
});

installSyntheticPointerCapture();
