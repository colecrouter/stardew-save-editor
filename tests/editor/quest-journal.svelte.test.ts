import { fireEvent, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { questFeedback } from "../../src/lib/editor/quests/i18n/quest-labels.svelte.ts";
import { readQuestJournals } from "../../src/lib/editor/quests/quest-operations.ts";
import {
	type QuestDefinitions,
	storyQuestsResource,
} from "../../src/lib/editor/quests/story-quests.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { renderTestWorkspace } from "./workspace.ts";

const quest = (extra: Record<string, unknown> = {}) => ({
	$type: "StardewValley.Quests.Quest" as const,
	_questTitle: "Delivery",
	_questDescription: "A journal quest",
	_currentObjective: "Bring the requested item",
	id: "custom",
	completed: false,
	dailyQuest: false,
	destroy: false,
	canBeCancelled: true,
	moneyReward: 100,
	daysLeft: 0,
	questType: 1,
	nextQuests: [],
	...extra,
});
async function open(quests = [quest()], extra: Record<string, unknown> = {}) {
	const document = calendarFarmFixture();
	const host = document.SaveGame.player;
	Object.assign(host, { questLog: quests, ...extra });
	const guest = structuredClone(host);
	guest.UniqueMultiplayerID = 2n;
	guest.name = "Guest";
	Object.assign(guest, { questLog: [quest({ moneyReward: 700 })] });
	document.SaveGame.farmhands = [guest];
	const opened = await renderTestWorkspace(document, "Quest journal");
	return { ...opened, hostId: String(host.UniqueMultiplayerID) };
}
// Continuous values publish immediately, but one gesture belongs to its captured
// quest/farmer even when the next selection is submitted before it completes.
it("groups journal reward typing and never retargets queued edits to another farmer", async () => {
	const opened = await open();
	const { page, model } = opened;
	try {
		const reward = page.getByRole("spinbutton", {
			name: "Delivery gold reward",
		});
		await fireEvent.focus(reward);
		await fireEvent.input(reward, { target: { value: "200" } });
		await fireEvent.input(reward, { target: { value: "500" } });
		await fireEvent.change(page.getByRole("combobox", { name: "Farmer" }), {
			target: { value: "2" },
		});
		const snapshot = await model.snapshot();
		expect(snapshot.entries).toHaveLength(1);
		expect(
			readQuestJournals(snapshot.document).find(
				(owner) => owner.farmerId === opened.hostId,
			)?.quests[0]?.reward,
		).toBe(500);
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("spinbutton", {
						name: "Delivery gold reward",
					}),
					HTMLInputElement,
				).value,
			).toBe("700"),
		);
		await model.commands.undo();
		await fireEvent.change(page.getByRole("combobox", { name: "Farmer" }), {
			target: { value: opened.hostId },
		});
		await model.snapshot();
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("spinbutton", {
						name: "Delivery gold reward",
					}),
					HTMLInputElement,
				).value,
			).toBe("100"),
		);
	} finally {
		await opened.dispose();
	}
});
it.each(["resolves", "fails"] as const)(
	"keeps the saved quest controls mounted when the follow-up request %s",
	async (outcome) => {
		const exported = await storyQuestsResource.promise;
		const request = Promise.withResolvers<QuestDefinitions>();
		const resource = vi
			.spyOn(storyQuestsResource, "promise", "get")
			.mockReturnValue(request.promise);
		try {
			const opened = await open([quest({ nextQuests: ["7", "126"] })]);
			try {
				const { page } = opened;
				await page.findByText("Loading quest follow-ups…");
				const reward = page.getByRole("spinbutton", {
					name: "Delivery gold reward",
				});
				const remove = page.getByRole("button", { name: "Remove Delivery" });
				const complete = () =>
					page.getByRole("button", { name: "Complete Delivery" });
				expect(complete()).toHaveProperty("disabled", true);
				expect(remove).toHaveProperty("disabled", false);

				if (outcome === "resolves") {
					request.resolve(exported);
					await page.findByText("Completion starts: Raising Animals.");
					await page.findByText(
						/Finish this quest in-game to start Errand for your Wife/,
					);
				} else {
					request.reject(new Error("Sample quest definitions unavailable"));
					await page.findByText(/Quest follow-ups could not be loaded/);
				}
				expect(complete()).toHaveProperty("disabled", outcome === "fails");
				expect(
					page.getByRole("spinbutton", { name: "Delivery gold reward" }),
				).toBe(reward);
				expect(page.getByRole("button", { name: "Remove Delivery" })).toBe(
					remove,
				);
			} finally {
				await opened.dispose();
			}
		} finally {
			request.resolve(exported);
			resource.mockRestore();
		}
	},
);

// Completion is deliberate and atomic: even when the backpack cannot receive a
// ticket, the receipt explains what happened and Undo restores the whole journal.
it("confirms completion, reports a lost Prize Ticket and restores all consequences with Undo", async () => {
	const opened = await open([quest({ dailyQuest: true })], {
		stats: {
			Values: [
				{
					key: "BillboardQuestsDone",
					value: 2,
				},
			],
		},
		items: Array.from({ length: 12 }, () => ({
			$type: "$unknown",
			$xmlType: { name: "ModItem", namespace: "" },
			opaque: "keep",
		})),
		mailReceived: [],
		activeDialogueEvents: [],
		previousActiveDialogueEvents: [],
	});
	const { page, model } = opened;
	try {
		const before = await model.snapshot();
		const dialog = page
			.getByRole("heading", { name: "Complete Delivery?", hidden: true })
			.closest("dialog");
		if (!dialog) throw new Error("Missing confirmation");
		dialog.showModal = () => {
			dialog.open = true;
		};
		dialog.close = () => {
			dialog.open = false;
		};
		await fireEvent.click(
			page.getByRole("button", { name: /^Complete Delivery$/ }),
		);
		expect(dialog.open).toBe(true);
		expect((await model.snapshot()).entries).toHaveLength(0);
		const form = dialog.querySelector("form");
		if (!form) throw new Error("Missing form");
		await fireEvent.submit(form);
		await model.snapshot();
		await waitFor(() =>
			expect(
				page.getByText(/No safe backpack slot was available/),
			).toBeTruthy(),
		);
		// Re-render the receipt from the completed operation. Switching
		// language must never issue the reward a second time.
		await activeLanguage.activate("fr");
		await page.findByText(
			/Aucun emplacement sûr n’était disponible dans le sac à dos pour le ticket gagnant/,
		);
		await activeLanguage.activate("en");
		const after = await model.snapshot();
		expect(after.entries).toHaveLength(1);
		expect(
			readQuestJournals(after.document).find(
				(owner) => owner.farmerId === opened.hostId,
			)?.quests[0]?.completed,
		).toBe(true);
		expect(after.document.SaveGame.player.items).toEqual(
			before.document.SaveGame.player.items,
		);
		await model.commands.undo();
		expect((await model.snapshot()).document).toEqual(before.document);
	} finally {
		await activeLanguage.activate("en");
		await opened.dispose();
	}
});
// Imported duplicates must be visible without Svelte key collisions. They do not
// acquire distinct command authority merely because two cards were rendered.
it("renders duplicate quest identities read-only without crashing", async () => {
	const opened = await open([quest(), quest()]);
	try {
		const notices = within(
			opened.page.getByRole("navigation", { name: "Quest notices" }),
		).getAllByRole("button", { name: /^Delivery/ });
		expect(notices).toHaveLength(2);
		for (const notice of notices) {
			await fireEvent.click(notice);
			expect(
				opened.page.getByRole("region", { name: "Delivery quest" }),
			).toBeTruthy();
			for (const button of opened.page.getAllByRole("button", {
				name: /^(Complete|Remove) Delivery$/,
			}))
				expect(button.hasAttribute("disabled")).toBe(true);
		}
	} finally {
		await opened.dispose();
	}
});

it("browses notices without history and closes a reward gesture before selecting another quest", async () => {
	const opened = await open([
		quest(),
		quest({ id: "second", _questTitle: "Another request", moneyReward: 400 }),
	]);
	const { page, model } = opened;
	try {
		const before = await model.snapshot();
		const notices = within(
			page.getByRole("navigation", { name: "Quest notices" }),
		);
		await fireEvent.click(
			notices.getByRole("button", { name: /^Another request/ }),
		);
		expect(
			page.getByRole("spinbutton", { name: "Another request gold reward" }),
		).toHaveProperty("value", "400");
		expect((await model.snapshot()).document).toEqual(before.document);
		expect((await model.snapshot()).entries).toEqual(before.entries);
		await fireEvent.click(notices.getByRole("button", { name: /^Delivery/ }));
		const reward = page.getByRole("spinbutton", {
			name: "Delivery gold reward",
		});
		await fireEvent.focus(reward);
		await fireEvent.input(reward, { target: { value: "250" } });
		await fireEvent.click(
			notices.getByRole("button", { name: /^Another request/ }),
		);
		const after = await model.snapshot();
		expect(after.entries).toHaveLength(1);
		const quests = readQuestJournals(after.document).find(
			(owner) => owner.farmerId === opened.hostId,
		)?.quests;
		expect(quests?.find((row) => row.title === "Delivery")?.reward).toBe(250);
		expect(quests?.find((row) => row.title === "Another request")?.reward).toBe(
			400,
		);
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search quests" }),
			{
				target: { value: "no matching quest" },
			},
		);
		expect(page.getByText("No quests match your search.")).toBeTruthy();
		expect(page.queryByRole("group", { name: "Selected notice" })).toBeNull();
		expect((await model.snapshot()).entries).toHaveLength(1);
		await model.commands.undo();
		expect((await model.snapshot()).document).toEqual(before.document);
	} finally {
		await opened.dispose();
	}
});

// Localized text must not change the selected field, saved quest, or history.
it("keeps a French search, rejected edit and corrected reward through language switches", async () => {
	const opened = await open([
		quest({
			id: "7",
			_questTitle: "Raising Animals",
			_questDescription: "Sample building quest for the coop.",
			daysLeft: 1,
		}),
	]);
	const { page, model } = opened;
	try {
		const reward = page.getByRole("spinbutton", {
			name: "Raising Animals gold reward",
		});
		await activeLanguage.activate("fr");
		expect(
			await page.findByRole("spinbutton", {
				name: /Récompense en or.*Élevage/,
			}),
		).toBe(reward);
		await page.findByRole("button", { name: /Élevage.*1 jour restant/ });
		await page.findByText("Bring the requested item");
		const search = page.getByRole("searchbox", {
			name: "Rechercher une quête",
		});
		await fireEvent.input(search, { target: { value: "poulailler" } });
		await fireEvent.focus(reward);
		await fireEvent.input(reward, { target: { value: "100000" } });
		await page.findByText("Choisissez une action valide dans le journal.");
		expect(questFeedback(new Error("Choose a valid journal action."))).toBe(
			"Choose a valid journal action.",
		);
		await activeLanguage.activate("en");
		await page.findByText("Choose a valid journal action.");
		expect(reward.getAttribute("aria-invalid")).toBe("true");
		expect(
			page.getByRole("spinbutton", { name: "Raising Animals gold reward" }),
		).toBe(reward);
		await fireEvent.input(reward, { target: { value: "250" } });
		await fireEvent.blur(reward);
		const snapshot = await model.snapshot();
		expect(snapshot.entries).toHaveLength(1);
		expect(snapshot.document.SaveGame.player.questLog?.[0]).toMatchObject({
			id: "7",
			_questTitle: "Raising Animals",
			moneyReward: 250,
		});
		await waitFor(() => expect(reward.getAttribute("aria-invalid")).toBeNull());
		await activeLanguage.activate("fr");
		await fireEvent.click(
			await page.findByRole("link", { name: "Vérifier les modifications" }),
		);
		await fireEvent.click(
			await page.findByText("Historique des modifications", {
				selector: "summary",
			}),
		);
		const heading = await page.findByText("Modifier Élevage", {
			selector: "strong",
		});
		await page.findByRole("row", {
			name: /Élevage · Récompense en or.*100 250/,
		});
		await activeLanguage.activate("en");
		await waitFor(() =>
			expect(heading.textContent).toBe("Update Raising Animals"),
		);
		await fireEvent.click(page.getByRole("button", { name: "Undo" }));
		await page.findByText(/Undid: Update Raising Animals/);
		await activeLanguage.activate("fr");
		await fireEvent.click(
			await page.findByRole("button", { name: "Rétablir" }),
		);
		await page.findByText(/Modification rétablie.*Modifier Élevage/);
	} finally {
		await activeLanguage.activate("en");
		await opened.dispose();
	}
});
