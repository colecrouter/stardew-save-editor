import { buildingLabel } from "../../farm/i18n/building-labels.svelte.ts";
import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import type { LocationInspection } from "../inspection.ts";
import {
	type LocationIssue,
	LocationMutationError,
	type LocationProblem,
} from "../problems.ts";
import {
	inspectionItemLabel,
	memberLabel,
	terrainLabel,
} from "./inspection.svelte.ts";

// Resolve even static reasons when rendered so an open preview or rejected
// edit follows the language without retrying a command.
const issues = $derived({
	buildingDefaults: "Could not load building item defaults.",
	mapRules: "Could not load farm map rules.",
	seeds: "Could not load farm seeds.",
	noFurniture: "No eligible furniture placement.",
	matureTree: "Too close to a mature wild tree",
	floorData: "This flooring has unsupported saved data.",
	floorMap: "The map blocks flooring placement.",
	farmGone: "The selected farm is no longer available.",
	noFloor: "No eligible flooring tiles.",
	invalidFloor: "The flooring preview contains an invalid tile.",
	floorChanged: "The flooring at a previewed tile has changed.",
	overlapClump: "Overlaps another large obstacle",
	unsupportedSeed: "Choose a supported seed",
	unknownSeason: "The saved season is unknown",
	cactus: "Cactus Seeds cannot be planted on this farm",
	outOfSeason: "Seed is out of season",
	alreadyTilled: "Already tilled",
	noSoil: "No tilled soil",
	customSoil: "Special or custom soil",
	watered: "Already watered",
	noCrop: "No crop",
	customCrop: "Custom crop",
	planted: "Planted soil",
	fertilized: "Fertilized soil",
	noPlanting: "The map blocks planting here",
	treeSpacing: "Too close to another tree",
	saplingSpacing: "Fruit saplings need clear surrounding ground",
	chooseClump: "Choose a large obstacle",
	clumpSpace: "The footprint needs clear ground inside the map and selection",
	choosePlanting: "Choose a planting option",
	notTillable: "Ground cannot be tilled",
	unknownFootprints: "Some saved footprints are unknown",
	occupiedGround: "Occupied ground",
	noSoilEdit: "No eligible soil edit.",
	missingClump: "Choose a large obstacle.",
	invalidClump: "Invalid obstacle footprint.",
	missingPlanting: "Choose a planting option.",
	invalidPlanting: "The planting preview contains an invalid tile.",
	invalidSoil: "The soil preview contains an invalid tile.",
	unresolvedSeed: "A seed could not be resolved.",
	noRemoval: "Nothing removable matches this selection.",
	confirmRemoval: "Confirm the consequences of removing these objects.",
	objectTransfer:
		"This object needs its current location or has unsupported saved data.",
	chestAttachment: "This chest has an attachment.",
	unknownObject: "Unknown object data.",
	customData: "Contains custom data.",
	wallets: "Contains separate-wallet items.",
	sprinklerAttachment: "Contains an unsupported sprinkler attachment.",
	linkedContents: "Contains custom or linked contents.",
	protectedType: "This object type is protected.",
	objectBounds: "The object must fit on the farm.",
	sprinklerMap: "The map blocks sprinklers on some tiles.",
	crabPot: "Crab Pots need water with water on both sides along one axis.",
	placementMap: "The map blocks placement on some tiles.",
	sharedReplacement: "Shared chests cannot be replaced with local storage.",
	occupiedTiles: "Some tiles are already occupied.",
	noObject: "No eligible object placement.",
	invalidObject: "The object preview contains an invalid tile.",
	replacementChanged: "The replacement source changed.",
	confirmReplacement: "Confirm discarding the replaced objects’ contents.",
	coopOnly: "Building moves currently support vanilla coops.",
	coopConstruction: "Finish construction or upgrading before moving this coop.",
	coopInterior: "This coop’s interior could not be verified.",
	coopLayout: "This coop has an unsupported footprint or door layout.",
	coopMods: "This coop has mod data that the move cannot verify.",
	buildingRequirements:
		"This building’s map requirements are not supported by Move.",
	buildingConstruction:
		"Finish construction or upgrading before moving this building.",
	buildingPlacement: "This building has custom placement data.",
	buildingDoors: "This building’s saved doors do not match its layout.",
	noBuilding: "No eligible building placement.",
	buildingInterior: "The building’s default interior could not be initialized.",
	terrainData: "This terrain has unsupported saved data.",
	soilData: "This soil has unsupported saved data.",
	treeData: "This tree has unsupported saved data or attachments.",
	furnitureData: "This furniture has custom saved data.",
	recordFootprints: "Some saved records have unknown footprints.",
	invalidDestination: "Choose a valid destination tile.",
	sameDestination: "Choose a different destination.",
	noRecords: "No supported farm records in the selection.",
	recordGone: "A selected record is no longer available.",
	unknownChest: "Unknown shared chest data.",
	unsupportedState: "Contains unsupported state.",
	objectFootprints: "Some saved objects have unknown footprints.",
	entranceMap: "The map blocks an entrance approach.",
	footprintMap: "The map blocks this footprint.",
} satisfies Record<LocationIssue, string>);

type Names = Readonly<Record<string, string>>;
type Subject = Extract<LocationProblem, { kind: "named" }>["subject"];

// Use saved record identities and the same catalog as the map. A custom
// name must never be translated just because it resembles a vanilla label.
function subjectLabel(
	subject: Subject,
	location: LocationInspection | undefined,
	names: Names,
	buildingName: (key: string) => string = (key) => key,
) {
	if ("member" in subject) {
		const name = location
			? memberLabel(subject.member, location, names, buildingName)
			: subject.member.name;
		return subject.door ? `${name} door approach` : name;
	}
	const item =
		subject.collection === "objects"
			? location?.objects[subject.index]
			: location?.furniture?.find((row) => row.index === subject.index);
	return item ? inspectionItemLabel(item, names) : subject.name;
}

// Exterior fixtures share a building's identity but reserve different space.
// Terrain collection indices are independent, even for overlapping records.
function blockerLabel(
	blocker: Extract<LocationProblem, { kind: "occupied" }>["blocker"],
	location: LocationInspection | undefined,
	names: Names,
	buildingName: (key: string) => string = (key) => key,
) {
	if (!location) return blocker.label;
	if (blocker.buildingIndex !== undefined) {
		const marker = location.buildings?.find(
			(row) => row.index === blocker.buildingIndex,
		);
		if (!marker) return blocker.label;
		const name = buildingLabel(marker, buildingName);
		if (blocker.exterior === "entrance") return `${name} entrance approach`;
		if (blocker.exterior === "fixture") return `${name} exterior fixture`;
		return name;
	}
	if (blocker.objectIndex !== undefined) {
		const item = location.objects[blocker.objectIndex];
		return item ? inspectionItemLabel(item, names) : blocker.label;
	}
	if (blocker.furnitureIndex !== undefined)
		return /* @wc-context: Single unnamed piece of furniture */ "Furniture";
	const id =
		blocker.terrainIndex !== undefined
			? `terrain:${blocker.terrainIndex}`
			: blocker.clumpIndex !== undefined
				? `clump:${blocker.clumpIndex}`
				: `bush:${blocker.largeTerrainIndex}`;
	const terrain = location.terrain?.find((row) => row.id === id);
	return terrain ? terrainLabel(terrain) : blocker.label;
}

// The static table is exhaustive for parameterless issues. Only the
// remaining variants need a sentence built from the original edit facts.
function isStaticProblem(
	problem: LocationProblem,
): problem is Extract<LocationProblem, { kind: LocationIssue }> {
	return Object.hasOwn(issues, problem.kind);
}

export function locationProblem(
	problem: LocationProblem,
	location: LocationInspection | undefined,
	names: Names,
	buildingName: (key: string) => string = (key) => key,
): string {
	if (isStaticProblem(problem)) return issues[problem.kind];
	// Coordinates belong to the failed attempt, even if the cursor has moved.
	switch (problem.kind) {
		case "capacity":
			return `The replacement chest holds ${problem.capacity} slots, but this chest uses ${problem.occupied}.`;
		case "occupied":
			return `Tile (${problem.x}, ${problem.y}) is occupied by ${blockerLabel(problem.blocker, location, names, buildingName)}.`;
		case "growth":
			return `Fruit tree at (${problem.x}, ${problem.y}) needs clear ground around it to grow.`;
		case "treeNeighbor":
			return `Fruit tree at (${problem.x}, ${problem.y}) is too close to another tree.`;
		case "sprinkler":
			return `Sprinklers are blocked at (${problem.x}, ${problem.y}).`;
		case "named":
			return /* @wc-include */ `${subjectLabel(problem.subject, location, names, buildingName)}: ${locationProblem(problem.reason, location, names, buildingName)}`;
		case "bed":
			return `${subjectLabel(problem.subject, location, names, buildingName)}: Beds need separate removal rules.`;
		case "linkedFurniture":
			return `${subjectLabel(problem.subject, location, names, buildingName)}: Contains custom or linked data.`;
		case "unsupportedCopy":
			return `${subjectLabel(problem.subject, location, names, buildingName)} is not supported by Copy.`;
		case "needsTree":
			return `${subjectLabel(problem.subject, location, names, buildingName)} must travel with its tree.`;
		case "needsTapper":
			return `${subjectLabel(problem.subject, location, names, buildingName)} must travel with its tapper.`;
		case "bounds":
			return `${subjectLabel(problem.subject, location, names, buildingName)} must fit on the farm.`;
		case "matureSpacing":
			return `${subjectLabel(problem.subject, location, names, buildingName)}: Too close to a mature wild tree.`;
		case "map":
			return `${subjectLabel(problem.subject, location, names, buildingName)} at (${problem.x}, ${problem.y}) is blocked by the farm map.`;
		case "overlap":
			return `${subjectLabel(problem.subject, location, names, buildingName)} overlaps the moving group at (${problem.x}, ${problem.y}).`;
	}
}

export function locationFailure(
	failure: { readonly message: string },
	location: LocationInspection | undefined,
	names: Names,
	buildingName: (key: string) => string = (key) => key,
) {
	// Only typed map rejections carry placement details. The session
	// recognizes its own rejections and preserves unrelated diagnostics.
	return failure instanceof LocationMutationError
		? locationProblem(failure.problem, location, names, buildingName)
		: sessionFeedback(failure);
}
