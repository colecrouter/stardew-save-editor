import { fireEvent, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

import type { SaveDocument } from "../../src/lib/editor/session/domain";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import {
	requireArray,
	requireInstance,
	requireRecord,
} from "../helpers/assertions.ts";
import { malformedFixture } from "../helpers/fixtures/document.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { renderTestWorkspace } from "./workspace.ts";

const committed = (check: () => Promise<void>) => waitFor(check);
async function open(mutate: (document: SaveDocument) => void = () => {}) {
	const document = calendarFarmFixture();
	// Skill controls require the saved XP vector and its corresponding levels.
	Object.assign(document.SaveGame.player, {
		experiencePoints: [120, 114, 82, 111, 4, 0],
		farmingLevel: 1,
		fishingLevel: 1,
		miningLevel: 1,
		combatLevel: 0,
		foragingLevel: 0,
	});
	mutate(document);
	const opened = await renderTestWorkspace(document, "Character");
	try {
		await fireEvent.click(
			opened.page.getByRole("tab", { name: "Skills & progression" }),
		);
		return opened;
	} catch (cause) {
		await opened.dispose();
		throw cause;
	}
}
const rawFarmer = (document: SaveDocument) =>
	requireRecord(document.SaveGame.player);

// Whole-save commands verify that immediate controls publish only the requested
// progression fields and retain unrecognized profession IDs and stat payloads.
describe("character progression controls", () => {
	it("groups rapid XP typing into one Undo gesture while level edits remain a separate action", async () => {
		const opened = await open();
		try {
			const before = (await opened.model.snapshot()).document;
			const xp = requireInstance(
				opened.page.getByRole("spinbutton", {
					name: "Farming XP",
				}),
				HTMLInputElement,
			);
			xp.focus();
			await fireEvent.input(xp, { target: { value: "380" } });
			await fireEvent.input(xp, { target: { value: "770" } });
			await committed(async () =>
				expect(
					rawFarmer((await opened.model.snapshot()).document)["farmingLevel"],
				).toBe(3),
			);
			expect(document.activeElement).toBe(xp);
			expect(
				requireInstance(
					opened.page.getByRole("spinbutton", {
						name: "Farming level",
					}),
					HTMLInputElement,
				).value,
			).toBe("3");
			const count = (await opened.model.snapshot()).entries.length;
			await fireEvent.input(xp, { target: { value: "" } });
			expect(xp.value).toBe("");
			expect((await opened.model.snapshot()).entries).toHaveLength(count);
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(xp.value).toBe(
					String(requireArray(rawFarmer(before)["experiencePoints"])[0]),
				),
			);
			await opened.model.commands.redo();
			await waitFor(() => expect(xp.value).toBe("770"));
			await fireEvent.input(
				opened.page.getByRole("spinbutton", { name: "Farming level" }),
				{ target: { value: "5" } },
			);
			await committed(async () => {
				const farmer = rawFarmer((await opened.model.snapshot()).document);
				expect(farmer["farmingLevel"]).toBe(5);
				expect(requireArray(farmer["experiencePoints"])[0]).toBe(2150);
			});
			await opened.model.commands.undo();
			await opened.model.commands.undo();
			expect((await opened.model.snapshot()).document).toEqual(before);
		} finally {
			await opened.dispose();
		}
	});

	it("shows profession branches and cascades removal while preserving unknown imported choices", async () => {
		const opened = await open((document) => {
			rawFarmer(document)["professions"] = [99, 1, 4, 99];
		});
		try {
			const before = (await opened.model.snapshot()).document;
			const tiller = requireInstance(
				opened.page.getByRole("checkbox", {
					name: "Tiller",
				}),
				HTMLInputElement,
			);
			expect(tiller.checked).toBe(true);
			expect(
				requireInstance(
					opened.page.getByRole("checkbox", {
						name: "Artisan",
					}),
					HTMLInputElement,
				).checked,
			).toBe(true);
			expect(
				requireInstance(
					opened.page.getByRole("checkbox", {
						name: "Coopmaster",
					}),
					HTMLInputElement,
				).disabled,
			).toBe(true);
			await fireEvent.click(tiller);
			await committed(async () =>
				expect(
					rawFarmer((await opened.model.snapshot()).document)["professions"],
				).toEqual([99, 99]),
			);
			await opened.model.commands.undo();
			expect((await opened.model.snapshot()).document).toEqual(before);
			await fireEvent.click(
				opened.page.getByRole("checkbox", { name: "Rancher" }),
			);
			await waitFor(() =>
				expect(
					requireInstance(
						opened.page.getByRole("checkbox", {
							name: "Coopmaster",
						}),
						HTMLInputElement,
					).disabled,
				).toBe(false),
			);
			await fireEvent.click(
				opened.page.getByRole("checkbox", { name: "Coopmaster" }),
			);
			await committed(async () =>
				expect(
					requireArray(
						rawFarmer((await opened.model.snapshot()).document)["professions"],
					),
				).toEqual([99, 1, 4, 99, 0, 2]),
			);
		} finally {
			await opened.dispose();
		}
	});

	it("guards claimed mastery XP and targets the selected farmer through immediate edits and navigation", async () => {
		const opened = await open((document) => {
			const farmer = rawFarmer(document);
			farmer["stats"] = {
				Values: [
					{ key: "MasteryExp", value: 25000 },
					{
						key: "MasteryLevelsSpent",
						value: 2,
					},
					{
						key: "opaque",
						value: 7,
						modded: "007",
					},
				],
			};
			const guest = structuredClone(document.SaveGame.player);
			guest.UniqueMultiplayerID = 2n;
			guest.name = "Guest";
			document.SaveGame.farmhands = [guest];
		});
		try {
			const before = (await opened.model.snapshot()).document;
			const mastery = requireInstance(
				opened.page.getByRole("spinbutton", {
					name: "Mastery XP",
				}),
				HTMLInputElement,
			);
			expect(mastery.min).toBe("25000");
			await fireEvent.input(mastery, { target: { value: "100" } });
			await waitFor(() =>
				expect(mastery.getAttribute("aria-invalid")).toBe("true"),
			);
			expect((await opened.model.snapshot()).document).toEqual(before);
			// Correcting a rejected field back to its committed value clears feedback
			// without manufacturing another saved change or Undo step.
			await fireEvent.input(mastery, { target: { value: "25000" } });
			await waitFor(() =>
				expect(mastery.getAttribute("aria-invalid")).toBeNull(),
			);
			expect((await opened.model.snapshot()).document).toEqual(before);
			await fireEvent.input(mastery, { target: { value: "45000" } });
			await waitFor(() =>
				expect(opened.page.getByText("Level 3 / 5")).toBeTruthy(),
			);
			await fireEvent.input(
				opened.page.getByRole("spinbutton", { name: "Fishing XP" }),
				{ target: { value: "10000" } },
			);

			const farmerSelect = requireInstance(
				opened.page.getByRole("combobox", {
					name: "Farmer",
				}),
				HTMLSelectElement,
			);
			// The shared selector sends stable farmer identity through the actual change
			// event, without Svelte's index-bound selected-option DOM query.
			await fireEvent.change(farmerSelect, { target: { value: "2" } });
			// Submit selection immediately after typing, then drain the shared queue
			// before checking DOM publication instead of timing full-save work.
			await opened.model.snapshot();

			await waitFor(() =>
				expect(
					requireInstance(
						opened.page.getByRole("spinbutton", {
							name: "Fishing XP",
						}),
						HTMLInputElement,
					).value,
				).toBe("114"),
			);
			await committed(async () =>
				expect(
					rawFarmer((await opened.model.snapshot()).document)["fishingLevel"],
				).toBe(9),
			);
			await fireEvent.click(
				opened.page.getByRole("link", { name: "Inventory" }),
			);
			// Inventory starts an unawaited lazy import on navigation. Wait for its
			// module graph before applying the DOM-query timeout; CI transformation
			// time is not part of the farmer-selection behavior under test.
			await vi.dynamicImportSettled();
			const inventoryFarmer = requireInstance(
				await opened.page.findByRole("combobox", {
					name: "Farmer",
				}),
				HTMLSelectElement,
			);
			// Selection is session-owned across feature pages; choosing a farmer in
			// Inventory also changes Character without retargeting the earlier edit.
			expect(inventoryFarmer.value).toBe("2");
			await fireEvent.change(inventoryFarmer, {
				target: { value: String(before.SaveGame.player.UniqueMultiplayerID) },
			});
			await fireEvent.click(
				opened.page.getByRole("link", { name: "Character" }),
			);
			// The remounted Character panel opens on Profile; reopen Skills to
			// verify that the queued XP edit still belongs to the host.
			await fireEvent.click(
				opened.page.getByRole("tab", { name: "Skills & progression" }),
			);
			await waitFor(() =>
				expect(
					requireInstance(
						opened.page.getByRole("spinbutton", {
							name: "Fishing XP",
						}),
						HTMLInputElement,
					).value,
				).toBe("10000"),
			);
			await opened.model.commands.undo();
			await opened.model.commands.undo();
			expect((await opened.model.snapshot()).document).toEqual(before);
		} finally {
			await opened.dispose();
		}
	});
	it("filters ambiguous farmer choices and rolls back a rejected stale selection with visible feedback", async () => {
		const opened = await open((document) => {
			const guest = structuredClone(document.SaveGame.player);
			guest.UniqueMultiplayerID = 2n;
			guest.name = "Guest";
			const duplicate = structuredClone(guest);
			duplicate.UniqueMultiplayerID = malformedFixture("duplicate");
			duplicate.name = "Duplicate A";
			const secondDuplicate = {
				...structuredClone(duplicate),
				name: "Duplicate B",
			};
			const missing = {
				...structuredClone(guest),
				UniqueMultiplayerID: malformedFixture<bigint>(""),
				name: "Missing identity",
			};
			document.SaveGame.farmhands = [
				guest,
				duplicate,
				secondDuplicate,
				missing,
			];
		});
		try {
			const before = await opened.model.snapshot();
			const farmer = requireInstance(
				opened.page.getByRole("combobox", {
					name: "Farmer",
				}),
				HTMLSelectElement,
			);
			const hostId = String(
				before.document.SaveGame.player.UniqueMultiplayerID,
			);
			expect([...farmer.options].map((option) => option.value)).toEqual([
				hostId,
				"2",
			]);
			expect(
				opened.page.getAllByText(
					"Farmers with missing or ambiguous identities cannot be selected.",
				),
			).toBeTruthy();
			// A stale browser option must still pass the domain command's current
			// identity checks. The portable select shares rejection/rollback behavior.
			const stale = document.createElement("option");
			stale.value = malformedFixture("duplicate");
			stale.textContent = "Stale farmer";
			farmer.append(stale);
			await fireEvent.change(farmer, { target: { value: "duplicate" } });
			await waitFor(() =>
				expect(farmer.getAttribute("aria-invalid")).toBe("true"),
			);
			expect(farmer.value).toBe(hostId);
			expect(
				opened.page.getByText(
					"Choose a farmer with an unambiguous saved identifier.",
				),
			).toBeTruthy();
			expect((await opened.model.snapshot()).document).toEqual(before.document);
			expect((await opened.model.snapshot()).entries).toHaveLength(0);
			await fireEvent.change(farmer, { target: { value: "2" } });
			await opened.model.snapshot();
			await waitFor(() =>
				expect(farmer.getAttribute("aria-invalid")).toBeNull(),
			);
			await waitFor(() =>
				expect(
					opened.page.getByRole("heading", { name: /^Guest$/ }),
				).toBeTruthy(),
			);
			await fireEvent.click(
				opened.page.getByRole("link", { name: "Inventory" }),
			);
			// Inventory starts an unawaited lazy import on navigation. Wait for its
			// module graph before applying the DOM-query timeout; CI transformation
			// time is not part of the farmer-selection behavior under test.
			await vi.dynamicImportSettled();
			const inventoryFarmer = requireInstance(
				await opened.page.findByRole("combobox", {
					name: "Farmer",
				}),
				HTMLSelectElement,
			);
			expect(inventoryFarmer.value).toBe("2");
			expect(
				[...inventoryFarmer.options].map((option) => option.value),
			).toEqual([hostId, "2"]);
			expect((await opened.model.snapshot()).entries).toHaveLength(0);
		} finally {
			await opened.dispose();
		}
	});
});

it("keeps the selected profession and its saved IDs stable across language changes and Review", async () => {
	const opened = await open((save) => {
		rawFarmer(save)["professions"] = [99, 1, 4];
	});
	const { page, model } = opened;
	try {
		// Tiller owns Artisan. The two IDs must be removed together, leaving
		// the unknown profession in both the save and its comparison.
		const tiller = page.getByRole("checkbox", { name: "Tiller" });
		await activeLanguage.activate("fr");
		expect(await page.findByRole("checkbox", { name: "Cultivateur" })).toBe(
			tiller,
		);
		expect(
			page.getByRole("spinbutton", { name: /Agriculture.*XP/ }),
		).toBeTruthy();
		await fireEvent.click(tiller);
		await committed(async () =>
			expect(
				rawFarmer((await model.snapshot()).document)["professions"],
			).toEqual([99]),
		);
		await fireEvent.click(
			page.getByRole("link", { name: "Vérifier les modifications" }),
		);
		await fireEvent.click(
			await page.findByText("Historique des modifications", {
				selector: "summary",
			}),
		);
		const heading = await page.findByText(/Retirer.*Cultivateur/, {
			selector: "strong",
		});
		expect(
			await page.findByRole("cell", {
				name: "Profession inconnue 99, Cultivateur, Artisan",
			}),
		).toBeTruthy();
		await activeLanguage.activate("en");
		await waitFor(() => expect(heading.textContent).toBe("Remove Tiller"));
		await fireEvent.click(page.getByRole("button", { name: "Undo" }));
		await page.findByText(/Undid: Remove Tiller/);
		await activeLanguage.activate("fr");
		await fireEvent.click(
			await page.findByRole("button", { name: "Rétablir" }),
		);
		await page.findByText(/Modification rétablie.*Retirer.*Cultivateur/);
	} finally {
		await activeLanguage.activate("en");
		await opened.dispose();
	}
});
