import { createHash } from "node:crypto";

import { expect, it } from "vitest";

import {
	eventLocation,
	frenchEventVenues,
} from "../../src/lib/editor/events/event-locations.ts";
import {
	eventCharacter,
	eventSearchTerms,
	eventText,
	resolveEventText,
	searchText,
} from "../../src/lib/editor/events/event-text.ts";
import { VanillaEvents } from "../../src/lib/editor/events/Events.ts";
import french from "../../src/lib/editor/events/translations/fr.json";
import { requireDefined } from "../helpers/assertions.ts";

it("keeps one up-to-date French text per vanilla event ID", () => {
	// Comparing the full lists catches missing and orphaned translations as
	// well as duplicate source IDs that would otherwise collapse in a map.
	const translations = new Map(Object.entries(french));
	expect([...translations.keys()].sort()).toEqual(
		VanillaEvents.map((event) => event.id).sort(),
	);
	for (const event of VanillaEvents) {
		const entry = requireDefined(translations.get(event.id));
		expect(entry.name.trim(), event.id).not.toBe("");
		// Some wiki titles already tell the entire story. Do not require
		// invented summaries for them or silently omit genuine descriptions.
		expect(entry.description.trim() !== "", event.id).toBe(
			event.description.trim() !== "",
		);

		// The exact pair of source strings identifies the prose reviewed by
		// the translator. Moving a row or changing a venue does not change it.
		const sourceHash = createHash("sha256")
			.update(JSON.stringify([event.name, event.description]))
			.digest("hex");
		expect(entry.sourceHash, `Review French text for event #${event.id}`).toBe(
			sourceHash,
		);
	}
});

it("falls back independently for an untranslated title or description", () => {
	const source = { name: "Title", description: "Summary" };
	expect(resolveEventText(source, { name: "Titre" })).toEqual({
		name: "Titre",
		description: "Summary",
	});
	expect(
		resolveEventText(source, { name: " ", description: "Résumé" }),
	).toEqual({
		name: "Title",
		description: "Résumé",
	});
	const original = requireDefined(VanillaEvents[0]);
	expect(eventText({ ...original, ...source, id: "Missing" }, "fr")).toEqual(
		source,
	);
});

it("indexes character aliases while keeping the vanilla identity for English", () => {
	const event = requireDefined(
		VanillaEvents.find((row) => row.npcs.includes("Wizard")),
	);
	expect(eventCharacter("Wizard", "en")).toBe("Wizard");
	expect(eventCharacter("Wizard", "fr")).toBe("Sorcier");
	expect(eventCharacter("Mod.Wizard", "fr")).toBe("Mod.Wizard");
	expect(eventSearchTerms(event)).toEqual(
		expect.arrayContaining(["wizard", "sorcier"]),
	);
	expect(searchText("Événement à 2 cœurs d’Abigail")).toBe(
		"evenement a 2 coeurs d'abigail",
	);
});

it("covers each distinct wiki venue without collapsing different scenes on the same map", () => {
	const venues = new Set(VanillaEvents.map((event) => event.location));
	expect(new Set(frenchEventVenues.keys())).toEqual(venues);
	// The game's map label for both homes is identical, but these events
	// take place on opposite sides of the community upgrade.
	expect(eventLocation("Pam & Penny's Trailer", "fr")).toBe(
		"Caravane de Pam et Penny",
	);
	expect(eventLocation("Pam & Penny's House", "fr")).toBe(
		"Maison de Pam et Penny",
	);
	expect(eventLocation("Town", "en")).toBe("Town");
	expect(eventLocation("Town", "fr")).toBe("Pélican Ville");
	expect(eventLocation("Mod.Town", "fr")).toBe("Mod.Town");
});

it("distinguishes Penny’s cooking scene from Pam’s special order in both languages", () => {
	// Stardew 1.6.15's Trailer events use separate flags for Penny's six
	// hearts and pamPotatoJuice. The original wiki row combined the two.
	const penny = requireDefined(
		VanillaEvents.find((event) => event.id === "36"),
	);
	const pam = requireDefined(
		VanillaEvents.find((event) => event.id === "963313"),
	);
	expect(penny.npcs).toEqual(["Penny"]);
	expect(pam.npcs).toEqual(["Pam"]);
	for (const language of ["en", "fr"] as const) {
		expect(eventText(penny, language).name).toContain("Penny");
		expect(eventText(penny, language).name).not.toContain("Pam");
		expect(eventText(pam, language).name).toContain("Pam");
	}
});
