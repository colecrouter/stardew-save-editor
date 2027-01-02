import { Data, Effect, Result, Schema } from "effect";

import { colorHex, itemColorPatch } from "../../shared/color.ts";
import {
	type Farmer,
	farmers,
	type KnownFields,
	type SaveDocument,
} from "../session/domain.ts";
import { samePlainData } from "../session/plain-data.ts";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../session/transaction-annotations.ts";
import { TransactionDraft } from "../session/transaction-draft.ts";
import {
	type PreviewFarmer,
	readPortraitFarmer,
} from "./appearance-preview.ts";
import {
	type FarmerAppearance,
	farmerAppearanceResource,
} from "./farmer-appearance.ts";

// The codec decodes Int64 IDs as bigint. Missing IDs cannot identify an owner;
// present IDs become strings only for the editor's selection keys.
const idOf = (owner: Farmer) => owner.UniqueMultiplayerID?.toString();
const appearanceNumbers = [
	{ key: "skin", label: "Skin", min: 0 },
	{ key: "hair", label: "Hairstyle", min: 0 },
	{ key: "accessory", label: "Accessory", min: -1 },
] as const;

function styleMaximum(
	key: (typeof appearanceNumbers)[number]["key"],
	catalog: FarmerAppearance,
) {
	switch (key) {
		case "skin":
			return catalog.skinColors.length - 1;
		case "hair":
			return catalog.hairIds.length - 1;
		case "accessory":
			return catalog.maxAccessory;
	}
}

export class AppearanceInvalid extends Data.TaggedError("AppearanceInvalid")<{
	// Retain a stable cause for live field feedback alongside diagnostics.
	readonly issue:
		| "invalid"
		| "missing"
		| "text"
		| "gender"
		| "color"
		| "index"
		| "catalog"
		| "hair";
	readonly message: string;
	readonly cause?: unknown;
}> {}
const changeSchema = Schema.Union([
	Schema.Struct({
		farmerId: Schema.String,
		kind: Schema.Literals(["name", "favorite"]),
		value: Schema.String,
	}),
	Schema.Struct({
		farmerId: Schema.String,
		kind: Schema.Literal("gender"),
		value: Schema.Literals(["Male", "Female"]),
	}),
	// Shape checks run without assets. Only this branch needs catalog bounds.
	Schema.Struct({
		farmerId: Schema.String,
		kind: Schema.Literals(["skin", "hair", "accessory"]),
		value: Schema.Int,
	}),
	Schema.Struct({
		farmerId: Schema.String,
		kind: Schema.Literals(["hair-color", "eye-color"]),
		value: Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i)),
	}),
]);
// UI snapshots can contain custom strings; runtime decoding below is the
// authority that turns this permissive editor request into a checked command.
export interface AppearanceChange {
	farmerId: string;
	kind: (typeof changeSchema.Type)["kind"];
	value: string | number;
}
const decode = Schema.decodeUnknownResult(changeSchema, {
	onExcessProperty: "error",
});
export interface AppearanceValue<T> {
	value?: T | undefined;
	available: boolean;
	reason?: string | undefined;
}
/** Read model exposes editor names and checked values, never raw field conventions. */
export interface AppearanceView {
	farmerId: string;
	name: string;
	supported: boolean;
	reason?: string | undefined;
	texts: { name: AppearanceValue<string>; favorite: AppearanceValue<string> };
	gender: AppearanceValue<string>;
	numbers: {
		key: "skin" | "hair" | "accessory";
		label: string;
		min: number;
		value?: number | undefined;
		available: boolean;
		reason?: string | undefined;
	}[];
	colors: {
		key: "hair-color" | "eye-color";
		label: string;
		value?: string | undefined;
		available: boolean;
		reason?: string | undefined;
	}[];
	/** Detached input for the portrait, which is composed when its resources resolve. */
	portrait: PreviewFarmer;
}
function checked<T>(
	value: T | undefined,
	available: boolean,
): AppearanceValue<T> {
	return {
		value,
		available,
		reason: available
			? undefined
			: "This saved appearance value is unsupported.",
	};
}
// Project the editable fields from one farmer so commands can validate the
// captured owner without preparing portraits for the rest of the save.
function appearanceFields(
	owner: Farmer,
	supported: boolean,
): Omit<AppearanceView, "portrait"> {
	const gender = owner.gender;
	return {
		farmerId: idOf(owner) ?? "",
		name: owner.name ?? "Unnamed farmer",
		supported,
		reason: supported
			? undefined
			: "Choose a farmer with an unambiguous saved identifier.",
		texts: {
			name: checked(owner.name, supported && owner.name !== undefined),
			favorite: checked(
				owner.favoriteThing,
				supported && owner.favoriteThing !== undefined,
			),
		},
		gender: checked(
			gender,
			supported &&
				(gender === "Male" || gender === "Female") &&
				(!Object.hasOwn(owner, "Gender") ||
					typeof owner["Gender"] === "string"),
		),
		numbers: appearanceNumbers.map(({ key, label, min }) => {
			const value = owner[key];
			return {
				key,
				label,
				min,
				value,
				available: supported && value !== undefined,
				reason:
					supported && value !== undefined
						? undefined
						: "This saved appearance index is unsupported.",
			};
		}),
		colors: (
			[
				["hair-color", "Hair color", "hairstyleColor"],
				["eye-color", "Eye color", "newEyeColor"],
			] as const
		).map(([key, label, raw]) => {
			const value = colorHex(owner[raw]);
			return {
				key,
				label,
				...checked(value, supported && value !== undefined),
			};
		}),
	};
}

/** Project the saved fields independently of any catalog. Review can show the
 * original IDs, and identity and color controls can bind immediately. */
export function readAppearances(document: SaveDocument): AppearanceView[] {
	const all = farmers(document);
	return all.map((owner) => {
		const id = idOf(owner);
		const supported =
			id !== undefined &&
			all.filter((candidate) => idOf(candidate) === id).length === 1;
		return {
			...appearanceFields(owner, supported),
			portrait: readPortraitFarmer(owner),
		};
	});
}
/** Dress the saved numeric fields with the loaded picker positions and bounds. */
export function appearanceStyle(
	view: {
		readonly numbers: readonly Readonly<AppearanceView["numbers"][number]>[];
	},
	catalog: FarmerAppearance,
) {
	return view.numbers.map((field) => ({
		...field,
		max: styleMaximum(field.key, catalog),
		// Preserve an imported custom ID when it has no picker position.
		value:
			field.key === "hair" && field.value !== undefined
				? catalog.hairPickerPosition(field.value)
				: field.value,
	}));
}

/** Apply one captured farmer edit with expected validation failures in Effect. */
export const setAppearance = Effect.fn("Appearance.set")(function* (
	input: AppearanceChange,
) {
	// Decode only the request's own fields; the schema rejects unsupported
	// shapes and values without a separate object-shape predicate.
	const result = decode({ ...input });
	if (Result.isFailure(result))
		return yield* new AppearanceInvalid({
			issue: "invalid",
			message: "Choose a valid appearance value.",
		});
	const request = result.success;
	const draft = yield* TransactionDraft;
	const snapshot = yield* draft.read;
	const all = farmers(snapshot.state.document),
		matching = all.filter((owner) => idOf(owner) === request.farmerId);
	const owner = matching[0];
	if (matching.length !== 1 || !owner)
		return yield* new AppearanceInvalid({
			issue: "missing",
			message: "This farmer is no longer available.",
		});
	const view = appearanceFields(owner, true);
	// Keep each generated field paired with its own value type. Comparing before
	// assignment avoids publishing history when an explicit edit changes nothing.
	const setField = <K extends keyof KnownFields<Farmer>>(
		key: K,
		value: Farmer[K],
	) => {
		if (samePlainData(owner[key], value)) return false;
		owner[key] = value;
		return true;
	};
	// Keep the decoded request except when the picker resolves a saved ID.
	let committed: string | number = request.value;
	let changed = false;
	if (request.kind === "name" || request.kind === "favorite") {
		if (
			!view.texts[request.kind].available ||
			(request.kind === "name" && request.value.length === 0)
		)
			return yield* new AppearanceInvalid({
				issue: "text",
				message: "Enter a supported character name or favorite thing.",
			});
		changed = setField(
			request.kind === "name" ? "name" : "favoriteThing",
			request.value,
		);
	} else if (request.kind === "gender") {
		if (!view.gender.available)
			return yield* new AppearanceInvalid({
				issue: "gender",
				message: "This saved gender cannot be edited safely.",
			});
		// The game serializes both mirrors; the explicit gender action updates both.
		const genderChanged = setField("gender", request.value);
		// Uppercase Gender is retained extension data rather than a generated farmer
		// field. Its supported string mirror was checked by appearanceFields above.
		const mirrorChanged = owner["Gender"] !== request.value;
		owner["Gender"] = request.value;
		changed = genderChanged || mirrorChanged;
	} else if (request.kind === "hair-color" || request.kind === "eye-color") {
		const raw =
			request.kind === "hair-color" ? "hairstyleColor" : "newEyeColor";
		const replacement = itemColorPatch(owner[raw], request.value);
		if (!replacement)
			return yield* new AppearanceInvalid({
				issue: "color",
				message: "This saved color cannot be edited safely.",
			});
		changed = setField(raw, replacement);
	} else if (
		request.kind === "skin" ||
		request.kind === "hair" ||
		request.kind === "accessory"
	) {
		const field = view.numbers.find(
			(candidate) => candidate.key === request.kind,
		);
		if (field?.available !== true)
			return yield* new AppearanceInvalid({
				issue: "index",
				message: "This saved appearance index cannot be edited safely.",
			});
		// Bounds depend on the exported catalog. Wait only for this kind of
		// edit, and reject before assigning a field if the catalog failed.
		const catalog = yield* farmerAppearanceResource.load.pipe(
			Effect.mapError(
				(cause) =>
					new AppearanceInvalid({
						issue: "catalog",
						message: "Farmer appearance data could not be loaded.",
						cause,
					}),
			),
		);
		if (
			request.value < field.min ||
			request.value > styleMaximum(request.kind, catalog)
		)
			return yield* new AppearanceInvalid({
				issue: "invalid",
				message: "Choose a valid appearance value.",
			});
		// Re-encode only this explicit change; imported custom IDs survive inspection.
		const value =
			request.kind === "hair" ? catalog.hairIds[request.value] : request.value;
		if (value === undefined)
			return yield* new AppearanceInvalid({
				issue: "hair",
				message: "This hairstyle is unavailable.",
			});
		committed = value;
		changed = setField(request.kind, value);
	}
	if (!changed) return;
	yield* recordAnnotatedOperation(draft.replace(snapshot)).pipe(
		withReviewMetadata({
			description: {
				kind: "appearance-edit",
				name: view.texts.name.value ?? null,
				field: request.kind,
				value: committed,
			},
			label: `Update ${request.kind === "favorite" ? "favorite thing" : request.kind}`,
			emphasis: "standalone",
			tags: ["appearance", `farmer:${request.farmerId}`],
		}),
	);
});
