import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { readQiOrders as readBoard } from "../../src/lib/editor/quests/qi-order-operations.ts";
import {
	type QiOrderTemplates,
	qiOrderTemplatesResource,
} from "../../src/lib/editor/quests/qi-order-templates.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

const definitions = await qiOrderTemplatesResource.promise;
const readQiOrders = (document: Parameters<typeof readBoard>[0]) =>
	readBoard(document, definitions);

it.each(["resolves", "fails"] as const)(
	"keeps saved notices available when loading the catalog %s",
	async (outcome) => {
		const document = calendarFarmFixture();
		Object.assign(document.SaveGame, {
			availableSpecialOrders: [
				{
					questKey: "QiChallenge3",
					orderType: "Qi",
					questName: "Saved kart offer",
				},
				{
					questKey: "QiChallenge4",
					orderType: "Qi",
					questName: "Saved stone offer",
				},
			],
			specialOrders: [
				{ questKey: "Mod.Active", orderType: "Qi", questState: "InProgress" },
			],
		});
		const request = Promise.withResolvers<QiOrderTemplates>();
		const resource = vi
			.spyOn(qiOrderTemplatesResource, "promise", "get")
			.mockReturnValue(request.promise);
		try {
			const opened = await openTestEditor(document);
			const page = render(WorkspaceHarness, { model: opened.model });
			try {
				expect(resource).not.toHaveBeenCalled();
				await fireEvent.click(page.getByRole("link", { name: "Qi orders" }));
				await page.findByText("Loading Qi order templates…");
				expect(page.getByText("2/2 board offers")).toBeTruthy();
				expect(page.getByRole("button", { name: /^Mod.Active/ })).toBeTruthy();
				await fireEvent.click(
					page.getByRole("button", { name: /^Saved stone offer/ }),
				);
				expect(
					page.getByRole("checkbox", { name: "Offer Saved stone offer" }),
				).toHaveProperty("disabled", true);

				if (outcome === "resolves") {
					request.resolve(definitions);
					await page.findByRole("region", {
						name: "Four Precious Stones order",
					});
				} else {
					request.reject(new Error("Sample Qi order templates unavailable"));
					await page.findByText(/Qi order templates could not be loaded/);
				}
				const label =
					outcome === "resolves" ? "Four Precious Stones" : "Saved stone offer";
				expect(
					page.getByRole("region", { name: `${label} order` }),
				).toBeTruthy();
				expect(
					page.getByRole("checkbox", { name: `Offer ${label}` }),
				).toHaveProperty("disabled", outcome === "fails");
			} finally {
				page.unmount();
				await opened.close();
			}
		} finally {
			request.resolve(definitions);
			resource.mockRestore();
		}
	},
);

// The real workspace exercises discrete offer fields, coordinated dialogs and
// global Undo through one file queue; no domain transaction is stubbed out.
it("enforces the shared board cap and confirms atomic activation/cancellation with Undo", async () => {
	const document = calendarFarmFixture();
	Object.assign(document.SaveGame, {
		availableSpecialOrders: [],
		specialOrders: [],
	});
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Qi orders" }));
		await fireEvent.click(
			await page.findByRole("button", { name: /^Let's Play A Game/ }),
		);
		await fireEvent.click(
			page.getByRole("checkbox", { name: "Offer Let's Play A Game" }),
		);
		await fireEvent.click(
			page.getByRole("button", { name: /^Four Precious Stones/ }),
		);
		await fireEvent.click(
			page.getByRole("checkbox", { name: "Offer Four Precious Stones" }),
		);
		await opened.model.snapshot();
		await fireEvent.click(
			page.getByRole("button", { name: /^Qi's Hungry Challenge/ }),
		);
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("checkbox", {
						name: "Offer Qi's Hungry Challenge",
					}),
					HTMLInputElement,
				).disabled,
			).toBe(true),
		);
		const confirm = async (title: string, button: string) => {
			const dialog = page
				.getByRole("heading", { name: title, hidden: true })
				.closest("dialog");
			if (!dialog) throw new Error("Missing Qi action dialog");
			// Exercise the browser's native modal and form lifecycle.
			await fireEvent.click(page.getByRole("button", { name: button }));
			expect(dialog.open).toBe(true);
			const form = dialog.querySelector("form");
			if (!form) throw new Error("Missing Qi action form");
			await fireEvent.submit(form);
			await opened.model.snapshot();
			// Successful state transitions replace this action component. The old
			// dialog can be detached before its native close method is reached.
			await waitFor(() =>
				expect(!dialog.isConnected || !dialog.open).toBe(true),
			);
		};
		await confirm(
			"Start Qi's Hungry Challenge?",
			"Make Qi's Hungry Challenge active",
		);
		const accepted = await opened.model.snapshot();
		const view = readQiOrders(accepted.document);
		expect(view.rows.find((row) => row.key === "QiChallenge3")?.offered).toBe(
			false,
		);
		expect(view.rows.find((row) => row.key === "QiChallenge4")?.offered).toBe(
			true,
		);
		expect(view.rows.find((row) => row.key === "QiChallenge5")?.state).toBe(
			"InProgress",
		);
		expect(accepted.entries).toHaveLength(3);
		await confirm(
			"Cancel Qi's Hungry Challenge?",
			"Cancel Qi's Hungry Challenge",
		);
		expect(
			readQiOrders((await opened.model.snapshot()).document).rows.find(
				(row) => row.key === "QiChallenge5",
			)?.state,
		).toBeUndefined();
		await opened.model.commands.undo();
		expect((await opened.model.snapshot()).document).toEqual(accepted.document);
		await fireEvent.click(page.getByRole("link", { name: "Farm settings" }));
		await fireEvent.click(page.getByRole("link", { name: "Qi orders" }));
		await fireEvent.click(
			await page.findByRole("button", { name: /^Let's Play A Game/ }),
		);
		await fireEvent.click(
			page.getByRole("button", { name: /^Qi's Hungry Challenge/ }),
		);
		expect(
			page.getByRole("button", { name: "Cancel Qi's Hungry Challenge" }),
		).toBeTruthy();
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("keeps completed and unknown active orders visible and read-only", async () => {
	const document = calendarFarmFixture();
	Object.assign(document.SaveGame, {
		availableSpecialOrders: [],
		specialOrders: [
			{
				questKey: "QiChallenge3",
				orderType: "Qi",
				questState: "Complete",
				unclaimedRewardsIDs: [44],
				opaque: "keep",
			},
			{
				questKey: "Mod.Unknown",
				orderType: "Qi",
				questState: "InProgress",
				opaque: "preserve",
			},
		],
	});
	const opened = await openTestEditor(document);
	const before = await opened.model.snapshot();
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Qi orders" }));
		await fireEvent.click(
			await page.findByRole("button", { name: /^Let's Play A Game/ }),
		);
		expect(
			requireInstance(
				page.getByRole("checkbox", {
					name: "Offer Let's Play A Game",
				}),
				HTMLInputElement,
			).disabled,
		).toBe(true);
		expect(page.getAllByText("Completed", { exact: true })[0]).toBeTruthy();
		expect(
			page.queryByRole("button", { name: "Cancel Let's Play A Game" }),
		).toBeNull();
		await fireEvent.click(page.getByRole("button", { name: /^Mod.Unknown/ }));
		expect(
			requireInstance(
				page.getByRole("checkbox", {
					name: "Offer Mod.Unknown",
				}),
				HTMLInputElement,
			).disabled,
		).toBe(true);
		expect((await opened.model.snapshot()).document).toEqual(before.document);
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("browses and filters Qi notices without changing offers, progress or history", async () => {
	const opened = await openTestEditor(calendarFarmFixture());
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Qi orders" }));
		const notice = await page.findByRole("button", {
			name: /^Four Precious Stones/,
		});
		const before = await opened.model.snapshot();
		await fireEvent.click(notice);
		expect(
			page.getByRole("region", { name: "Four Precious Stones order" }),
		).toBeTruthy();
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search Qi orders" }),
			{
				target: { value: "Junimo Kart" },
			},
		);
		expect(
			page.getByRole("button", { name: /^Let's Play A Game/ }),
		).toBeTruthy();
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search Qi orders" }),
			{
				target: { value: "no matching notice" },
			},
		);
		expect(page.getByText("No Qi orders match your search.")).toBeTruthy();
		expect(page.queryByRole("checkbox")).toBeNull();
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search Qi orders" }),
			{
				target: { value: "" },
			},
		);
		expect(
			page.getByRole("button", { name: /^Four Precious Stones/ }),
		).toBeTruthy();
		expect((await opened.model.snapshot()).document).toEqual(before.document);
		expect((await opened.model.snapshot()).entries).toEqual(before.entries);
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("keeps a filtered Qi order selected and translates its saved offer, history and reversal", async () => {
	const document = calendarFarmFixture();
	Object.assign(document.SaveGame, {
		availableSpecialOrders: [],
		specialOrders: [],
	});
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Qi orders" }));
		await fireEvent.click(
			await page.findByRole("button", { name: /^Four Precious Stones/ }),
		);
		const search = page.getByRole("searchbox");
		await fireEvent.input(search, { target: { value: "Four Precious" } });
		const offer = page.getByRole("checkbox", {
			name: "Offer Four Precious Stones",
		});
		// An English query still identifies the same order when French text arrives.
		await activeLanguage.activate("fr");
		expect(
			await page.findByRole("checkbox", {
				name: /Proposer «.Quatre pierres précieuses.»/,
			}),
		).toBe(offer);
		expect(page.getByRole("searchbox")).toBe(search);
		await fireEvent.input(search, { target: { value: "défi de pierres" } });
		await activeLanguage.activate("en");
		expect(
			await page.findByRole("checkbox", { name: "Offer Four Precious Stones" }),
		).toBe(offer);
		await fireEvent.click(offer);
		const saved = await opened.model.snapshot();
		expect(saved.document.SaveGame.availableSpecialOrders?.[0]?.questKey).toBe(
			"QiChallenge4",
		);
		expect(saved.entries).toHaveLength(1);
		// The history operation and the independent net comparison should both
		// retranslate without a second edit or another catalog selection.
		await fireEvent.click(
			await page.findByRole("link", { name: "Review changes" }),
		);
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const action = await page.findByText("Offer Four Precious Stones", {
			selector: "strong",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(action.textContent).toMatch(
				/Proposer «.Quatre pierres précieuses.»/,
			),
		);
		const group = within(
			await page.findByRole("region", { name: "Commandes de Qi" }),
		);
		await group.findByText("Quatre pierres précieuses");
		expect(group.getByText("Offre sur le tableau")).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(
			/Modification annulée.*Proposer.*Quatre pierres précieuses/,
		);
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(
			/Modification rétablie.*Proposer.*Quatre pierres précieuses/,
		);
		expect((await opened.model.snapshot()).document).toEqual(saved.document);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
