import { expect, it, vi } from "vitest";

import { localizedNames, localizedTable } from "$lib/i18n/resources.svelte.ts";
import { ResourceRequest } from "$lib/shared/resource-request.ts";

it("shares pending translations without changing a separate language request", async () => {
	const pending = Promise.withResolvers<string>();
	const load = vi.fn<() => Promise<string>>(() => pending.promise);
	const table = localizedTable({ fr: load }, "source");
	expect(load).not.toHaveBeenCalled();
	const first = table.forLanguage("fr");
	const second = table.forLanguage("fr");
	expect(load).toHaveBeenCalledTimes(1);
	const english = table.forLanguage("en");
	pending.resolve("traduit");
	expect(await Promise.all([first, second, english])).toEqual([
		"traduit",
		"traduit",
		"source",
	]);
	expect(await table.forLanguage("fr")).toBe("traduit");
	expect(load).toHaveBeenCalledTimes(1);
});

it("retries a missing name table without downloading its English base again", async () => {
	type Names = Readonly<Record<string, string>>;
	const english = vi
		.fn<() => Promise<Names>>()
		.mockResolvedValue({ Beach: "Beach", BusStop: "Bus Stop" });
	const french = vi
		.fn<() => Promise<Names>>()
		.mockRejectedValueOnce(new Error("offline"))
		.mockResolvedValue({ Beach: "Plage" });
	const names = localizedNames(
		new ResourceRequest(english),
		new ResourceRequest(french),
	);
	expect(await names.forLanguage("fr")).toEqual({
		Beach: "Beach",
		BusStop: "Bus Stop",
	});
	expect(await names.forLanguage("fr")).toEqual({
		Beach: "Plage",
		BusStop: "Bus Stop",
	});
	expect(english).toHaveBeenCalledTimes(1);
	expect(french).toHaveBeenCalledTimes(2);
});
