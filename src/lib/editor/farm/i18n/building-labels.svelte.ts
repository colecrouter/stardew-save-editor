import type { EditorLocale } from "$lib/i18n/languages.ts";

import type { UnplacedItem } from "../animal-buildings.ts";
import type { AnimalView, BuildingView } from "../building-data.ts";
import { buildingTextFor } from "./game-text.svelte.ts";

// Field keys and game gender values remain stable across language changes.
const labels = $derived({
	/* @wc-context: Farm animal name */
	name: "Name",
	daysOwned: "Days owned",
	/* @wc-context: Friendship with a farm animal */
	friendship: "Friendship",
	happiness: "Happiness",
	fullness: "Fullness",
	/* @wc-context: Farm animal gender */
	gender: "Gender",
	reproduction: "Allow pregnancy",
	cracker: "Golden Animal Cracker",
});
const repair = $derived("Greenhouse repaired");
const unsupportedName = $derived("The saved name is unsupported.");

export function animalLabel(kind: keyof typeof labels) {
	return labels[kind];
}

export function repairLabel() {
	return repair;
}

export function nameUnavailable() {
	return unsupportedName;
}

export function genderLabel(value: string) {
	switch (value) {
		case /* @wc-ignore */ "Undefined":
			return /* @wc-context: Farm animal gender */ "Unspecified";
		case /* @wc-ignore */ "Female":
			return /* @wc-context: Farm animal gender */ "Female";
		case /* @wc-ignore */ "Male":
			return /* @wc-context: Farm animal gender */ "Male";
		default:
			return value;
	}
}

// Only generated placeholders can change. Even a player name that matches
// the English placeholder must survive a language change verbatim.
export function residentName(
	animal: Pick<AnimalView, "name" | "nameFallback">,
) {
	switch (animal.nameFallback) {
		case "missing":
			return "Missing animal";
		case "unnamed":
			return "Unnamed animal";
		case undefined:
			return animal.name;
	}
}

export const buildingLabels = {
	async forLanguage(language: EditorLocale) {
		const text = await buildingTextFor(language);
		return {
			...text,
			buildingLabel: (row: Pick<BuildingView, "name" | "nameMissing">) =>
				buildingLabel(row, text.buildingName),
		};
	},
};
export function buildingLabel(
	row: Pick<BuildingView, "name" | "nameMissing">,
	name: (key: string) => string,
) {
	return row.nameMissing ? "Unknown building" : name(row.name);
}

// Placement reports outlive the transaction. Format each complete sentence
// from its original coordinates and cause whenever the language changes.
export function describeUnplaced(
	{ itemId, name, tile, reason }: UnplacedItem,
	names: Readonly<Record<string, string>>,
) {
	// Include the item type and original name so a modded name or an
	// overlapping object and machine ID cannot pick up the wrong label.
	const match = /^\((BC|O|F)\)(.+)$/.exec(itemId);
	const kind =
		match?.[1] === "BC"
			? /* @wc-ignore */ "BigCraftable"
			: match?.[1] === "F"
				? /* @wc-ignore */ "Furniture"
				: /* @wc-ignore */ "Object";
	const item = (match && names[`${kind}\t${match[2]}\t${name}`]) ?? name;
	switch (reason) {
		case "occupied":
			return `${item} at ${tile.X}, ${tile.Y}: its old spot is taken`;
		case "unavailable":
			return `${item} at ${tile.X}, ${tile.Y}: the editor can't create it`;
		case "blocked":
			return `${item} at ${tile.X}, ${tile.Y}: something else is in the way`;
		case "inUse":
			return `${item} at ${tile.X}, ${tile.Y}: it has something in it`;
	}
}
