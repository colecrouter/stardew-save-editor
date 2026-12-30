// Domain diagnostics stay readable without loading a language catalog. The
// same discriminants identify disabled choices and rejected commands.
const diagnostics = {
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
};
export type BuildingReason =
	| keyof typeof diagnostics
	| { kind: "requires"; target: string }
	| { kind: "transition"; source: string; target: string }
	| { kind: "building" | "upgrading"; source: string }
	| { kind: "limit"; residents: number; target: string; limit: number };

export function buildingDiagnostic(reason: BuildingReason) {
	if (typeof reason === "string") return diagnostics[reason];
	switch (reason.kind) {
		case "requires":
			return `needs a ${reason.target}`;
		case "transition":
			return `A ${reason.source} can't become a ${reason.target}`;
		case "building":
			return `The ${reason.source} is still being built`;
		case "upgrading":
			return `Robin is already upgrading the ${reason.source}`;
		case "limit":
			return `${reason.residents} animals live here; a ${reason.target} holds ${reason.limit}`;
	}
}
