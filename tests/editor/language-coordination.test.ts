import { get } from "svelte/store";
import { afterEach, expect, it, vi } from "vitest";

import { activeLanguage } from "$lib/i18n/active-language.ts";
import { prepareLanguage } from "$lib/i18n/catalogs/prepare.ts";
import { chooseLanguage, initializeLanguage } from "$lib/i18n/coordination.ts";

// Control the download boundary without importing browser catalogs in Node.
vi.mock("$lib/i18n/catalogs/prepare.ts", () => ({
	prepareLanguage: vi.fn<typeof prepareLanguage>(),
}));

afterEach(() => {
	activeLanguage.set("en");
	vi.resetAllMocks();
	vi.unstubAllGlobals();
});

it("leaves the language and preference intact when downloading fails", async () => {
	const setItem = vi.fn<Storage["setItem"]>();
	vi.stubGlobal("localStorage", { setItem });
	vi.mocked(prepareLanguage).mockRejectedValueOnce(new Error("offline"));
	await expect(chooseLanguage("fr")).rejects.toThrow("offline");
	expect(get(activeLanguage)).toBe("en");
	expect(setItem).not.toHaveBeenCalled();
	await chooseLanguage("fr");
	expect(get(activeLanguage)).toBe("fr");
	expect(setItem).toHaveBeenCalledWith("stardew-editor.language", "fr");
});

it("uses browser order and keeps switching when storage is blocked", async () => {
	function blocked() {
		throw new Error("blocked");
	}
	vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
	vi.stubGlobal("navigator", { languages: ["fr-CA"] });
	await initializeLanguage();
	expect(get(activeLanguage)).toBe("fr");
	await chooseLanguage("en");
	expect(get(activeLanguage)).toBe("en");
});

it("recovers from an unavailable saved language without overwriting it", async () => {
	const setItem = vi.fn<Storage["setItem"]>();
	vi.stubGlobal("localStorage", { getItem: () => "fr", setItem });
	vi.stubGlobal("navigator", { languages: ["en"] });
	vi.mocked(prepareLanguage).mockRejectedValueOnce(new Error("offline"));
	await initializeLanguage();
	expect(vi.mocked(prepareLanguage).mock.calls).toEqual([["fr"], ["en"]]);
	expect(get(activeLanguage)).toBe("en");
	expect(setItem).not.toHaveBeenCalled();
});
