import { Worker } from "node:worker_threads";

import { Effect, Layer } from "effect";

import {
	SaveCodec,
	SaveReadError,
	SaveWriteError,
} from "../../src/lib/editor/files/save-service.ts";
import type { SaveDocument } from "../../src/lib/editor/session/domain.ts";

// Fresh worker per request is deliberately simple and expensive. This proves
// ownership/cancellation, not the production V2 Effect RPC worker pool.
export const workerCodecLayer = (
	observe: (delta: number) => void = () => {},
) => {
	const request = <A>(
		operation: "decode" | "encode",
		value: Uint8Array | SaveDocument,
	) =>
		Effect.scoped(
			Effect.gen(function* () {
				const worker = yield* Effect.acquireRelease(
					Effect.sync(() => {
						const candidateWorker = new Worker(
							new URL("./xml-worker.ts", import.meta.url),
						);
						observe(1);
						return candidateWorker;
					}),
					(candidateWorker) =>
						Effect.promise(async () => {
							await candidateWorker.terminate();
							observe(-1);
						}),
				);
				return yield* Effect.callback<A, SaveReadError | SaveWriteError>(
					(resume) => {
						const fail = (cause: unknown) =>
							resume(
								Effect.fail(
									operation === "decode"
										? new SaveReadError({ stage: "xml", cause })
										: new SaveWriteError({ cause }),
								),
							);
						const message = (reply: {
							ok: boolean;
							value: A;
							error?: { stage?: SaveReadError["stage"]; message: string };
						}) => {
							if (reply.ok) resume(Effect.succeed(reply.value));
							else if (operation === "decode")
								resume(
									Effect.fail(
										new SaveReadError({
											stage: reply.error?.stage ?? "xml",
											cause: reply.error?.message,
										}),
									),
								);
							else fail(reply.error?.message);
						};
						const exit = (code: number) =>
							fail(new Error(`Worker exited before a result (${code})`));
						worker.once("message", message);
						worker.once("error", fail);
						worker.once("exit", exit);
						worker.postMessage({ operation, value });
						return Effect.sync(() => {
							worker.off("message", message);
							worker.off("error", fail);
							worker.off("exit", exit);
						});
					},
				);
			}),
		);
	return Layer.succeed(SaveCodec, {
		decode: (bytes) =>
			request<SaveDocument>("decode", bytes).pipe(
				Effect.mapError((cause) =>
					cause instanceof SaveReadError
						? cause
						: new SaveReadError({ stage: "xml", cause }),
				),
			),
		encode: (document) =>
			// The shared codec allocates an ordinary ArrayBuffer for encoded bytes,
			// matching the browser export contract that permits ownership transfer.
			request<Uint8Array<ArrayBuffer>>("encode", document).pipe(
				Effect.mapError((cause) =>
					cause instanceof SaveWriteError
						? cause
						: new SaveWriteError({ cause }),
				),
			),
	});
};
