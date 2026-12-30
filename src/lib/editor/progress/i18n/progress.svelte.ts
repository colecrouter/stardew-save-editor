import { hasOwnKey } from "../../../shared/unknown.ts";
import { skillDefinitions } from "../../character/character-data.ts";
import { skillLabel } from "../../character/i18n/labels.svelte.ts";
import { villagerName } from "../../relationships/i18n/relationships.svelte.ts";
import type { ImmutableView } from "../../session/immutable-view.ts";
import type { AchievementEvidence } from "../achievement-diagnostics.ts";
import { collectionName } from "../collection-presentation.ts";
import type {
	ProgressAchievement,
	ProgressCategory,
	ProgressRequirement,
	ProgressSection,
} from "../progress-data.ts";
import { recipeName } from "./recipe-labels.svelte.ts";

// Domain checks describe the evidence they found. Translate it only when
// shown so switching languages never reruns the save diagnostics.
const evidence = $derived({
	poly: "Number of required crops shipped at least 15 times.",
	mono: "Highest shipment count among eligible crops.",
	books:
		"Power books read; excludes the Queen of Sauce cookbook and skill XP books.",
	island: "Ginger Island visit flag, including pending mail.",
	mines:
		"Dangerous-mine completion flag; ordinary mine depth is not equivalent.",
	summit:
		"Summit visit event; a 100% score alone does not establish that this visit happened.",
	movie: "A nonnegative last movie week records a completed movie visit.",
	babies: "Raccoon babies after the latest family's seven-day growth delay.",
	finale: "The raccoon family finale is recorded in this farmer's mail flags.",
	infinity: "An Infinity weapon is present in this farmer's inventory.",
	missingWeapon:
		"Past weapon ownership cannot be reconstructed from the current inventory.",
	festival:
		"This festival result has no independent saved score; the recorded award is its durable evidence.",
	recorded:
		"Completion is evidenced by this farmer's recorded award; the original event is not replayed.",
} satisfies Record<AchievementEvidence, string>);
export function evidenceText(key: AchievementEvidence) {
	return evidence[key];
}
const labels = $derived({
	shipping: "Produce & forage shipped",
	fishing: "Fish caught",
	friends: "Great friends",
	skills: "Farmer level",
	monsters: "Monster Slayer Hero",
	stardrops: "Found all Stardrops",
	cooking: "Cooking recipes made",
	crafting: "Crafting recipes made",
	obelisks: "Obelisks",
	clock: "Golden Clock",
	walnuts: "Golden Walnuts found",
});
const links = $derived({
	recipes: "Open recipes",
	character: "Open character",
	buildings: "Open buildings",
	relationships: "Open relationships",
} satisfies Record<ProgressSection, string>);
export function progressLink(section: ProgressSection) {
	return links[section];
}
const statusLabels = $derived({
	[/* @wc-ignore */ "Unable to determine"]: "Unable to determine",
	[/* @wc-ignore */ "Requirements satisfied"]: "Requirements satisfied",
	[/* @wc-ignore */ "In progress"]: "In progress",
} satisfies Record<ProgressAchievement["status"], string>);
export function awardStatus(status: ProgressAchievement["status"]) {
	return statusLabels[status];
}
const sources = $derived({
	CF_Fair: "Stardew Valley Fair",
	CF_Fish: "Master Angler",
	CF_Mines: "The Mines, floor 100",
	CF_Sewer: "Krobus",
	museumComplete: "Museum collection",
	CF_Spouse: "Spouse",
	CF_Statue: "Old Master Cannoli",
});
const goals = $derived({
	Slimes: "Slimes",
	Shadows: "Shadows",
	Bats: "Bats",
	Skeletons: "Skeletons",
	Insects: "Insects",
	Duggy: "Duggies",
	DustSpirits: "Dust Sprites",
	Crabs: "Rock Crabs",
	Mummies: "Mummies",
	Dinos: "Pepper Rex",
	Serpents: "Serpents",
	FlameSpirits: "Magma Sprites",
});
const buildings = $derived({
	[/* @wc-ignore */ "Earth Obelisk"]: "Earth Obelisk",
	[/* @wc-ignore */ "Water Obelisk"]: "Water Obelisk",
	[/* @wc-ignore */ "Desert Obelisk"]: "Desert Obelisk",
	[/* @wc-ignore */ "Island Obelisk"]: "Island Obelisk",
	[/* @wc-ignore */ "Gold Clock"]: "Golden Clock",
});

// Apply the spoiler policy before resolving any underlying name or note.
// Unknown categories and mod IDs retain their original diagnostic text.
export function categoryLabel(category: ImmutableView<ProgressCategory>) {
	if (category.concealed) return "Undiscovered milestone";
	return hasOwnKey(labels, category.id) ? labels[category.id] : category.label;
}
export function categoryNote(category: ImmutableView<ProgressCategory>) {
	if (category.concealed)
		return "Turn off Hide spoilers to see this milestone's requirements.";
	return category.id === "stardrops"
		? "The game's all-Stardrops completion marker is present, independently of the individual source flags."
		: category.note;
}
export function requirementLabel(
	recipes: ReadonlyMap<string, string>,
	category: string,
	row: ImmutableView<ProgressRequirement>,
	names: Readonly<Record<string, string>>,
) {
	if (row.concealed)
		return category === "stardrops"
			? "Undiscovered Stardrop source"
			: "Undiscovered requirement";
	const { name, id } = row;
	switch (category) {
		case "shipping":
		case "fishing":
			return id !== undefined ? collectionName(id, name, names) : name;
		case "cooking":
		case "crafting":
			return recipeName(recipes, category, name);
		case "skills": {
			const skill = skillDefinitions.find((def) => def.label === name);
			return skill ? skillLabel(skill.key) : name;
		}
		case "stardrops":
			return id !== undefined && hasOwnKey(sources, id) ? sources[id] : name;
		case "monsters":
			return hasOwnKey(goals, name) ? goals[name] : name;
		case "friends":
			return villagerName(name);
		case "obelisks":
		case "clock":
			return hasOwnKey(buildings, name) ? buildings[name] : name;
		case "walnuts":
			return labels.walnuts;
		default:
			return name;
	}
}
