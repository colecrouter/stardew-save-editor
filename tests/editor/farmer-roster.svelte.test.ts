import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

// Reassignment must publish through the workspace's queue and preserve the
// identity selected by other panels, even when that farmer becomes the host.
it("reassigns farmers with keyboard buttons and native dragging while preserving selection and Undo", async () => {
	const document = calendarFarmFixture(),
		host = document.SaveGame.player,
		guest = structuredClone(host);
	const hostId = String(host.UniqueMultiplayerID),
		hostName = host.name;
	Object.assign(host, { homeLocation: "FarmHouse" });
	Object.assign(guest, {
		UniqueMultiplayerID: 123456789n,
		name: "Guest",
		homeLocation: "CabinGuest",
	});
	document.SaveGame.farmhands = [guest];
	const opened = await openTestEditor(document);
	await opened.model.commands.selectFarmer("123456789");
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Farmhands" }));
		const up = await page.findByRole("button", { name: "Move Guest up" });
		// Reassignment in French must still promote the original guest, even
		// when a language change occurs while the action is focused.
		up.focus();
		await activeLanguage.activate("fr");
		expect(await page.findByRole("button", { name: "Monter Guest" })).toBe(up);
		await fireEvent.click(up);
		await waitFor(async () =>
			expect(
				(await opened.model.snapshot()).document.SaveGame.player
					.UniqueMultiplayerID,
			).toBe(123456789n),
		);
		expect(
			opened.model.atomBindings.registry.get(
				opened.model.atomBindings.selectedFarmerId,
			),
		).toBe("123456789");
		await activeLanguage.activate("en");
		await page.findByRole("button", { name: "Move Guest up" });
		expect(
			requireInstance(
				page.getByRole("button", {
					name: "Move Guest up",
				}),
				HTMLButtonElement,
			).disabled,
		).toBe(true);
		const source = page
			.getByRole("group", { name: "Exchange with Guest" })
			.querySelector("header");
		if (!source) throw new Error("Missing drag header");
		await fireEvent(
			source,
			new DragEvent("dragstart", {
				bubbles: true,
				cancelable: true,
				dataTransfer: new DataTransfer(),
			}),
		);
		await fireEvent(
			page.getByRole("group", { name: `Exchange with ${hostName}` }),
			new DragEvent("drop", { bubbles: true, cancelable: true }),
		);
		await waitFor(async () =>
			expect(
				String(
					(await opened.model.snapshot()).document.SaveGame.player
						.UniqueMultiplayerID,
				),
			).toBe(hostId),
		);
		await fireEvent.click(page.getByRole("button", { name: "Undo" }));
		await waitFor(async () =>
			expect(
				(await opened.model.snapshot()).document.SaveGame.player
					.UniqueMultiplayerID,
			).toBe(123456789n),
		);
		await fireEvent.click(page.getByRole("button", { name: "Redo" }));
		await waitFor(async () =>
			expect(
				String(
					(await opened.model.snapshot()).document.SaveGame.player
						.UniqueMultiplayerID,
				),
			).toBe(hostId),
		);
		expect(
			opened.model.atomBindings.registry.get(
				opened.model.atomBindings.selectedFarmerId,
			),
		).toBe("123456789");
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
