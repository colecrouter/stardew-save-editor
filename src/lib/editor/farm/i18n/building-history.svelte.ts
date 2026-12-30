import { fromStore } from "svelte/store";

import { activeLanguage } from "../../../i18n/active-language.ts";
import type { Resources } from "../../resources.svelte.ts";
import type {
	EntityReviewChange,
	FieldReviewChange,
	ReviewValue,
} from "../../review/review-contract.ts";
import {
	presentReviewChange,
	type ReviewRow,
} from "../../review/review-presentation.ts";
import { locationName } from "../../storage/i18n/labels.svelte.ts";
import type { BuildingReview } from "../building-review.ts";
import {
	animalLabel,
	genderLabel,
	repairLabel,
	residentName,
} from "./building-labels.svelte.ts";

const language = fromStore(activeLanguage);

const labels = $derived({
	title: "Buildings and animals",
	building: /* @wc-context: Farm structure */ "Building",
	capacity: "Capacity",
	animal: "Farm animal",
	type: /* @wc-context: Animal species */ "Species",
	unknown: "Unknown type",
	unnamed: "Unnamed animal",
	missing: "Not found in the save",
	absent: "Not present",
	yes: "Yes",
	no: "No",
});

export function buildingTitle() {
	return labels.title;
}

// Each entry uses its original name and destination. The game identifiers
// follow the active language, while the player's chosen name stays literal.
export function buildingHistory(
	{ edit }: BuildingReview,
	{ buildingName, animalType }: Awaited<Resources["buildingLabels"]>,
) {
	switch (edit.kind) {
		case "upgrade":
			return `Change building to ${buildingName(edit.target)}`;
		case "adopt":
			return `Adopt ${edit.name} (${animalType(edit.type)})`;
		case "greenhouse":
			return edit.value ? "Repair Greenhouse" : "Undo Greenhouse repairs";
		case "animal": {
			const name = edit.name ?? labels.unnamed;
			const change = edit.change;
			switch (change.kind) {
				case "name":
					return `Rename ${name} to ${change.value}`;
				case "friendship":
					return `Set friendship with ${name} to ${change.value}`;
				case "daysOwned":
					return `Set days owned for ${name} to ${change.value.toLocaleString(language.current)}`;
				case "gender":
					return `Set gender of ${name} to ${genderLabel(change.value)}`;
				case "happiness":
					return `Set happiness of ${name} to ${change.value}`;
				case "fullness":
					return `Set fullness of ${name} to ${change.value}`;
				case "reproduction":
					return change.value
						? `Allow pregnancy for ${name}`
						: `Prevent pregnancy for ${name}`;
				case "cracker":
					return change.value
						? `Give ${name} a Golden Animal Cracker`
						: `Remove the Golden Animal Cracker effect from ${name}`;
			}
		}
	}
}

export function buildingRow(
	change: FieldReviewChange | EntityReviewChange,
	{
		buildingLabel,
		buildingName,
		animalType,
	}: Awaited<Resources["buildingLabels"]>,
	places: Awaited<Resources["locationNames"]>,
): ReviewRow {
	const row = change.building;
	if (!row) return presentReviewChange(change);
	const name = row.kind === "animal" ? residentName(row) : buildingLabel(row);
	const context =
		row.kind === "animal" && row.nameFallback === "missing"
			? labels.missing
			: locationName(row.location, places);
	// Adoption and removal each occupy one row. Include the species alongside
	// the saved name so a player can distinguish the two kinds of text.
	if (change._tag !== /* @wc-ignore */ "FieldChanged") {
		const added = change._tag === /* @wc-ignore */ "EntityAdded";
		const value =
			row.kind === "animal"
				? /* @wc-include */ `${name} (${row.typeMissing ? labels.unknown : animalType(row.type)})`
				: name;
		return {
			label: row.kind === "animal" ? labels.animal : labels.building,
			context,
			before: added ? labels.absent : value,
			after: added ? value : labels.absent,
		};
	}
	if (row.field === undefined) return presentReviewChange(change);
	const caption =
		row.kind === "animal"
			? row.field === "type"
				? labels.type
				: animalLabel(row.field)
			: row.field === "capacity"
				? labels.capacity
				: row.field === "repaired"
					? repairLabel()
					: labels.building;
	// Only game-owned strings are lookup keys. A player's animal named
	// "Coop" must remain unchanged even when the building name is localized.
	function format(value: ReviewValue) {
		if (value === null) return "—";
		if (typeof value === "boolean") return value ? labels.yes : labels.no;
		if (typeof value === "number")
			return value.toLocaleString(language.current);
		if (row?.kind === "building" && row.field === "name")
			return buildingName(value);
		if (row?.field === "gender") return genderLabel(value);
		if (row?.field === "type") return animalType(value);
		return value;
	}
	return {
		label: /* @wc-include */ `${name} · ${caption}`,
		context,
		before: format(change.before),
		after: format(change.after),
	};
}
