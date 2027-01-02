import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import { BuildingInvalid } from "../building-operations.ts";
import type { BuildingReason } from "../building-reasons.ts";

const labels = $derived({
	field: "Choose a valid animal field value.",
	identity: "This animal no longer has an unambiguous saved record.",
	unsupported: "This saved field is unsupported.",
	pregnancy: "This animal cannot reproduce.",
	cracker: "This animal cannot eat Golden Animal Crackers.",
	savedName: "This saved name is unsupported.",
	empty: "The animal needs a name.",
	progression: "A progression mail/building list is unsupported.",
	tier: "Choose a supported building tier.",
	interior: "This interior has unsupported object or furniture data.",
	unavailable: "This building tier is no longer available.",
	adoption: "Choose a building, animal, name and owner.",
	housing: "This animal cannot be adopted here.",
	duplicate: "Another animal already has this name.",
	owner: "Choose an owner with a unique saved player ID.",
	sequence: "The saved animal ID sequence is unsupported.",
	greenhouse: "The saved Greenhouse flag is unsupported.",
	animals: "Could not load farm animal data.",
	items: "Could not load building item defaults.",
	records: "This animal is missing or has ambiguous saved records.",
	class: "This building uses an unsupported saved class.",
	assignment: "Animals cannot be assigned to an unsupported building.",
	lists: "The saved animal or resident lists are unsupported.",
	inhabitable: "Animals cannot live in this building.",
	capacity: "The saved capacity is unsupported.",
	construction: "This building is still under construction.",
	full: "This building is full, including residents outside.",
	building: "This building has missing/ambiguous IDs or unsupported residents.",
	savedBuilding: "This saved building is unsupported.",
	inventory: "Inventory changed outside a supported operation.",
	shared: "Shared storage references cannot be moved by a building upgrade.",
	storage: "This upgrade cannot preserve the placed storage handles.",
	players: "A saved player name is unsupported for all-player progression.",
} satisfies Record<Extract<BuildingReason, string>, string>);

// Keep tier identifiers separate until display so open choices and
// rejections follow language changes without changing their targets.
export function buildingReason(
	reason: BuildingReason | undefined,
	buildingName: (key: string) => string,
) {
	if (reason === undefined) return undefined;
	if (typeof reason === "string") return labels[reason];
	switch (reason.kind) {
		case "requires":
			return `Requires ${buildingName(reason.target)}`;
		case "transition":
			return `Cannot change ${buildingName(reason.source)} to ${buildingName(reason.target)}.`;
		case "building":
			return `${buildingName(reason.source)} is still under construction.`;
		case "upgrading":
			return `Robin is already upgrading ${buildingName(reason.source)}.`;
		case "limit":
			return `Residents: ${reason.residents}. Capacity of ${buildingName(reason.target)}: ${reason.limit}.`;
	}
}

function hasMessage(value: unknown): value is { readonly message: string } {
	return (
		typeof value === "object" &&
		value !== null &&
		"message" in value &&
		typeof value.message === "string"
	);
}

// Only translate a known rejection. Matching diagnostic text on a different
// failure does not imply it came from a building command.
export function buildingError(
	error: unknown,
	buildingName: (key: string) => string,
): string {
	if (error instanceof BuildingInvalid)
		return buildingReason(error.problem, buildingName) ?? error.message;
	if (hasMessage(error)) return sessionFeedback(error);
	return typeof error === "object" && error !== null && "message" in error
		? String(error.message)
		: String(error);
}
