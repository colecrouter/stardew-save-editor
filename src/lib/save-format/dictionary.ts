import { Effect, Schema } from "effect";

import {
	accepted,
	attach,
	type Codec,
	type Frame,
	invalid,
	noAttributes,
	record,
	whitespace,
} from "./events.ts";
import {
	type DictionaryKeyComparison,
	keyIdentities,
} from "./key-identities.ts";
import { object } from "./objects.ts";
import { ordinalIgnoreCaseKey } from "./ordinal-ignore-case.ts";
import { scalar, wrapped } from "./values.ts";

function boxed(
	codec: Codec,
	name: string,
	aliases: readonly string[] = [],
): Codec {
	return attach(
		Schema.toType(codec),
		(header) =>
			Effect.gen(function* () {
				yield* noAttributes(header);
				let seen = false,
					value: unknown;
				return {
					text: whitespace,
					child: (child) =>
						Effect.gen(function* () {
							if (
								seen ||
								(child.name !== name && !aliases.includes(child.name))
							)
								return yield* invalid(
									`Expected one dictionary payload ${name}`,
								);
							seen = true;
							// The reviewed legacy integer payload converts to a string through the
							// bounded Int32 codec before joining the current dictionary key domain.
							const legacy = name === "string" && child.name === "int";
							return accepted(
								yield* (legacy ? scalar("System.Int32") : codec).open(child),
								(result) => {
									value = legacy ? String(result) : result;
								},
							);
						}),
					finish: () =>
						!seen
							? invalid(`Missing dictionary payload ${name}`)
							: Effect.succeed(value),
				} satisfies Frame;
			}),
		function* (wrapper, value, attributes) {
			yield { _tag: "StartElement", name: wrapper, attributes };
			yield* codec.write(name, value);
			yield { _tag: "EndElement", name: wrapper };
		},
	);
}
export function dictionary(
	key: Codec,
	keyName: string,
	value: Codec,
	valueName: string,
	comparison?: DictionaryKeyComparison,
): Codec {
	const entry = object({
		key: {
			xmlName: "key",
			codec: boxed(
				key,
				keyName,
				keyName === "string" ? ["int", "LocationContext"] : [],
			),
		},
		value: {
			xmlName: "value",
			codec: boxed(value, valueName, valueName === "string" ? ["int"] : []),
		},
	});
	const entries = wrapped(entry, "item");
	// Keep ordered entries and compare decoded key values using the game's
	// equality policy, independently of their canonical XML representation.
	//
	// Each key reduces to a path of identity parts so seen keys can be indexed
	// rather than compared pairwise. Large saves hold location dictionaries with
	// thousands of entries, and a pairwise scan ran millions of comparisons on
	// every decode, encode and export readback.
	// Stats use the same string identity in validation and during the load merge.
	const caseInsensitive =
		comparison === "ordinalIgnoreCase" || comparison === "statsDictionary";
	const identityFields =
		comparison != null && !caseInsensitive
			? Object.entries(keyIdentities[comparison].fields)
			: undefined;
	// An empty identity would give every key an empty path, which the index walk
	// never records, so all keys would pass as unique. The pairwise check this
	// replaced treated such keys as all equal. No layout is empty today; fail
	// when the codec is built rather than silently accept duplicates later.
	if (identityFields?.length === 0)
		throw new Error(`Key identity for ${comparison} has no fields`);
	const identityParts = (keyValue: unknown): readonly unknown[] | undefined => {
		// Case-insensitive string keys compare by their ordinal uppercase form.
		if (caseInsensitive) return [caseInsensitiveKey(keyValue)];
		if (identityFields) {
			// Structured keys (Vector2, FarmerPair) are equal when every identity
			// field is strictly equal. NaN never equals itself under ===, so a key
			// containing it cannot duplicate anything and is left out of the index.
			// The filter runs after the key codec's object schema has accepted the
			// key, so record() sees an object here even for a single-entry dictionary.
			const fields = record(keyValue);
			// XmlSerializer starts each struct at its CLR default. An omitted
			// coordinate or farmer ID therefore collides with an explicit zero.
			// Only normalize the comparison, preserving the original XML fields.
			const parts = identityFields.map(
				([field, type]) => fields[field] ?? (type === "System.Int64" ? 0n : 0),
			);
			return parts.some((part) => Number.isNaN(part)) ? undefined : parts;
		}
		// Plain keys use === except that NaN matches NaN. Map lookup already uses
		// exactly that rule (SameValueZero), so the key is its own identity.
		return [keyValue];
	};
	const target = Schema.toType(entries).check(
		Schema.makeFilter((values) => {
			// Nested maps hold one level per identity part. Map lookup agrees with
			// === for every part value that reaches it, including bigint Int64s.
			const seen = new Map();
			for (const nestedEntry of values) {
				const parts = identityParts(nestedEntry["key"]);
				if (!parts) continue;
				let level = seen;
				for (const [index, part] of parts.entries()) {
					const last = index === parts.length - 1;
					const next = level.get(part);
					// A complete path that already exists is an earlier equal key.
					if (last && next !== undefined) return "Duplicate dictionary key";
					if (last) level.set(part, true);
					else if (next instanceof Map) level = next;
					else {
						const created = new Map();
						level.set(part, created);
						level = created;
					}
				}
			}
			return undefined;
		}),
	);
	// Stats dictionaries load duplicates the way the game does, so a save the
	// game opens also opens here. Other dictionaries keep rejecting them.
	const open: Codec["open"] =
		comparison === "statsDictionary"
			? (header) =>
					Effect.map(entries.open(header), (frame) => ({
						...frame,
						// Merge after every entry is read. The document still validates the
						// merged value, so a sum outside the value type's range fails to
						// load, as the game's own conversion does.
						finish: () => Effect.map(frame.finish(), mergeStats),
					}))
			: entries.open;
	return attach(target, open, (name, nestedValue, attributes) =>
		entries.write(name, nestedValue, attributes),
	);
}

// Mirrors StatsDictionary.AddDuringDeserialization (Stardew 1.6.15). A key that
// matches an earlier one, ignoring case, folds into that entry, which keeps its
// spelling and any extra fields. Values add up, except averageBedtime, where
// the first non-zero value wins. Writing the result back gives the save the
// game itself would write next.
function mergeStats(values: unknown): unknown {
	if (!Array.isArray(values)) return values;
	// Map entries keep their insertion order when updated. Index by normalized
	// key so a duplicate updates the first entry in place without a scan.
	const merged = new Map<string, Record<string, unknown>>();
	const bedtimeKey = caseInsensitiveKey("averageBedtime");
	for (const entry of values) {
		const current = record(entry);
		const key = caseInsensitiveKey(current["key"]);
		const previous = merged.get(key);
		if (previous === undefined) {
			merged.set(key, current);
			continue;
		}
		const [sum, incoming] = [previous["value"], current["value"]];
		// The normalized key also recognizes every casing of averageBedtime.
		let value: unknown;
		if (key === bedtimeKey) value = isZero(sum) ? incoming : sum;
		// Int32 and UInt32 stats decode as numbers, Int64 as bigint.
		else if (typeof sum === "number" && typeof incoming === "number")
			value = sum + incoming;
		else if (typeof sum === "bigint" && typeof incoming === "bigint")
			value = sum + incoming;
		else return values; // Unexpected shape: leave the duplicate to be rejected.
		merged.set(key, { ...previous, value });
	}
	return [...merged.values()];
}

// Both duplicate rejection and stats merging use the game's ordinal casing.
const caseInsensitiveKey = (key: unknown) => ordinalIgnoreCaseKey(String(key));

const isZero = (value: unknown) => value === 0 || value === 0n;
