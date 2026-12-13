import { parse } from "devalue";
import { inject } from "vitest";
import { commands } from "vitest/browser";

import { itemMetadataResource } from "$lib/editor/inventory/item-metadata.svelte.ts";

import { setFixtureBaseline } from "./fixture-context.ts";

// Use Vitest's Node-side file command instead of bundling filesystem APIs into
// the browser. Every isolated module receives its own bigint-preserving baseline.
setFixtureBaseline(
	parse(await commands.readFile(inject("editorFixturePath"), "utf8")),
);

// Pure projection tests bypass session startup and need the same lookup indexes.
await itemMetadataResource.promise;
