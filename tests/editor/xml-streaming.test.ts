import { Effect, Schema } from "effect";
import { expect, it } from "vitest";

import * as Xml from "../../src/lib/save-format/index.ts";

it("stops requesting XML input when the current batch has a typed failure", async () => {
	const codec = Xml.object({
		count: { xmlName: "count", codec: Xml.scalar("System.Int32") },
	});
	let requested = 0;
	function* chunks() {
		requested++;
		yield "<root><count>invalid</count></root>";
		// A streaming consumer must report the invalid value before reading ahead.
		// A defect here makes eager prefetch observable without a timing assertion.
		requested++;
		throw new Error("Read past the invalid XML batch");
	}
	const issue = await Effect.runPromise(
		Xml.decodeChunks("root", codec, chunks()).pipe(Effect.flip),
	);
	expect(issue._tag).toBe("Pointer");
	expect(requested).toBe(1);
});

// A NetString holds a nullable string. The game writes null as a nil child and
// reads an empty wrapper as something else, so both decoded shapes must export
// as the nil child. A wrapper whose child cannot be nil keeps its empty form.
it("writes a null NetString as a nil child, as the game does", async () => {
	const xsi = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
	const codec = Xml.object({
		skinId: {
			xmlName: "skinId",
			codec: Xml.single(Xml.nullable(Xml.scalar("System.String")), "string"),
			optional: true,
		},
		count: {
			xmlName: "count",
			codec: Xml.single(Xml.scalar("System.Int32"), "int"),
			optional: true,
		},
	});
	const document = Xml.document("root", codec);
	const roundTrip = (source: string) =>
		Effect.runPromise(
			Effect.flatMap(Schema.decodeEffect(document)(source), (value) =>
				Schema.encodeEffect(document)(value),
			),
		);
	// The encoder spells empty elements as start and end tags; XmlSerializer
	// treats that the same as the game's self-closing form.
	const nilChild = `<skinId><string ${xsi} xsi:nil="true"></string></skinId>`;

	// The game's own shape survives an import and export unchanged in meaning.
	expect(
		await roundTrip(
			`<root ${xsi}><skinId><string xsi:nil="true" /></skinId></root>`,
		),
	).toContain(nilChild);
	// An empty wrapper left by an older export is repaired on the next export.
	expect(
		await roundTrip("<root><skinId></skinId><count></count></root>"),
	).toContain(nilChild);
	// Present values and non-nullable empty wrappers are unaffected.
	const written = await roundTrip(
		"<root><skinId><string>Stone Cabin</string></skinId><count></count></root>",
	);
	expect(written).toContain("<skinId><string>Stone Cabin</string></skinId>");
	expect(written).not.toContain("<int");
});
