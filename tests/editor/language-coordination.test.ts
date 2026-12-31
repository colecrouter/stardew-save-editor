import { afterEach, expect, it, vi } from "vitest";
import { commitLocale, loadLocale } from "wuchale/load-utils";

import { activeLanguage } from "$lib/i18n/language.svelte.ts";

// Keep native loader registration, but control staging and publication.
vi.mock("wuchale/load-utils", async (importOriginal) => ({
	...(await importOriginal<typeof import("wuchale/load-utils")>()),
	loadLocale: vi.fn<typeof loadLocale>(),
	commitLocale: vi.fn<typeof commitLocale>(),
}));
afterEach(async () => {
	await activeLanguage.activate("en");
	vi.resetAllMocks();
	vi.unstubAllGlobals();
});

it("leaves the language and preference intact when downloading fails", async () => {
	const setItem = vi.fn<Storage["setItem"]>();
	vi.stubGlobal("localStorage", { setItem });
	vi.mocked(loadLocale).mockRejectedValueOnce(new Error("offline"));
	await expect(activeLanguage.choose("fr")).rejects.toThrow("offline");
	expect(activeLanguage.current).toBe("en");
	expect(commitLocale).not.toHaveBeenCalled();
	expect(setItem).not.toHaveBeenCalled();
	await activeLanguage.choose("fr");
	expect(activeLanguage.current).toBe("fr");
	expect(setItem).toHaveBeenCalledWith("stardew-editor.language", "fr");
});

it("uses browser order and keeps switching when storage is blocked", async () => {
	function blocked() {
		throw new Error("blocked");
	}
	vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
	vi.stubGlobal("navigator", { languages: ["fr-CA"] });
	await activeLanguage.initialize();
	expect(activeLanguage.current).toBe("fr");
	await activeLanguage.choose("en");
	expect(activeLanguage.current).toBe("en");
});

it("recovers from an unavailable saved language without overwriting it", async () => {
	const setItem = vi.fn<Storage["setItem"]>();
	vi.stubGlobal("localStorage", { getItem: () => "fr", setItem });
	vi.stubGlobal("navigator", { languages: ["en"] });
	vi.mocked(loadLocale).mockRejectedValueOnce(new Error("offline"));
	await activeLanguage.initialize();
	expect(vi.mocked(loadLocale).mock.calls).toEqual([
		["fr", false],
		["en", false],
	]);
	expect(activeLanguage.current).toBe("en");
	expect(setItem).not.toHaveBeenCalled();
});

it("discards a superseded download before committing the latest choice", async () => {
	const pending = Promise.withResolvers<void>();
	vi.mocked(loadLocale).mockReturnValueOnce(pending.promise);
	const first = activeLanguage.activate("fr");
	await Promise.resolve();
	const second = activeLanguage.activate("en");
	expect(loadLocale).toHaveBeenCalledTimes(1);
	pending.resolve();
	await Promise.all([first, second]);
	expect(vi.mocked(commitLocale).mock.calls).toEqual([["en"]]);
	expect(activeLanguage.current).toBe("en");
});
