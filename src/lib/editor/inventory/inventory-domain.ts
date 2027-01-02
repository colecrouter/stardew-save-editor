import { Effect } from "effect";

import {
	bindImmediateField,
	type ImmediateEditPort,
} from "../fields/field-binding.ts";
import type { ImmediateField } from "../fields/immediate-field.ts";
import type { EquipmentSlotView } from "./equipment.ts";
import {
	inventoryFeedback,
	inventoryFieldLabels,
	propertyCaption,
	propertyHint,
	propertyOptions,
	propertyTitle,
} from "./i18n/index.ts";
import {
	decodeInventoryItemChange,
	setInventoryItem,
	setInventoryItemProperty,
} from "./inventory-operations.ts";
import { inventoryQuantity } from "./inventory-policy.ts";
import type { InventorySlotView } from "./inventory-views.ts";
import {
	decodeItemPropertyChange,
	type ItemPropertyField,
} from "./item-properties.ts";

/** Inspectors need field editing, not document loading, history or selection ownership. */
export type InventoryEditPort = ImmediateEditPort;
/** Capture an instance handle, not its current slot; moving/choosing another item cannot retarget queued input. */
export function createInventoryQuantityFields(
	port: InventoryEditPort,
	ownerId: string,
	item: InventorySlotView | EquipmentSlotView,
	canStack: boolean,
	canQuality: boolean,
) {
	const entityId = item.entityId;
	const field = (
		property: "stack" | "quality",
		label: string,
		available: boolean,
	) =>
		bindImmediateField(
			port,
			{
				key: `inventory:${JSON.stringify([ownerId, entityId, property])}`,
				label,
				formatError: inventoryFeedback,
				value: property === "stack" ? item.quantity : item.quality,
				available,
				constraints: property === "stack" ? inventoryQuantity : undefined,
			},
			(value: number) =>
				Effect.fromResult(
					decodeInventoryItemChange({ ownerId, entityId, property, value }),
				).pipe(Effect.flatMap(setInventoryItem)),
		);
	return {
		quantity: field("stack", inventoryFieldLabels().quantity, canStack),
		quality: field("quality", inventoryFieldLabels().quality, canQuality),
	};
}
// Optional presentation members may be omitted or explicitly unavailable.
// These transient projections do not encode presence of serialized save fields.
type PropertyBase = {
	property: ItemPropertyField["property"];
	hint?: string | undefined;
	title?: string | undefined;
};
export type InventoryPropertyField = PropertyBase &
	(
		| { kind: "number"; field: ImmediateField<number>; readonly: boolean }
		| { kind: "boolean"; field: ImmediateField<boolean> }
		| { kind: "color"; field: ImmediateField<string> }
		| { kind: "select"; field: ImmediateField<string> }
	);
/** Decode at the domain command boundary; presentation never interprets property requests or saved shapes. */
export function createInventoryPropertyField(
	port: InventoryEditPort,
	ownerId: string,
	entityId: string,
	property: ItemPropertyField,
): InventoryPropertyField {
	const key = `inventory:${JSON.stringify([ownerId, entityId, property.property])}`;
	const command = (value: unknown) =>
		Effect.fromResult(
			decodeItemPropertyChange({
				ownerId,
				entityId,
				property: property.property,
				value,
			}),
		).pipe(Effect.flatMap(setInventoryItemProperty));
	const make = <T extends string | number | boolean>(
		value: T | undefined,
		available: boolean,
		encode: (value: T) => unknown = (nextValue) => nextValue,
	) =>
		bindImmediateField(
			port,
			{
				key,
				label: propertyCaption(property.property),
				formatError: inventoryFeedback,
				value,
				available,
				constraints: {
					min: property.min,
					max: property.max,
					step: property.step,
				},
			},
			(nextValue: T) => command(encode(nextValue)),
		);
	const base = {
		property: property.property,
		hint: propertyHint(property),
		title: propertyTitle(property),
	};
	switch (property.kind) {
		case "number":
			return {
				...base,
				kind: "number",
				field: make(
					typeof property.value === "number" ? property.value : undefined,
					typeof property.value === "number",
				),
				readonly: property.min !== undefined && property.min === property.max,
			};
		case "boolean":
			return {
				...base,
				kind: "boolean",
				field: make(
					typeof property.value === "boolean" ? property.value : undefined,
					typeof property.value === "boolean",
				),
			};
		case "color":
			return {
				...base,
				kind: "color",
				field: make(
					typeof property.value === "string" ? property.value : undefined,
					typeof property.value === "string",
				),
			};
		case "select": {
			// Native selects use strings; preserve the domain option's original numeric
			// or text representation when submitting it (e.g. Frog Egg color indices).
			const choices = propertyOptions(property.property);
			const options = choices.map((option) => ({
				value: String(option.value),
				label: option.label,
			}));
			const field = make(
				String(property.value),
				true,
				(value) =>
					choices.find((option) => String(option.value) === value)?.value ??
					value,
			);
			return { ...base, kind: "select", field: { ...field, options } };
		}
	}
}
