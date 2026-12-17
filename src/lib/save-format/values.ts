import { Effect, Schema, SchemaParser } from "effect";

import {
	accepted,
	attach,
	type Codec,
	type Frame,
	instanceAttribute,
	invalid,
	noAttributes,
	rejectContent,
	whitespace,
	without,
	xsi,
} from "./events.ts";
import { type ScalarType, scalarTypes } from "./scalars.ts";

export { record, xsi } from "./events.ts";
export type { Codec } from "./events.ts";

export function text<A>(codec: Schema.Codec<A, string>): Codec<A> {
	// Each text codec owns one lexical conversion pair, reused by all its frames.
	// The reader already reports SchemaIssue.Issue, so use the public parser API
	// directly instead of wrapping each failure as SchemaError and unwrapping it.
	const decodeText = SchemaParser.decodeUnknownEffect(codec);
	const encodeText = Schema.encodeSync(codec);
	return Object.assign(
		attach(
			Schema.toType(codec),
			(header) =>
				Effect.gen(function* () {
					yield* noAttributes(header);
					let nestedText = "";
					return {
						text: (value) =>
							Effect.sync(() => {
								nestedText += value;
							}),
						child: rejectContent,
						finish: () => decodeText(nestedText),
					} satisfies Frame;
				}),
			function* (name, value, attributes) {
				yield { _tag: "StartElement", name, attributes };
				yield { _tag: "Text", text: encodeText(value) };
				yield { _tag: "EndElement", name };
			},
		),
		{ text: codec },
	);
}
export function scalar<K extends ScalarType>(
	id: K,
): Codec<(typeof scalarTypes)[K]["codec"]["Type"]> {
	// The scalar registry is the only lexical conversion table. Event handling
	// supplies text without guessing whether a numeric-looking value is a string.
	return text(
		scalarTypes[id].codec as Schema.Codec<
			(typeof scalarTypes)[K]["codec"]["Type"],
			string
		>,
	);
}
export function nullable<A>(codec: Codec<A>): Codec<A | null> {
	return attach(
		Schema.NullOr(Schema.toType(codec)),
		(header) =>
			Effect.gen(function* () {
				const attribute = yield* instanceAttribute(header, "nil");
				const nil =
					attribute != null && attribute !== ""
						? header.attributes[attribute]
						: undefined;
				const clean = without(header, attribute);
				if (nil !== undefined && !["true", "1", "false", "0"].includes(nil))
					return yield* invalid("Invalid xsi:nil");
				if (nil === "true" || nil === "1") {
					yield* noAttributes(clean);
					const invalidContent = () => invalid("Nil element contains data");
					return {
						text: (value) =>
							value.trim() !== "" ? invalidContent() : Effect.void,
						child: invalidContent,
						finish: () => Effect.succeed(null),
					} satisfies Frame;
				}
				return yield* codec.open(clean);
			}),
		function* (name, value, attributes) {
			if (value !== null) {
				yield* codec.write(name, value, attributes);
				return;
			}
			yield {
				_tag: "StartElement",
				name,
				attributes: { ...attributes, "xmlns:xsi": xsi, "xsi:nil": "true" },
			};
			yield { _tag: "EndElement", name };
		},
	);
}
function arraySchema<A>(codec: Codec<A>, maxItems?: number) {
	const schema = Schema.Array(Schema.toType(codec));
	return maxItems === undefined
		? schema
		: schema.check(Schema.isMaxLength(maxItems));
}
export function sequence<A>(
	codec: Codec<A>,
	maxItems?: number,
): Codec<readonly A[]> {
	// Repetitions have no enclosing element. Their owner selects each item codec
	// and validates the completed array when the containing object closes.
	return Object.assign(
		attach(
			arraySchema(codec, maxItems),
			rejectContent,
			function* (name, values, attributes) {
				for (const value of values) yield* codec.write(name, value, attributes);
			},
		),
		{ item: codec },
	);
}
export function wrapped<A>(
	codec: Codec<A>,
	itemName: string,
	maxItems?: number,
): Codec<readonly A[]> {
	return attach(
		arraySchema(codec, maxItems),
		(header) =>
			Effect.gen(function* () {
				yield* noAttributes(header);
				const values: unknown[] = [];
				return {
					text: whitespace,
					child: (child) =>
						Effect.gen(function* () {
							if (maxItems !== undefined && values.length >= maxItems)
								return yield* invalid(
									`Collection allows at most ${maxItems} items`,
								);
							if (child.name !== itemName)
								return yield* invalid(
									`Unsupported collection item ${child.name}; expected ${itemName}`,
								);
							return accepted(yield* codec.open(child), (value) => {
								values.push(value);
							});
						}),
					finish: () => Effect.succeed(values),
				} satisfies Frame;
			}),
		function* (name, values, attributes) {
			yield { _tag: "StartElement", name, attributes };
			for (const value of values) yield* codec.write(itemName, value);
			yield { _tag: "EndElement", name };
		},
	);
}

// CLR NetField wrappers serialize zero or one child, but represent one logical
// value. Empty reference wrappers decode to null; present values need no array.
//
// When the child itself can be nil (a NetString holds a nullable string), the
// game writes a null value as one nil child, `<skinId><string xsi:nil="true"
// /></skinId>`, never as an empty wrapper. Decoding folds both shapes into the
// same null, so encoding must choose the game's shape: an empty `<skinId>`
// wrapper is read back by the game as something other than null and crashes
// end-of-day processing. Wrappers whose child cannot be nil keep the empty form.
export function single<A>(codec: Codec<A>, itemName: string): Codec<A | null> {
	const nestedSequence = wrapped(codec, itemName, 1);
	// Ask the child's own decoded schema whether null is one of its values, so
	// this follows the generated codec instead of a list of NetField names. The
	// answer is computed on first write: generated codecs reference each other
	// through lazy schemas that cannot be resolved while modules are loading.
	let isChildValue: ((input: unknown) => input is A) | undefined;
	return attach(
		Schema.NullOr(Schema.toType(codec)),
		(header) =>
			Effect.gen(function* () {
				const frame = yield* nestedSequence.open(header);
				return {
					...frame,
					finish: () =>
						Effect.map(frame.finish(), (value) => {
							// The wrapped codec already established its element type and
							// maximum length; Frame erases that generic at the XML boundary.
							// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The wrapped A codec produced this sequence.
							return (value as readonly A[])[0] ?? null;
						}),
				};
			}),
		(name, value, attributes) => {
			// A present value is the wrapper's one child. A null value becomes a nil
			// child when the child codec can express it, and otherwise no child.
			if (value !== null)
				return nestedSequence.write(name, [value], attributes);
			isChildValue ??= Schema.is(Schema.toType(codec));
			// The guard narrows null to the child type, so the nil child needs no cast.
			const nil = null;
			return nestedSequence.write(
				name,
				isChildValue(nil) ? [nil] : [],
				attributes,
			);
		},
	);
}

/** An empty NetRef is represented by an omitted element, as XmlSerializer writes it. */
export function optionalReference<A>(codec: Codec<A>): Codec<A | null> {
	const value = nullable(codec);
	return Object.assign(
		attach(
			Schema.toType(value),
			value.open,
			function* (name, item, attributes) {
				if (item !== null) yield* codec.write(name, item, attributes);
			},
		),
		{ missingValue: null },
	);
}
