import { waitFor } from "@testing-library/svelte";
import { Result } from "effect";
import { expect, it } from "vitest";

import { discardWarning } from "../../src/lib/editor/locations/i18n/discard.svelte.ts";
import {
	locationFailure,
	locationProblem,
} from "../../src/lib/editor/locations/i18n/problems.svelte.ts";
import { growthProblem } from "../../src/lib/editor/locations/problems.ts";
import { MutationError } from "../../src/lib/editor/session/mutation-error.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { openTestEditor } from "../helpers/open-editor.ts";

it("keeps map rejections translatable through the command boundary", async () => {
	const opened = await openTestEditor(editorFixture());
	try {
		// An empty group is rejected before inspecting any records. Hold the
		// returned failure across the switch, exactly like the retry picker.
		const result = await opened.model.commands.execute([
			{
				type: "farm-group-move",
				locationIndex: 0,
				sources: [],
				anchor: { x: 1, y: 1 },
				destination: { x: 3, y: 2 },
			},
		]);
		if (!result || !Result.isFailure(result))
			throw new Error("Expected a rejected transfer");
		const rejection = result.failure;
		const original = "No supported farm records in the selection.";
		expect(locationFailure(rejection, undefined, {})).toBe(original);
		const preview = growthProblem(3, 2);
		expect(locationProblem(preview, undefined, {})).toBe(preview.message);
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(locationFailure(rejection, undefined, {})).toBe(
				"La sélection ne contient aucun élément de ferme pris en charge.",
			),
		);
		expect(locationProblem(preview, undefined, {})).toBe(
			"Le sol autour de l’arbre fruitier en (3, 2) doit rester dégagé pour qu’il pousse.",
		);
		// Equal wording alone must not opt unrelated errors into map feedback.
		expect(locationFailure(new MutationError(original), undefined, {})).toBe(
			original,
		);
		expect((await opened.model.snapshot()).entries).toHaveLength(0);
	} finally {
		await activeLanguage.activate("en");
		await opened.close();
	}
});

it("distinguishes lost contents from lost access to shared storage in French", async () => {
	// Both endpoints must be in the selection before the access warning applies.
	const targets = [
		{
			sharedKey: "shared",
			discard: { "chest slots": 2, "machine batches": 1 },
		},
		{ sharedKey: "shared" },
	];
	const endpoints = { shared: 2 };
	try {
		await activeLanguage.activate("fr");
		const loss =
			"Vous perdrez 2 emplacements de coffre, 1 lot en cours de production.";
		await waitFor(() =>
			expect(discardWarning(targets.slice(0, 1), endpoints)).toBe(loss),
		);
		expect(discardWarning(targets, endpoints)).toBe(
			`${loss} Cette action retire le dernier point d’accès au stockage partagé. Son contenu reste dans la sauvegarde.`,
		);
	} finally {
		await activeLanguage.activate("en");
	}
});
