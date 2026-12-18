import { defineBrowserCommand } from "@vitest/browser-playwright";

declare module "vitest/browser" {
	interface BrowserCommands {
		trackSaveWorkerTransfers(
			id: string,
			crashOnExport?: boolean,
		): Promise<void>;
		readSaveWorkerTransfers(id: string): Promise<number[][]>;
	}
}

function saveWorker(page: import("playwright").Page, id: unknown) {
	if (typeof id !== "string")
		throw new TypeError("Missing save worker identifier");
	const worker = page
		.workers()
		.find(
			(candidate) =>
				URL.canParse(candidate.url()) &&
				new URL(candidate.url()).searchParams.get("testWorker") === id,
		);
	if (!worker) throw new Error("The editor did not start a native save worker");
	return worker;
}

export const trackSaveWorkerTransfers = defineBrowserCommand(
	async ({ page }, id, crashOnExport = false) => {
		await saveWorker(page, id).evaluate((crash: unknown) => {
			const transfers: number[][] = [];
			const worker = Object.assign(globalThis, {
				saveWorkerTransfers: transfers,
			});
			const post: unknown = Reflect.get(worker, "postMessage");
			if (typeof post !== "function")
				throw new Error("Missing native worker postMessage");
			// The main thread only sees the received buffer. Observe the worker's
			// own buffer around the native call to prove the response was transferred.
			// The Playwright callback runs in a worker despite the runner's DOM types.
			Reflect.set(
				worker,
				"postMessage",
				(message: unknown, options: unknown) => {
					const transfer: unknown =
						options !== null &&
						typeof options === "object" &&
						"transfer" in options
							? options.transfer
							: options;
					const buffers = Array.isArray(transfer)
						? transfer.filter(
								(value: unknown): value is ArrayBuffer =>
									value instanceof ArrayBuffer,
							)
						: [];
					// A failed response should surface as a transport error and let
					// the pool replace the dead endpoint on the next request.
					if (crash === true && buffers.length > 0) {
						setTimeout(() => {
							throw new Error("Intentional save worker failure");
						}, 0);
						return;
					}
					const sizes = buffers.map((value) => value.byteLength);
					Reflect.apply(post, worker, [message, options]);
					buffers.forEach((buffer, index) => {
						transfers.push([sizes[index] ?? 0, buffer.byteLength]);
					});
				},
			);
		}, crashOnExport);
	},
);

export const readSaveWorkerTransfers = defineBrowserCommand(
	async ({ page }, id) =>
		saveWorker(page, id).evaluate(() => {
			const transfers: unknown = Reflect.get(globalThis, "saveWorkerTransfers");
			if (
				!Array.isArray(transfers) ||
				!transfers.every(
					(pair: unknown): pair is number[] =>
						Array.isArray(pair) &&
						pair.every((value: unknown) => typeof value === "number"),
				)
			)
				throw new Error("Missing native transfer observations");
			return transfers;
		}),
);
