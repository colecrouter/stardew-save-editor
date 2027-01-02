import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { setInventoryItem } from "../../src/lib/editor/inventory/inventory-operations.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { backpackFixture } from "../helpers/fixtures/inventory.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("builds review only while visible, shows final values and removes restored edits from export review", async () => {
	const opened = await openTestEditor(editorFixture());
	const review = vi.spyOn(opened.model.commands, "review");
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		const initial = await opened.model.snapshot();
		await opened.model.commands.execute([
			{ type: "farm-name", value: "Juniper" },
		]);
		expect(review).not.toHaveBeenCalled();
		const beforeReview = await opened.model.snapshot();
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		const group = () => page.getByRole("region", { name: "Farm settings" });
		await page.findByRole("region", { name: "Farm settings" });
		expect(
			within(group()).getByRole("columnheader", { name: "Before" }),
		).toBeTruthy();
		expect(
			within(group()).getByRole("columnheader", { name: "After" }),
		).toBeTruthy();
		expect(within(group()).getByRole("cell", { name: "Juniper" })).toBeTruthy();
		expect((await opened.model.snapshot()).entries).toEqual(
			beforeReview.entries,
		);
		expect((await opened.model.snapshot()).revision).toBe(
			beforeReview.revision,
		);
		await fireEvent.click(page.getByRole("link", { name: "Farm settings" }));
		const calls = review.mock.calls.length;
		await opened.model.commands.execute([
			{ type: "farm-name", value: "Orchard" },
		]);
		expect(review).toHaveBeenCalledTimes(calls);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await waitFor(() =>
			expect(
				within(group()).getByRole("cell", { name: "Orchard" }),
			).toBeTruthy(),
		);
		expect(within(group()).queryByRole("cell", { name: "Juniper" })).toBeNull();
		// Restore the imported value through a real edit rather than Undo: history
		// remains nonempty while the export comparison must become empty.
		await opened.model.commands.execute([
			{ type: "farm-name", value: initial.document.SaveGame.player.farmName },
		]);
		await page.findByText("No exported changes from the imported save.");
		expect((await opened.model.snapshot()).entries.length).toBeGreaterThan(0);
		expect(
			page.getByText("Edit history", { selector: "summary" }),
		).toBeTruthy();
	} finally {
		page.unmount();
		review.mockRestore();
		await opened.close();
	}
});

it("keeps unclassified saved data visible instead of reporting an empty export", async () => {
	const { Effect } = await import("effect");
	const { TransactionDraft } =
		await import("../../src/lib/editor/session/transaction-draft");
	const opened = await openTestEditor(editorFixture());
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await opened.model.commands.transact(
			Effect.gen(function* () {
				const draft = yield* TransactionDraft;
				yield* draft.mutate((state) => {
					Object.assign(state.document.SaveGame, { moddedCounter: 1 });
				});
			}),
		);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		const other = await page.findByRole("region", {
			name: "Other save changes",
		});
		expect(
			within(other).getByText("/SaveGame/moddedCounter", {
				selector: "code",
			}),
		).toBeTruthy();
		expect(page.queryByText("No changes to export")).toBeNull();
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("ignores a late comparison after a newer committed revision is displayed", async () => {
	const opened = await openTestEditor(editorFixture());
	await opened.model.commands.execute([
		{ type: "farm-name", value: "Juniper" },
	]);
	const earlier = await opened.model.commands.review();
	let release: (() => void) | undefined;
	const read = vi.spyOn(opened.model.commands, "review").mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				release = () => resolve(earlier);
			}),
	);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await waitFor(() => expect(read).toHaveBeenCalledOnce());
		await opened.model.commands.execute([
			{ type: "farm-name", value: "Orchard" },
		]);
		await page.findByRole("cell", { name: "Orchard" });
		release?.();
		await Promise.resolve();
		expect(page.getByRole("cell", { name: "Orchard" })).toBeTruthy();
		expect(page.queryByRole("cell", { name: "Juniper" })).toBeNull();
	} finally {
		release?.();
		page.unmount();
		read.mockRestore();
		await opened.close();
	}
});

it("translates Inventory history after the edited item moves and leaves its slot", async () => {
	const opened = await openTestEditor(backpackFixture());
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		const initial = await opened.model.snapshot();
		const entityId = initial.identities["1"]?.[4];
		if (entityId === undefined) throw new Error("Missing parsnip handle");
		await opened.model.commands.transact(
			setInventoryItem({ ownerId: "1", entityId, property: "stack", value: 7 }),
		);
		await opened.model.commands.execute([
			{ type: "item-move", ownerId: "1", slot: 4, toOwnerId: "1", toSlot: 2 },
		]);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const first = await page.findByText(/Host.*Parsnip.*Quantity.*7/, {
			selector: "strong",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(first.textContent).toMatch(/Host.*Panais.*Quantité.*7/i),
		);
		const inventory = within(
			await page.findByRole("region", { name: "Inventaire" }),
		);
		await inventory.findByText(/Panais · Quantité/i);
		expect(inventory.getByText(/Sac à dos · Emplacement 5/)).toBeTruthy();
		// The original edit must not depend on looking up a now-removed entity.
		await opened.model.commands.execute([
			{ type: "item-remove", ownerId: "1", slot: 2 },
		]);
		await page.findByText(/Retrait d’un objet.*Emplacement 3/, {
			selector: "strong",
		});
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(
			/Modification annulée.*Retrait d’un objet.*Emplacement 3/,
		);
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(
			/Modification rétablie.*Retrait d’un objet.*Emplacement 3/,
		);
		expect(first.textContent).toMatch(/Panais.*Quantité.*7/i);
		await activeLanguage.activate("en");
		await waitFor(() =>
			expect(first.textContent).toMatch(/Parsnip.*Quantity.*7/),
		);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
