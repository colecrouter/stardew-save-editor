import {
	bindImmediateField,
	type DomainEditPort,
} from "../fields/field-binding.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import type { AnimalView, BuildingView } from "./building-data.ts";
import {
	adoptAnimal,
	setAnimal,
	setGreenhouseRepaired,
	upgradeBuilding,
} from "./building-operations.ts";
import {
	buildingError,
	buildingReason,
} from "./i18n/building-errors.svelte.ts";
import {
	animalLabel,
	genderLabel,
	nameUnavailable,
	repairLabel,
	residentName,
} from "./i18n/building-labels.svelte.ts";

/** Project editable animal fields from intuitive values; saved property names stay in the adapter. */
export function createAnimalDomain(
	view: ImmutableView<AnimalView>,
	model: DomainEditPort,
	buildingName: (key: string) => string,
) {
	const base = {
		available: view.supported,
		reason: buildingReason(view.reason, buildingName),
		formatError: (error: unknown) => buildingError(error, buildingName),
	};
	const numeric = (
		kind: "daysOwned" | "friendship" | "happiness" | "fullness",
		max: number,
	) =>
		bindImmediateField(
			model,
			{
				...base,
				key: `animal:${JSON.stringify([view.id, kind])}`,
				label: animalLabel(kind),
				value: view[kind],
				available: view.supported && view[kind] !== undefined,
				constraints: { min: 0, max, step: 1 },
			},
			(value: number) => setAnimal({ animalId: view.id, kind, value }),
		);
	return {
		...view,
		fields: {
			name: bindImmediateField(
				model,
				{
					...base,
					available: view.supported && view.nameEditable,
					reason:
						base.reason ?? (!view.nameEditable ? nameUnavailable() : undefined),
					key: `animal:${view.id}:name`,
					label: animalLabel("name"),
					value: residentName(view),
				},
				(value: string) =>
					setAnimal({ animalId: view.id, kind: "name", value }),
			),
			daysOwned: numeric("daysOwned", 2147483647),
			friendship: numeric("friendship", 1000),
			happiness: numeric("happiness", 255),
			fullness: numeric("fullness", 255),
			gender: bindImmediateField(
				model,
				{
					...base,
					key: `animal:${view.id}:gender`,
					label: animalLabel("gender"),
					value: view.gender,
					available: view.supported && view.gender !== undefined,
					options: ["Undefined", "Female", "Male"].map((value) => ({
						value,
						label: genderLabel(value),
					})),
				},
				(value: string) =>
					setAnimal({ animalId: view.id, kind: "gender", value }),
			),
			reproduction: bindImmediateField(
				model,
				{
					...base,
					key: `animal:${view.id}:reproduction`,
					label: animalLabel("reproduction"),
					value: view.reproduction,
					available: view.supported && view.reproduction !== undefined,
				},
				(value: boolean) =>
					setAnimal({ animalId: view.id, kind: "reproduction", value }),
			),
			cracker: bindImmediateField(
				model,
				{
					...base,
					key: `animal:${view.id}:cracker`,
					label: animalLabel("cracker"),
					value: view.cracker,
					available: view.supported && view.cracker !== undefined,
				},
				(value: boolean) =>
					setAnimal({ animalId: view.id, kind: "cracker", value }),
			),
		},
	};
}
/** Discrete actions capture the building identity; selecting another building cannot retarget queued work. */
export function createBuildingDomain(
	view: ImmutableView<BuildingView>,
	model: DomainEditPort,
	buildingName: (key: string) => string,
) {
	return {
		...view,
		animals: view.animals.map((animal) =>
			createAnimalDomain(animal, model, buildingName),
		),
		repair: bindImmediateField(
			model,
			{
				key: `building:${view.id}:repair`,
				label: repairLabel(),
				formatError: (error: unknown) => buildingError(error, buildingName),
				value: view.repaired,
				available: view.supported && view.repaired !== undefined,
			},
			(value: boolean) => setGreenhouseRepaired(view.id, value),
		),
		upgrade: (target: string) =>
			model.commands.transact(upgradeBuilding(view.id, target)),
		adopt: (type: string, name: string, farmerId: string) =>
			model.commands.transact(adoptAnimal(view.id, type, name, farmerId)),
	};
}
export type AnimalDomain = ReturnType<typeof createAnimalDomain>;
export type BuildingDomain = ReturnType<typeof createBuildingDomain>;
