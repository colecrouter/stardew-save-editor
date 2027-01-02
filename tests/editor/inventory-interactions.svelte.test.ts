import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { Result } from "effect";
import { tick } from "svelte";
import { expect, it, vi } from "vitest";

import { inventoryFeedback } from "../../src/lib/editor/inventory/i18n/index.ts";
import { MutationError } from "../../src/lib/editor/session/domain";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { backpackFixture } from "../helpers/fixtures/inventory.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import {
	dispatchDragPointer,
	installSyntheticPointerCapture,
} from "../helpers/synthetic-pointer-capture.ts";
import BackpackHarness from "./BackpackHarness.svelte";

async function startAdd(container: HTMLElement) {
	const page = within(container);
	await fireEvent.click(page.getByRole("button", { name: "Slot 4: Empty" }));
	await fireEvent.input(
		await page.findByRole("searchbox", { name: "Search items" }),
		{
			target: { value: "(O)388" },
		},
	);
	await fireEvent.click(
		page.getByRole("button", { name: "Preview Wood ((O)388)" }),
	);
	const add = page.getByRole("button", { name: "Add to slot 4" });
	add.focus();
	await fireEvent.click(add);
}

it.each(["success", "failure"] as const)(
	"a late add %s cannot replace a newer choice or its focus/error",
	async (outcome) => {
		const opened = await openTestEditor(backpackFixture());
		const ready = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const original = opened.model.commands.changeInventorySlot;
		const command = vi
			.spyOn(opened.model.commands, "changeInventorySlot")
			.mockImplementation(async (request) => {
				const result =
					outcome === "success"
						? await original(request)
						: Result.fail(new MutationError("Old selection failed"));
				ready.resolve();
				await release.promise;
				return result;
			});
		const page = render(BackpackHarness, { model: opened.model });
		await page.findAllByRole("button", { name: /^Slot \d+:/ });
		try {
			await startAdd(page.container);
			await ready.promise;
			// The command targets its captured empty slot, but a later user choice
			// owns inspector selection and focus before that receipt is delivered.
			const later = page.getByRole("button", { name: "Slot 2: Pickaxe" });
			later.focus();
			await fireEvent.click(later);
			release.resolve();
			await command.mock.results[0]?.value;
			await tick();
			await tick();
			expect(later.getAttribute("aria-pressed")).toBe("true");
			expect(document.activeElement).toBe(later);
			expect(page.queryByText("Old selection failed")).toBeNull();
			expect(
				page.queryByRole("button", { name: "Slot 4: Wood" }) !== null,
			).toBe(outcome === "success");
		} finally {
			release.resolve();
			command.mockRestore();
			page.unmount();
			await opened.close();
		}
	},
);

it.each(["hidden", "unmounted"] as const)(
	"a pending add does not restore focus into a %s panel",
	async (state) => {
		const opened = await openTestEditor(backpackFixture());
		const ready = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const original = opened.model.commands.changeInventorySlot;
		const command = vi
			.spyOn(opened.model.commands, "changeInventorySlot")
			.mockImplementation(async (request) => {
				const result = await original(request);
				ready.resolve();
				await release.promise;
				return result;
			});
		const page = render(BackpackHarness, { model: opened.model });
		await page.findAllByRole("button", { name: /^Slot \d+:/ });
		try {
			await startAdd(page.container);
			await ready.promise;
			if (state === "hidden") page.container.hidden = true;
			else page.unmount();
			const focus = vi.spyOn(HTMLElement.prototype, "focus");
			try {
				release.resolve();
				await command.mock.results[0]?.value;
				await tick();
				await tick();
				expect(focus).not.toHaveBeenCalled();
			} finally {
				focus.mockRestore();
			}
		} finally {
			release.resolve();
			command.mockRestore();
			page.unmount();
			await opened.close();
		}
	},
);

it("accepts a keyboard click after touch drag while suppressing the synthetic pointer click", async () => {
	const opened = await openTestEditor(backpackFixture());
	const page = render(BackpackHarness, { model: opened.model });
	const source = await page.findByRole("button", { name: "Slot 5: Parsnip" });
	const destination = page.getByRole("button", { name: "Slot 4: Empty" });
	const hit = vi
		.spyOn(document, "elementFromPoint")
		.mockReturnValue(destination);
	try {
		await fireEvent.pointerDown(source, {
			pointerId: 9,
			pointerType: "touch",
			clientX: 10,
			clientY: 100,
		});
		await fireEvent.pointerMove(source, {
			pointerId: 9,
			pointerType: "touch",
			clientX: 60,
			clientY: 100,
		});
		await fireEvent.pointerUp(source, {
			pointerId: 9,
			pointerType: "touch",
			clientX: 60,
			clientY: 100,
		});
		await waitFor(() =>
			expect(
				page
					.getByRole("button", { name: "Slot 4: Parsnip" })
					.hasAttribute("disabled"),
			).toBe(false),
		);
		const keyboardChoice = page.getByRole("button", {
			name: "Slot 2: Pickaxe",
		});
		keyboardChoice.focus();
		await fireEvent.click(keyboardChoice, { detail: 0 });
		// Keyboard activation must not consume the pointer-only suppression flag.
		// The following browser-generated click still belongs to the completed drag.
		await fireEvent.click(source, { detail: 1 });
		expect(keyboardChoice.getAttribute("aria-pressed")).toBe("true");
		expect(document.activeElement).toBe(keyboardChoice);
	} finally {
		hit.mockRestore();
		page.unmount();
		await opened.close();
	}
});

// A finger can still be held when the user leaves the editor. Teardown owns
// the edge-scroll frame, and even an already-dispatched callback must not rearm it.
it("releases a held touch drag's animation loop on unmount", async () => {
	const opened = await openTestEditor(backpackFixture());
	const page = render(BackpackHarness, { model: opened.model });
	await page.findAllByRole("button", { name: /^Slot \d+:/ });
	const frames = new Map<number, FrameRequestCallback>();
	let next = 1;
	const request = vi
		.spyOn(globalThis, "requestAnimationFrame")
		.mockImplementation((callback) => {
			const id = next++;
			frames.set(id, callback);
			return id;
		});
	const cancel = vi
		.spyOn(globalThis, "cancelAnimationFrame")
		.mockImplementation((id) => {
			frames.delete(id);
		});
	try {
		const source = page.getByRole("button", { name: "Slot 5: Parsnip" });
		dispatchDragPointer(source, "pointerdown", {
			pointerId: 27,
			pointerType: "touch",
			clientX: 10,
			clientY: 100,
		});
		dispatchDragPointer(source, "pointermove", {
			pointerId: 27,
			pointerType: "touch",
			clientX: 70,
			clientY: 100,
		});
		expect(frames.size).toBe(1);
		const dispatched = frames.values().next().value;
		if (!dispatched) throw new Error("Expected a held-drag frame");
		page.unmount();
		expect(cancel).toHaveBeenCalledOnce();
		expect(frames.size).toBe(0);
		dispatched(0);
		expect(request).toHaveBeenCalledOnce();
	} finally {
		page.unmount();
		request.mockRestore();
		cancel.mockRestore();
		await opened.close();
	}
});

installSyntheticPointerCapture();

it("keeps the selected slot and search when changing inventory language", async () => {
	const opened = await openTestEditor(backpackFixture());
	const page = render(BackpackHarness, { model: opened.model });
	try {
		const slot = await page.findByRole("button", { name: "Slot 4: Empty" });
		await fireEvent.click(slot);
		const search = await page.findByRole("searchbox", { name: "Search items" });
		await fireEvent.input(search, { target: { value: "(O)388" } });
		await activeLanguage.activate("fr");
		expect(
			await page.findByRole("button", { name: "Emplacement 4: Vide" }),
		).toBe(slot);
		expect(page.getByRole("searchbox", { name: "Rechercher des objets" })).toBe(
			search,
		);
		expect(search).toHaveProperty("value", "(O)388");
		expect(
			page.getByRole("button", { name: "Ajouter à l’emplacement 4" }),
		).toBeTruthy();
		await fireEvent.click(
			page.getByRole("button", { name: /^Emplacement 5:/ }),
		);
		const quantity = page.getByRole("spinbutton", { name: "Quantité" });
		expect(page.getByRole("radio", { name: "Normale" })).toBeTruthy();
		await activeLanguage.activate("en");
		expect(await page.findByRole("spinbutton", { name: "Quantity" })).toBe(
			quantity,
		);
	} finally {
		await activeLanguage.activate("en");
		page.unmount();
		await opened.close();
	}
});

it("retranslates a rejected quantity without replacing the input or resubmitting", async () => {
	const opened = await openTestEditor(backpackFixture());
	const page = render(BackpackHarness, { model: opened.model });
	try {
		await fireEvent.click(
			await page.findByRole("button", { name: "Slot 5: Parsnip" }),
		);
		const input = page.getByRole("spinbutton", { name: "Quantity" });
		await fireEvent.input(input, { target: { value: "0" } });
		await page.findByText("Enter a quantity from 1 to 9999.");
		await activeLanguage.activate("fr");
		// A lazy catalog can outlast one tick. Wait for the translated control
		// and still require the original input and its rejected draft to survive.
		expect(await page.findByRole("spinbutton", { name: "Quantité" })).toBe(
			input,
		);
		expect(input.getAttribute("aria-invalid")).toBe("true");
		expect(
			page.getByText("Saisissez une quantité comprise entre 1 et 9999."),
		).toBeTruthy();
		// An unrelated failure with identical wording must not be classified by copy.
		const diagnostic = "Enter a quantity from 1 to 9999.";
		expect(inventoryFeedback(new MutationError(diagnostic))).toBe(diagnostic);
		await activeLanguage.activate("en");
		expect(await page.findByText(diagnostic)).toBeTruthy();
		await fireEvent.input(input, { target: { value: "1" } });
		expect(input.getAttribute("aria-invalid")).toBeNull();
	} finally {
		await activeLanguage.activate("en");
		page.unmount();
		await opened.close();
	}
});
