import { MutationError } from "../session/mutation-error.ts";
import type { FarmMoveMember } from "./group-move.ts";
import type { FarmOccupancy } from "./placement.ts";

// Keep the original English diagnostics for command consumers. Previews and
// rejections carry the same typed facts until the inspector chooses a language.
const diagnostics = {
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
};
export type LocationIssue = keyof typeof diagnostics;
export function issue(kind: LocationIssue) {
	return { kind, message: diagnostics[kind] };
}

type Blocker = FarmOccupancy["blocked"][number];
type Subject =
	| { member: FarmMoveMember; door: boolean }
	| { collection: "objects" | "furniture"; index: number; name: string };
type Point = { x: number; y: number };
export type LocationProblem = { readonly message: string } & (
	| { kind: LocationIssue }
	| { kind: "capacity"; capacity: number; occupied: number }
	| ({ kind: "occupied"; blocker: Blocker } & Point)
	| ({ kind: "growth" | "treeNeighbor" | "sprinkler" } & Point)
	| { kind: "named"; subject: Subject; reason: LocationProblem }
	| { kind: "bed" | "linkedFurniture"; subject: Subject }
	| {
			kind:
				| "unsupportedCopy"
				| "needsTree"
				| "needsTapper"
				| "bounds"
				| "matureSpacing";
			subject: Subject;
	  }
	| ({ kind: "map" | "overlap"; subject: Subject } & Point)
);

// Use the source record only for its label and identity. No mutable save
// records are attached to an error or exposed to presentation code.
export function memberSubject(member: FarmMoveMember, door = false) {
	return { member, door };
}
export function namedProblem(
	subject: Subject,
	reason: LocationProblem,
): LocationProblem {
	const name = "member" in subject ? subject.member.name : subject.name;
	const label =
		"member" in subject && subject.door ? `${name} door approach` : name;
	return {
		kind: "named",
		subject,
		reason,
		message: `${label}: ${reason.message}`,
	};
}
export function growthProblem(x: number, y: number): LocationProblem {
	return {
		kind: "growth",
		x,
		y,
		message: `Fruit tree at (${x}, ${y}) needs clear ground around it to grow.`,
	};
}

// A preview can hit the same obstacle on many tiles. Compare typed facts,
// ignoring source indices for repeated records with the same visible name.
function problemKey(reason: LocationProblem): string {
	const parts: (string | number | boolean)[] = [reason.kind];
	if ("x" in reason) parts.push(reason.x, reason.y);
	if ("subject" in reason) {
		const subject = reason.subject;
		if ("member" in subject)
			parts.push(subject.member.kind, subject.member.name, subject.door);
		else parts.push(subject.collection, subject.name);
	}
	if (reason.kind === "capacity") parts.push(reason.capacity, reason.occupied);
	if (reason.kind === "named") parts.push(problemKey(reason.reason));
	return parts.length === 1 ? reason.kind : JSON.stringify(parts);
}

// Preserve first-seen order and object identity for Map and Set consumers.
export function problemIndex() {
	const entries = new Map<string, LocationProblem>();
	return (reason: LocationProblem) => {
		const key = problemKey(reason);
		const previous = entries.get(key);
		if (previous) return previous;
		entries.set(key, reason);
		return reason;
	};
}

export class LocationMutationError extends MutationError {
	constructor(
		readonly problem: LocationProblem,
		cause?: unknown,
	) {
		super(problem.message, cause);
	}
}
export function locationError(problem: LocationProblem, cause?: unknown) {
	return new LocationMutationError(problem, cause);
}
