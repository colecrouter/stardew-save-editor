import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, platform, release } from "node:os";
import { performance } from "node:perf_hooks";

import { JsonPatch, Result, type Schema } from "effect";

import { readAppearances } from "../src/lib/editor/appearance/appearance-operations.ts";
import { readCharacters } from "../src/lib/editor/character/character-operations.ts";
import { readEvents } from "../src/lib/editor/events/event-operations.ts";
import {
	readFarmSettings,
	setFarmSettings,
} from "../src/lib/editor/farm/farm-operations.ts";
import type { EditGesture } from "../src/lib/editor/fields/edit-gesture.ts";
import { SaveProcessingSync } from "../src/lib/editor/files/save-processing.ts";
import {
	readBackpacks,
	readChests,
} from "../src/lib/editor/inventory/inventory-views.ts";
import { readRecipes } from "../src/lib/editor/progress/recipe-operations.ts";
import { readQiOrders } from "../src/lib/editor/quests/qi-order-operations.ts";
import { readQuestJournals } from "../src/lib/editor/quests/quest-operations.ts";
import { readRelationships } from "../src/lib/editor/relationships/relationship-operations.ts";
import type { CommandResult } from "../src/lib/editor/session/command-result.ts";
import { openEditor } from "../src/lib/editor/session/editor-model.ts";
import { makeLargeProfileFixture } from "./profile-fixtures.mts";

// This harness uses only the committed public fixture. Larger scenarios append
// deterministic synthetic chest data; no local player save is read or printed.
const argument = (name: string, fallback: string) => {
	const index = process.argv.indexOf(name);
	return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback;
};
const samples = Number(argument("--samples", "16"));
const extraChests = Number(argument("--extra-chests", "250"));
const output = argument("--output", "/tmp/editor-profile.json");
if (
	!Number.isInteger(samples) ||
	samples < 4 ||
	!Number.isInteger(extraChests) ||
	extraChests < 1
)
	throw new Error("Use at least 4 samples and one synthetic chest");
const tick = () =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, 0);
	});
const summary = (values: number[]) => {
	const sorted = values.toSorted((a, b) => a - b);
	return {
		samples: values.length,
		medianMs: sorted[Math.floor(sorted.length / 2)] ?? 0,
		p95Ms:
			sorted[
				Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)
			] ?? 0,
		maxMs: sorted.at(-1) ?? 0,
	};
};
const memory = () => {
	// Forced collection makes phase deltas less dependent on when V8 happens to
	// collect. These are process measurements, not exact retained-object sizes.
	for (let pass = 0; pass < 3; pass++) globalThis.gc?.();
	const value = process.memoryUsage();
	return { heapUsed: value.heapUsed, rss: value.rss, external: value.external };
};
const nativeClone = globalThis.structuredClone;
async function measured<A>(work: () => Promise<A>) {
	let calls = 0,
		cloneMs = 0;
	globalThis.structuredClone = <T,>(
		value: T,
		options?: StructuredSerializeOptions,
	): T => {
		const start = performance.now();
		calls++;
		try {
			return nativeClone(value, options);
		} finally {
			cloneMs += performance.now() - start;
		}
	};
	const started = performance.now();
	try {
		const value = await work();
		await tick();
		return {
			value,
			wallMs: performance.now() - started,
			cloneCalls: calls,
			cloneMs,
		};
	} finally {
		globalThis.structuredClone = nativeClone;
	}
}
const check = <A, E>(result: CommandResult<A, E>) => {
	if (!result || Result.isFailure(result))
		throw new Error("A benchmark command did not commit");
};
const fixtureBytes = readFileSync(
	new URL("../tests/TestSave", import.meta.url),
);
const enlarged = () => makeLargeProfileFixture(fixtureBytes, extraChests);

async function scenario(name: string, bytes: Uint8Array) {
	const importStart = performance.now();
	const opened = await openEditor(SaveProcessingSync, bytes);
	const model = opened.model;
	const importMs = performance.now() - importStart;
	let sequence = 0;
	const commit = (gesture?: EditGesture) =>
		model.commands.edit(
			setFarmSettings({ name: `Profile ${name} ${++sequence}` }),
			gesture ?? model.edits.begin("profile-discrete"),
		);
	try {
		// Establish a changed current document before measuring an active gesture.
		// Otherwise its starting document is also the always-retained import baseline.
		for (let warm = 0; warm < 3; warm++) {
			check(await commit());
			await model.edits.endActive();
		}
		await tick();
		const before = memory();
		const gesture = model.edits.begin("profile-farm-name");
		const sequential = await measured(async () => {
			const times: number[] = [];
			for (let index = 0; index < samples; index++) {
				const start = performance.now();
				check(await commit(gesture));
				times.push(performance.now() - start);
			}
			return summary(times);
		});
		const active = memory();
		const closure = await measured(() => model.edits.end(gesture));
		const ended = memory();
		// Submit all commands before awaiting. Each latency includes time waiting for
		// earlier edits, matching a rapid typing burst rather than independent calls.
		const burstGesture = model.edits.begin("profile-burst");
		const burst = await measured(async () => {
			const pending = Array.from({ length: 8 }, () => {
				const start = performance.now();
				return commit(burstGesture).then((result) => {
					check(result);
					return performance.now() - start;
				});
			});
			return summary(await Promise.all(pending));
		});
		await model.edits.end(burstGesture);
		await tick();
		const details = await (async () => {
			const state = await model.snapshot();
			// A cache preserving the previous detached mutable-view contract must copy its
			// result on every hit. Measure that lower bound before adding invalidation
			// plumbing: descriptor-rich inventory views can cost more to clone than
			// rebuilding them from detached raw slot arrays.
			const cachedChests = readChests(state);
			const probes: Record<string, () => unknown> = {
				cachedChestDetachment: () => structuredClone(cachedChests),
				farm: () => readFarmSettings(state.document),
				backpacks: () => readBackpacks(state),
				chests: () => readChests(state),
				character: () => readCharacters(state.document),
				appearance: () => readAppearances(state.document),
				relationships: () => readRelationships(state.document),
				recipes: () => readRecipes(state.document),
				events: () => readEvents(state.document),
				quests: () => readQuestJournals(state.document),
				qiOrders: () => readQiOrders(state.document),
				baselineDiff: () =>
					JsonPatch.get(
						// Save documents intentionally include exact CLR scalars outside JSON's type; this benchmark measures the same structural diff traversal.
						// oxlint-disable-next-line typescript/no-unsafe-type-assertion
						state.baseline as unknown as Schema.Json,
						// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Match the baseline traversal representation above.
						state.document as unknown as Schema.Json,
					),
			};
			const projections: Record<string, ReturnType<typeof summary>> = {};
			for (const [key, read] of Object.entries(probes)) {
				const durations: number[] = [];
				for (let pass = 0; pass < 5; pass++) {
					const start = performance.now();
					read();
					durations.push(performance.now() - start);
				}
				projections[key] = summary(durations);
			}
			return {
				documentJsonBytes: Buffer.byteLength(JSON.stringify(state.document)),
				serializedHistoryBytes: state.retainedBytes,
				entries: state.entries.length,
				inventorySlots: Object.values(state.identities).reduce(
					(sum, slots) => sum + slots.length,
					0,
				),
				projectionProbes: projections,
			};
		})();
		await opened.close();
		await tick();
		return {
			name,
			xmlBytes: bytes.byteLength,
			importMs,
			...details,
			sequential,
			burst,
			closure,
			memory: {
				beforeGesture: before,
				activeGesture: active,
				afterEnd: ended,
				afterClose: memory(),
			},
			note: "Projection probes exclude calendar option assembly, registry dispatch and view entry mapping. Clone timing is instrumented wall time; memory deltas are GC-conditioned process observations.",
		};
	} finally {
		await opened.close();
	}
}
// Record the exact source inputs because concurrent cleanup edits can land while
// collecting samples. Matching hashes show the measured core stayed stable.
const sourcePaths = [
	"tools/profile-fixtures.mts",
	"src/app.html",
	"src/lib/editor/session/plain-data.ts",
	"src/lib/editor/session/draft-state.ts",
	"src/lib/editor/farm/farm-operations.ts",
	"src/lib/editor/session/transaction-draft.ts",
	"src/lib/editor/session/history.ts",
	"src/lib/editor/session/editor-model.ts",
	"src/lib/editor/inventory/inventory-operations.ts",
	"src/lib/editor/inventory/inventory-containers.ts",
	"src/lib/editor/storage/chest-storage.ts",
	"src/lib/editor/inventory/inventory-views.ts",
	"src/lib/editor/inventory/item-presentation.ts",
	"src/lib/editor/session/immutable-view.ts",
	"src/lib/editor/appearance/appearance-operations.ts",
	"src/lib/editor/appearance/appearance-preview.ts",
	"src/lib/editor/inventory/item-catalog.ts",
];
const sourceFingerprint = () =>
	Object.fromEntries(
		sourcePaths.map((path) => [
			path,
			createHash("sha256")
				.update(readFileSync(new URL(`../${path}`, import.meta.url)))
				.digest("hex"),
		]),
	);
const sourcesBefore = sourceFingerprint();
const result = {
	measuredAt: new Date().toISOString(),
	source: {
		commit: execFileSync("git", ["rev-parse", "HEAD"], {
			encoding: "utf8",
		}).trim(),
		before: sourcesBefore,
	},
	runtime: {
		node: process.version,
		platform: platform(),
		release: release(),
		cpu: cpus()[0]?.model,
		forcedGc: typeof globalThis.gc === "function",
	},
	configuration: {
		samples,
		burst: 8,
		extraChests,
		chestSlots: 36,
		syntheticOpaqueCharacters: 256,
	},
	scenarios: [
		await scenario("fixture", fixtureBytes),
		await scenario("large", await enlarged()),
	],
};
const sourcesAfter = sourceFingerprint();
Object.assign(result.source, {
	after: sourcesAfter,
	stable: JSON.stringify(sourcesBefore) === JSON.stringify(sourcesAfter),
});
writeFileSync(output, JSON.stringify(result, null, 2) + "\n");
console.log(
	JSON.stringify(
		{
			output,
			sourceStable:
				JSON.stringify(sourcesBefore) === JSON.stringify(sourcesAfter),
			scenarios: result.scenarios.map((row) => ({
				name: row.name,
				xmlBytes: row.xmlBytes,
				sequential: row.sequential.value,
				burst: row.burst.value,
				closureClones: row.closure.cloneCalls,
				heapActiveMinusEnded:
					row.memory.activeGesture.heapUsed - row.memory.afterEnd.heapUsed,
			})),
		},
		null,
		2,
	),
);
