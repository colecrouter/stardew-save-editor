import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

import { readChests } from "../../src/lib/editor/inventory/inventory-views.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance, requireRecord } from "../helpers/assertions.ts";
import { backpackFixture } from "../helpers/fixtures/inventory.ts";
import { createCatalogItem } from "../helpers/item-catalog.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import {
	dispatchDragPointer,
	installSyntheticPointerCapture,
} from "../helpers/synthetic-pointer-capture.ts";
import BackpackHarness from "./BackpackHarness.svelte";
import StorageHarness from "./StorageHarness.svelte";

// Place only the two chests used by the interaction tests. The real session
// still publishes edits to their saved slots through the panel subscriptions.
function chestFixture() {
	const document = backpackFixture();
	const game = requireRecord(document.SaveGame);
	game["locations"] = [
		{
			$type: "StardewValley.GameLocation",
			name: "Farm",
			objects: [
				{
					key: { X: 4, Y: 8 },
					value: {
						$type: "StardewValley.Objects.Chest",
						name: "Chest",
						itemId: "130",
						playerChest: true,
						items: [createCatalogItem("Wood")],
					},
				},
			],
		},
		{
			$type: "StardewValley.GameLocation",
			name: "Town",
			objects: [
				{
					key: { X: 10, Y: 12 },
					value: {
						$type: "StardewValley.Objects.Chest",
						name: "Big Chest",
						itemId: "BigChest",
						playerChest: true,
						specialChestType: "BigChest",
						items: [],
					},
				},
			],
		},
	];
	return document;
}
// Native DragEvent requires a real transfer object. Dispatch DragEvent directly:
// Testing Library's convenience factory clones it and loses its MIME payload.
function dragData() {
	return new DataTransfer();
}

async function drag(source: HTMLElement, target: HTMLElement) {
	const dataTransfer = dragData();
	await fireEvent(
		source,
		new DragEvent("dragstart", {
			bubbles: true,
			cancelable: true,
			dataTransfer,
		}),
	);
	await fireEvent(
		target,
		new DragEvent("dragover", {
			bubbles: true,
			cancelable: true,
			dataTransfer,
		}),
	);
	await fireEvent(
		target,
		new DragEvent("drop", {
			bubbles: true,
			cancelable: true,
			dataTransfer,
		}),
	);
}

describe("placed chest inventory controls", () => {
	it("edits and drags between a chest and backpack while selection follows Undo", async () => {
		const opened = await openTestEditor(chestFixture());
		const page = render(BackpackHarness, { model: opened.model });
		await page.findAllByRole("button", { name: /^Slot \d+:/ });
		try {
			expect(
				page.getByRole("region", { name: "Host's backpack" }),
			).toBeTruthy();
			expect(
				page.getByRole("region", { name: "Chest inventory" }).textContent,
			).toContain("Farm");
			await fireEvent.click(
				page.getByRole("button", { name: "Chest slot 1: Wood" }),
			);
			const quantity = requireInstance(
				page.getByRole("spinbutton", { name: "Quantity" }),
				HTMLInputElement,
			);
			await fireEvent.focus(quantity);
			await fireEvent.input(quantity, { target: { value: "2" } });
			await fireEvent.input(quantity, { target: { value: "9" } });
			// Chest quantity uses the same grouped field policy as backpacks. The
			// following transfer queues after these writes and retains their old owner.
			expect((await opened.model.snapshot()).entries).toHaveLength(1);
			await waitFor(() =>
				expect(
					requireInstance(
						page.getByRole("spinbutton", {
							name: "Quantity",
						}),
						HTMLInputElement,
					).value,
				).toBe("9"),
			);
			await drag(
				page.getByRole("button", { name: "Chest slot 1: Wood" }),
				page.getByRole("button", { name: "Slot 4: Empty" }),
			);
			await waitFor(() =>
				expect(
					page
						.getByRole("button", { name: "Slot 4: Wood" })
						.getAttribute("aria-pressed"),
				).toBe("true"),
			);
			expect(
				requireInstance(
					page.getByRole("spinbutton", { name: "Quantity" }),
					HTMLInputElement,
				).value,
			).toBe("9");
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(
					page
						.getByRole("button", { name: "Chest slot 1: Wood" })
						.getAttribute("aria-pressed"),
				).toBe("true"),
			);
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(
					requireInstance(
						page.getByRole("spinbutton", {
							name: "Quantity",
						}),
						HTMLInputElement,
					).value,
				).toBe("1"),
			);
			await opened.model.commands.redo();
			await waitFor(() =>
				expect(
					requireInstance(
						page.getByRole("spinbutton", {
							name: "Quantity",
						}),
						HTMLInputElement,
					).value,
				).toBe("9"),
			);
		} finally {
			page.unmount();
			await opened.close();
		}
	});

	it("finds chests by location and reuses the catalog/removal inspector for virtual slots", async () => {
		const opened = await openTestEditor(chestFixture());
		const page = render(BackpackHarness, { model: opened.model });
		await page.findAllByRole("button", { name: /^Slot \d+:/ });
		try {
			await fireEvent.input(
				page.getByRole("searchbox", { name: "Find a chest" }),
				{ target: { value: "Town" } },
			);
			expect(
				page.getByRole("region", { name: "Chest inventory" }).textContent,
			).toContain("70 slots");
			expect(
				page.queryByRole("button", { name: "Chest slot 1: Wood" }),
			).toBeNull();
			await fireEvent.click(
				page.getByRole("button", { name: "Chest slot 70: Empty" }),
			);
			await fireEvent.input(
				await page.findByRole("searchbox", { name: "Search items" }),
				{ target: { value: "Parsnip" } },
			);
			await fireEvent.click(
				page.getByRole("button", {
					name: "Preview Parsnip ((O)24)",
				}),
			);
			await fireEvent.click(
				page.getByRole("button", { name: "Add to slot 70" }),
			);
			// Adding through the virtual tail keeps the chosen slot and its selection.
			await waitFor(() =>
				expect(
					page
						.getByRole("button", { name: "Chest slot 70: Parsnip" })
						.getAttribute("aria-pressed"),
				).toBe("true"),
			);
			await fireEvent.click(page.getByRole("button", { name: "Remove item" }));
			await waitFor(() =>
				expect(
					page
						.getByRole("button", { name: "Chest slot 70: Empty" })
						.getAttribute("aria-pressed"),
				).toBe("true"),
			);
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(
					page
						.getByRole("button", { name: "Chest slot 70: Parsnip" })
						.getAttribute("aria-pressed"),
				).toBe("true"),
			);
			await fireEvent.input(
				page.getByRole("searchbox", { name: "Find a chest" }),
				{ target: { value: "not a location" } },
			);
			expect(
				page.getByRole("region", { name: "Chest inventory" }).textContent,
			).toContain("No chests match");
		} finally {
			page.unmount();
			await opened.close();
		}
	});
	it.each(["Storage", "Single-chest Storage"])(
		"%s uses the shared picker, removal and Undo",
		async (entry) => {
			const opened = await openTestEditor(chestFixture());
			const townChest = readChests(
				await opened.model.snapshot(),
				testItemMetadata,
			).find((owner) => owner.capacity === 70);
			if (!townChest) throw new Error("Missing Big Chest fixture");
			// The map embeds StoragePanel with just this owner. Exercise both
			// configurations against the same saved chest representation.
			const page = render(StorageHarness, {
				model: opened.model,
				...(entry === "Single-chest Storage"
					? { onlyOwnerId: townChest.ownerId }
					: {}),
			});
			await page.findAllByRole("button", { name: /^Slot \d+:/ });
			try {
				// The map’s scoped panel shows one owner and omits batch controls.
				const globalStorage = entry === "Storage";
				expect(
					page.queryByRole("button", { name: "Slot 1: Wood" }) !== null,
				).toBe(globalStorage);
				expect(
					page.queryByRole("checkbox", { name: "Select multiple items" }) !==
						null,
				).toBe(globalStorage);

				await fireEvent.click(
					page.getByRole("button", { name: "Slot 70: Empty" }),
				);
				await fireEvent.input(
					await page.findByRole("searchbox", { name: "Search items" }),
					{ target: { value: "Parsnip" } },
				);
				await fireEvent.click(
					page.getByRole("button", { name: "Preview Parsnip ((O)24)" }),
				);
				await fireEvent.click(
					page.getByRole("button", { name: "Add to slot 70" }),
				);
				const parsnip = await page.findByRole("button", {
					name: "Slot 70: Parsnip",
					pressed: true,
				});
				await waitFor(() => expect(document.activeElement).toBe(parsnip));

				await fireEvent.click(
					page.getByRole("button", { name: "Remove item" }),
				);
				await page.findByRole("button", {
					name: "Slot 70: Empty",
					pressed: true,
				});
				await opened.model.commands.undo();
				await page.findByRole("button", {
					name: "Slot 70: Parsnip",
					pressed: true,
				});
			} finally {
				page.unmount();
				await opened.close();
			}
		},
	);

	it("keeps Storage search focus and locks its write controls during a move", async () => {
		const opened = await openTestEditor(chestFixture());
		const page = render(StorageHarness, { model: opened.model });
		await page.findAllByRole("button", { name: /^Slot \d+:/ });
		const commands = opened.model.commands;
		const move = commands.moveInventoryItem.bind(commands);
		const release = Promise.withResolvers<void>();
		const delayedMove = vi
			.spyOn(commands, "moveInventoryItem")
			.mockImplementation(async (request) => {
				await release.promise;
				return move(request);
			});
		try {
			const source = requireInstance(
				page.getByRole("button", { name: "Slot 1: Wood" }),
				HTMLButtonElement,
			);
			const organize = requireInstance(
				page.getByRole("button", { name: "Organize all storage" }),
				HTMLButtonElement,
			);
			const search = requireInstance(
				page.getByRole("searchbox", { name: "Search stored items" }),
				HTMLInputElement,
			);
			source.focus();
			await drag(source, page.getByRole("button", { name: "Slot 70: Empty" }));
			expect(delayedMove).toHaveBeenCalledOnce();
			expect(organize.disabled).toBe(true);

			// Moving can finish after the user starts using another control.
			search.focus();
			release.resolve();
			await waitFor(() => expect(organize.disabled).toBe(false));
			expect(document.activeElement).toBe(search);
			expect(
				page.getByRole("button", { name: "Slot 70: Wood", pressed: true }),
			).toBeTruthy();
		} finally {
			release.resolve();
			delayedMove.mockRestore();
			page.unmount();
			await opened.close();
		}
	});

	it("scrolls held touch drags at the viewport edge and cancels the frame without writes", async () => {
		const opened = await openTestEditor(chestFixture());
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
		const source = page.getByRole("button", { name: "Chest slot 1: Wood" });
		const hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(source);
		try {
			dispatchDragPointer(source, "pointerdown", {
				pointerId: 12,
				pointerType: "touch",
				clientX: 30,
				clientY: 140,
			});
			dispatchDragPointer(source, "pointermove", {
				pointerId: 12,
				pointerType: "touch",
				clientX: 30,
				clientY: 5,
			});
			expect(schedule).toHaveBeenCalled();
			frame?.(0);
			// Vitest types asymmetric matchers as any. Keep expected matcher values
			// unknown so they cannot weaken the surrounding saved-data assertions.
			expect(scroll).toHaveBeenCalledWith(0, expect.any(Number) as unknown);
			expect(scroll.mock.calls[0]?.[1]).toBeLessThan(0);
			dispatchDragPointer(source, "pointercancel", {
				pointerId: 12,
				pointerType: "touch",
			});
			expect(cancel).toHaveBeenCalledWith(42);
			expect((await opened.model.snapshot()).entries).toHaveLength(0);
			// Destruction also owns cleanup if the view disappears mid-gesture.
			dispatchDragPointer(source, "pointerdown", {
				pointerId: 13,
				pointerType: "touch",
				clientX: 30,
				clientY: 140,
			});
			dispatchDragPointer(source, "pointermove", {
				pointerId: 13,
				pointerType: "touch",
				clientX: 30,
				clientY: 5,
			});
			cancel.mockClear();
			page.unmount();
			expect(cancel).toHaveBeenCalledWith(42);
		} finally {
			page.unmount();
			hit.mockRestore();
			scroll.mockRestore();
			schedule.mockRestore();
			cancel.mockRestore();
			await opened.close();
		}
	});
});

installSyntheticPointerCapture();

it("finds a built-in fridge by its translated name and retains the saved location", async () => {
	const document = backpackFixture();
	const game = requireRecord(document.SaveGame);
	game["locations"] = [
		{
			$type: "StardewValley.Locations.FarmHouse",
			name: "FarmHouse",
			fridge: { $type: "StardewValley.Objects.Chest", items: [] },
		},
	];
	const opened = await openTestEditor(document);
	const page = render(BackpackHarness, { model: opened.model });
	await page.findAllByRole("button", { name: /^Slot \d+:/ });
	try {
		await activeLanguage.activate("fr");
		const search = requireInstance(
			await page.findByRole("searchbox", { name: "Rechercher un coffre" }),
			HTMLInputElement,
		);
		await fireEvent.input(search, { target: { value: "réfrigérateur" } });
		const fridge = page.getByRole("option", {
			name: "Maison de ferme - Réfrigérateur",
		});
		await activeLanguage.activate("en");
		expect(
			await page.findByRole("option", { name: "Farmhouse - Fridge" }),
		).toBe(fridge);
		expect(search.value).toBe("réfrigérateur");
	} finally {
		await activeLanguage.activate("en");
		page.unmount();
		await opened.close();
	}
});
