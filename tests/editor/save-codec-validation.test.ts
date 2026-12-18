import { Effect, Schema } from "effect";
import { expect, it } from "vitest";

import { ValueSchema, XmlSchema } from "../../generated/save-format/save.ts";
import {
	SaveCodec,
	SaveCodecLive,
} from "../../src/lib/editor/files/save-service.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";

it.each(["text", "1.5", "NaN", "2147483648"])(
	"rejects invalid Int32 progress evidence at import: %s",
	async (value) => {
		const document = editorFixture();
		document.SaveGame.player.farmingLevel = 0;
		// Corrupt serialized input before import, rather than passing an invalid
		// in-memory number to a projection that consumes decoded SaveDocuments.
		const xml = Schema.encodeSync(XmlSchema)(document.SaveGame).replace(
			"<farmingLevel>0</farmingLevel>",
			`<farmingLevel>${value}</farmingLevel>`,
		);
		const error = await Effect.runPromise(
			Effect.gen(function* () {
				const codec = yield* SaveCodec;
				return yield* codec
					.decode(new TextEncoder().encode(xml))
					.pipe(Effect.flip);
			}).pipe(Effect.provide(SaveCodecLive)),
		);
		expect(error.stage).toBe("xml");
	},
);

it("rejects malformed mail containers in the decoded schema", () => {
	const document = editorFixture();
	// This external value deliberately violates the generated container type.
	// Validation belongs to that schema, before constructing a SaveDocument.
	const external = {
		...document.SaveGame,
		player: {
			...document.SaveGame.player,
			mailReceived: { unsupported: true },
		},
	};
	expect(() => Schema.decodeUnknownSync(ValueSchema)(external)).toThrow(
		Schema.SchemaError,
	);
});

it("opens and re-exports a save with an omitted farmhand list", async () => {
	const game = editorFixture().SaveGame;
	// Omit the element entirely to exercise the game's single-player fallback.
	const { farmhands: _farmhands, ...solo } = game;
	const bytes = new TextEncoder().encode(Schema.encodeSync(XmlSchema)(solo));
	const codec = Effect.runSync(Effect.provide(SaveCodec, SaveCodecLive));
	const document = await Effect.runPromise(codec.decode(bytes));
	expect(document.SaveGame.farmhands).toEqual([]);
	const output = await Effect.runPromise(codec.encode(document));
	expect(
		(await Effect.runPromise(codec.decode(output))).SaveGame.farmhands,
	).toEqual([]);
});

it("preserves nil and empty dictionary values separately through XML (#295)", () => {
	// A mod can clear a value while retaining its key. Both the player's modData
	// and the root CustomData dictionary use the game's string serializer.
	const entries = `<item><key><string>cleared</string></key><value><string xsi:nil="true"/></value></item>
		<item><key><string>empty</string></key><value><string/></value></item>`;
	const xml = `<SaveGame xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
		<player><modData>${entries}</modData></player><CustomData>${entries}</CustomData></SaveGame>`;
	const decode = Schema.decodeSync(XmlSchema);
	const saved = decode(Schema.encodeSync(XmlSchema)(decode(xml)));
	const expected = [
		{ key: "cleared", value: null },
		{ key: "empty", value: "" },
	];
	expect(saved.player?.modData).toEqual(expected);
	expect(saved.CustomData).toEqual(expected);
	// The CLR dictionary still requires non-null keys.
	expect(() =>
		decode(xml.replace("<string>cleared</string>", '<string xsi:nil="true"/>')),
	).toThrow(Schema.SchemaError);
});
