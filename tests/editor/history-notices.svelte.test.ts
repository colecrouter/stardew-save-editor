import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { EventCopyResource } from "../../src/lib/editor/events/event-copy.svelte.ts";
import { setEventSeen } from "../../src/lib/editor/events/event-operations.ts";
import { setFarmSettings } from "../../src/lib/editor/farm/farm-operations.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("announces Undo in command order and in one language while a label loads", async () => {
	const document = calendarFarmFixture();
	Object.assign(document.SaveGame.player, {
		UniqueMultiplayerID: 1n,
		eventsSeen: [],
	});
	// Hold the first label's catalog while the second needs no download.
	const catalog =
		Promise.withResolvers<Awaited<ReturnType<EventCopyResource["load"]>>>();
	const load = vi
		.spyOn(EventCopyResource.prototype, "load")
		.mockReturnValue(catalog.promise);
	const opened = await openTestEditor(document);
	const { commands, atomBindings } = opened.model;
	const page = render(WorkspaceHarness, { model: opened.model });
	const messages = () =>
		atomBindings.registry
			.get(atomBindings.notice)
			.map((notice) => notice.message);
	try {
		await commands.transact(setFarmSettings({ name: "Meadow" }));
		await commands.transact(
			setEventSeen({ farmerId: "1", id: "Mod.Scene", seen: true }),
		);
		const undo = page.getByRole("button", { name: "Undo" });
		await fireEvent.click(undo);
		await fireEvent.click(undo);
		await waitFor(async () =>
			expect((await opened.model.snapshot()).cursor).toBe(0),
		);
		// The farm label is ready, but it must not overtake the earlier action.
		expect(messages()).toEqual([]);
		// Switching now must not pair an English label with a French sentence.
		await activeLanguage.activate("fr");
		catalog.resolve({
			summaries: {},
			venues: new Map(),
			characters: new Map(),
		});
		await waitFor(() => expect(messages()).toHaveLength(2));
		expect(messages()[0]).toMatch(/Modification annulée.*Événement Mod\.Scene/);
		expect(messages()[1]).toMatch(/Modification annulée.*Meadow/);
		expect(messages().join()).not.toMatch(/Mark|Rename/);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
		load.mockRestore();
	}
});
