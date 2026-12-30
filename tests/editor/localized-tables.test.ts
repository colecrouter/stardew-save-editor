import { expect, it, vi } from "vitest";

import { activeLanguage } from "$lib/i18n/active-language.ts";
import { frenchTable, localizedNames } from "$lib/i18n/resources.svelte.ts";
import { ResourceRequest } from "$lib/shared/resource-request.ts";

it("shares pending translations and ignores late formatter results after a switch", async () => {
	const pending = Promise.withResolvers<string>();
	const load = vi.fn<() => Promise<string>>(() => pending.promise);
	const table = frenchTable(load, "source");
	const values: string[] = [];
	const unsubscribe = table.app.subscribe((value) => values.push(value));
	try {
		expect(load).not.toHaveBeenCalled();
		activeLanguage.set("fr");
		const request = table.forLanguage("fr");
		expect(load).toHaveBeenCalledTimes(1);
		activeLanguage.set("en");
		pending.resolve("traduit");
		await request;
		expect(values).toEqual(["source"]);
		// Revisiting French can publish the cached translation synchronously.
		activeLanguage.set("fr");
		expect(values).toEqual(["source", "traduit"]);
		expect(load).toHaveBeenCalledTimes(1);
	} finally {
		unsubscribe();
		activeLanguage.set("en");
	}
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
