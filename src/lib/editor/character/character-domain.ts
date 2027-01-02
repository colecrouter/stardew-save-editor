import {
	bindImmediateField,
	type ImmediateEditPort,
} from "../fields/field-binding.ts";
import type { ImmediateField } from "../fields/immediate-field.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import { characterLimits, professionDefinitions } from "./character-data.ts";
import {
	type CharacterChange,
	type CharacterView,
	setCharacter,
} from "./character-operations.ts";
import {
	characterFeedback,
	reason as issueLabel,
} from "./i18n/errors.svelte.ts";
import {
	fieldLabel,
	professionLabel,
	professionSummary,
	skillLabel,
} from "./i18n/labels.svelte.ts";

type ProfessionField = Omit<
	(typeof professionDefinitions)[number],
	"description"
> & { description: string } & {
	field: ImmediateField<boolean>;
};
/** Character-facing values with captured editor operations, never XML array/stat details. */
export interface CharacterDomain extends Omit<
	ImmutableView<CharacterView>,
	"skills"
> {
	skills: (CharacterView["skills"][number] & {
		fields: { xp: ImmediateField<number>; level: ImmediateField<number> };
		professionBranches: {
			primary: ProfessionField;
			secondary: ProfessionField[];
		}[];
	})[];
	fields: {
		masteryXp: ImmediateField<number>;
	};
}

/** Capture stable farmer identity once; a later selection never retargets queued field work. */
export function createCharacterDomain(
	view: ImmutableView<CharacterView>,
	model: ImmediateEditPort,
): CharacterDomain {
	function field<T extends string | number | boolean>(
		property: string,
		label: string,
		value: T | undefined,
		available: boolean,
		change: (value: T) => CharacterChange,
		constraints?: ImmediateField<T>["constraints"],
		reason?: string,
	): ImmediateField<T> {
		const key = `character:${JSON.stringify([view.farmerId, property])}`;
		return bindImmediateField(
			model,
			{
				key: key,
				formatError: characterFeedback,
				label,
				value,
				available,
				constraints,
				reason,
			},
			(nextValue: T) => setCharacter(change(nextValue)),
		);
	}
	// Profession branches are resolved once in the domain view. The screen renders
	// these relationships without knowing numeric IDs, prerequisites or list shape.
	const professions = professionDefinitions.map((profession) => ({
		...profession,
		description: professionSummary(profession.name),
		field: field(
			`profession:${profession.id}`,
			professionLabel(profession.id),
			view.professions.values.includes(profession.id),
			view.professions.supported &&
				(profession.parent === undefined ||
					view.professions.values.includes(profession.parent) ||
					view.professions.values.includes(profession.id)),
			(enabled) => ({
				farmerId: view.farmerId,
				kind: "profession",
				profession: profession.id,
				enabled,
			}),
			undefined,
			issueLabel(view.professions.supported ? undefined : "professions"),
		),
	}));
	const masteryXp = field(
		"mastery:xp",
		fieldLabel("mastery-xp"),
		view.mastery.xp,
		view.mastery.supported,
		(value) => ({ farmerId: view.farmerId, kind: "mastery-xp", value }),
		{ min: view.mastery.minXp, ...characterLimits.masteryXp },
		issueLabel(view.mastery.supported ? undefined : "mastery"),
	);
	return {
		...view,
		reason: issueLabel(view.supported ? undefined : "farmer"),
		professions: {
			...view.professions,
			reason: issueLabel(
				view.professions.supported ? undefined : "professions",
			),
		},
		mastery: {
			...view.mastery,
			reason: issueLabel(view.mastery.supported ? undefined : "mastery"),
		},
		skills: view.skills.map((skill) => ({
			...skill,
			label: skillLabel(skill.key),
			reason: issueLabel(skill.supported ? undefined : "skill"),
			professionBranches: professions
				.filter(
					(profession) =>
						profession.skill === skill.key && profession.parent === undefined,
				)
				.map((primary) => ({
					primary,
					secondary: professions.filter(
						(profession) => profession.parent === primary.id,
					),
				})),
			fields: {
				xp: field(
					`skill:${skill.key}:xp`,
					fieldLabel(`xp:${skill.key}`),
					skill.xp,
					skill.supported,
					(value) => ({
						farmerId: view.farmerId,
						kind: "skill-xp",
						skill: skill.key,
						value,
					}),
					characterLimits.skillXp,
					issueLabel(skill.supported ? undefined : "skill"),
				),
				level: field(
					`skill:${skill.key}:level`,
					fieldLabel(`level:${skill.key}`),
					skill.level,
					skill.supported,
					(value) => ({
						farmerId: view.farmerId,
						kind: "skill-level",
						skill: skill.key,
						value,
					}),
					characterLimits.skillLevel,
					issueLabel(skill.supported ? undefined : "skill"),
				),
			},
		})),
		fields: { masteryXp },
	};
}
