import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

import { Schema } from "effect";
import { chromium } from "playwright";

import { XmlSchema } from "../generated/save-format/save.ts";

// Drive an already-built production preview. Keep browser installation/server
// ownership with the caller; this script never starts a server or reads private saves.
/** @template {string | undefined} T @param {string} name @param {T} fallback @returns {string | T} */
const argument = (name, fallback) => {
	const index = process.argv.indexOf(name);
	return index < 0 ? fallback : (process.argv[index + 1] ?? fallback);
};
const url = argument("--url", "http://127.0.0.1:4269/stardew-save-editor/");
const output = argument("--output", "/tmp/v2-browser-smoke.json");
const executablePath = argument("--chromium", undefined);
const workerOnly = process.argv.includes("--worker-only");
const browser = await chromium.launch({
	headless: true,
	...(executablePath === undefined ? {} : { executablePath }),
});
const decodeSave = Schema.decodeUnknownSync(XmlSchema);
const bytes = readFileSync(new URL("../tests/TestSave", import.meta.url));
// Compare the complete decoded save because encoding may canonicalize XML.
/** @param {Buffer} exportedBytes @param {string} changedName */
function assertExportedSave(exportedBytes, changedName) {
	const expected = decodeSave(new TextDecoder().decode(bytes));
	assert(expected.player, "Fixture has no player");
	expected.player.farmName = changedName;
	// Every farmhand shares the farm name; null imported slots remain untouched.
	for (const farmer of expected.farmhands ?? [])
		if (farmer) farmer.farmName = changedName;
	assert.deepEqual(
		decodeSave(new TextDecoder().decode(exportedBytes)),
		expected,
	);
}
const results = [];
try {
	const viewports = [
		{ width: 1440, height: 900 },
		{ width: 1024, height: 600 },
		{ width: 390, height: 900 },
		{ width: 320, height: 700 },
	];
	for (const viewport of workerOnly ? viewports.slice(0, 1) : viewports) {
		const context = await browser.newContext({
			viewport,
			acceptDownloads: true,
		});
		try {
			const page = await context.newPage(),
				errors = /** @type {string[]} */ ([]);
			// Fail a stalled UI assertion instead of leaving browser validation
			// running indefinitely when an expected state never arrives.
			page.setDefaultTimeout(30_000);
			console.log(`Checking ${viewport.width}x${viewport.height}`);
			// Production preview uses the real SDK configuration; keep synthetic QA
			// sessions out of production telemetry while exercising the built app.
			await page.route(/sentry\.io/, (route) => route.abort());
			page.on("pageerror", (error) => errors.push(error.message));
			// Use the bounded anchor-download fallback rather than an OS picker.
			await page.addInitScript(() =>
				Reflect.deleteProperty(window, "showSaveFilePicker"),
			);
			if (!workerOnly && viewport.width === 1440) {
				// Verify the deployed redirect artifacts under the configured base.
				// The old backup entry should reveal the archive without another click.
				const base = new URL("./", url);
				await page.goto(new URL("appearance", base).href);
				await page.waitForURL(new URL("editor/character", base).href);
				await page.goto(new URL("backups", base).href);
				await page.waitForURL(
					new URL("editor/calendar#original-save-backups", base).href,
				);
				await page.locator("#original-save-backups[open]").waitFor();
			}
			const calendarUrl = new URL("editor/calendar", url).href;
			await page.goto(workerOnly ? calendarUrl : url);
			/** @param {Buffer} buffer */
			const load = async (buffer) => {
				await page.getByLabel("Save file", { exact: true }).setInputFiles({
					name: "SmokeFarm_123",
					mimeType: "application/octet-stream",
					buffer,
				});
				await page
					.getByRole("button", { name: "Export save", exact: true })
					.waitFor();
				await page.evaluate(() => document.fonts.ready);
			};
			// CI covers the public save through the native Blob inflater in one session.
			await load(workerOnly ? deflateSync(bytes) : bytes);
			if (workerOnly) {
				// CI exercises the emitted worker once under the deployed base path.
				// The Vitest suite owns transport and round-trip assertions.
				const workerPath = new URL(
					"_app/immutable/workers/save-processing.worker-",
					url,
				);
				const worker = page
					.workers()
					.find((candidate) => candidate.url().startsWith(workerPath.href));
				assert(
					worker,
					"Expected the emitted save worker under the app base path",
				);
				const year = page.getByRole("spinbutton", {
					name: "Year",
					exact: true,
				});
				const originalYear = await year.inputValue();
				await year.fill(String(Number(originalYear) + 1));
				// Use the real Calendar draft and Kit navigation guard, then leave
				// a focused Farm field via history to exercise the route lifecycle.
				await Promise.all([
					page.waitForEvent("dialog").then(async (dialog) => {
						assert.equal(dialog.type(), "confirm");
						await dialog.accept();
					}),
					page.locator('.section-links a[href$="/editor/farm"]').click(),
				]);
				await page.waitForURL("**/editor/farm");
				const farmName = page.getByRole("textbox", {
					name: "Farm name",
					exact: true,
				});
				await farmName.fill("Route history farm");
				await page.goBack();
				await page.waitForURL(calendarUrl);
				assert.equal(await year.inputValue(), originalYear);
				await page.goForward();
				await page.waitForURL("**/editor/farm");
				assert.equal(await farmName.inputValue(), "Route history farm");
				// Effect sends worker requests as [0, request]. Observe the export
				// request on the emitted worker to catch fallback execution.
				await worker.evaluate(() => {
					addEventListener("message", (event) => {
						const message = /** @type {unknown} */ (event.data);
						const request =
							Array.isArray(message) && message[0] === 0
								? message[1]
								: undefined;
						if (
							typeof request === "object" &&
							request !== null &&
							"tag" in request &&
							request.tag === "exportSave"
						)
							Reflect.set(globalThis, "smokeExportObserved", true);
					});
				});
				await page
					.getByRole("button", { name: "Export save", exact: true })
					.click();
				const [download] = await Promise.all([
					page.waitForEvent("download"),
					page
						.getByRole("button", { name: "Download a copy", exact: true })
						.click(),
				]);
				assert.equal(await download.failure(), null);
				assert.equal(
					await worker.evaluate(
						() => Reflect.get(globalThis, "smokeExportObserved") === true,
					),
					true,
					"Expected exportSave RPC on the emitted worker",
				);
				assert.equal(download.suggestedFilename(), "SmokeFarm_123");
				assertExportedSave(
					readFileSync(await download.path()),
					"Route history farm",
				);
				await download.delete();
				assert.deepEqual(errors, []);
				results.push({ viewport, workerExport: true });
				continue;
			}
			/** @param {string} id */
			const navigate = async (id) => {
				const sidebarLink = page.locator(
					`.section-links a[href$="/editor/${id}"]`,
				);
				if ((await sidebarLink.getAttribute("aria-current")) === "page") return;
				if (viewport.width <= 900) {
					await page.locator(".section-menu summary").click();
					await page
						.locator(`.section-menu-links a[href$="/editor/${id}"]`)
						.click();
				} else await sidebarLink.click();
				// The current marker changes after Kit completes navigation.
				await page
					.locator(
						`.section-links a[href$="/editor/${id}"][aria-current="page"]`,
					)
					.waitFor({ state: "attached" });
			};
			const sections = await page
				.locator(".section-links a")
				.evaluateAll((links) =>
					links
						.map((link) => link.getAttribute("href")?.split("/").at(-1))
						.filter((id) => id !== undefined),
				);
			assert(sections.length > 0, "No workspace sections");
			for (const id of sections) {
				await navigate(id);
				const geometry = await page.evaluate(() => ({
					width: innerWidth,
					height: innerHeight,
					scrollWidth: document.documentElement.scrollWidth,
					scrollHeight: document.documentElement.scrollHeight,
					missingHints: [
						...document.querySelectorAll('input[type="search"]'),
					].filter(
						(input) =>
							input instanceof HTMLInputElement &&
							input.placeholder.length === 0,
					).length,
				}));
				assert.equal(
					geometry.scrollWidth,
					geometry.width,
					`${id}: horizontal overflow`,
				);
				if (viewport.width > 900)
					assert(
						geometry.scrollHeight <= geometry.height,
						`${id}: desktop document overflow`,
					);
				assert.equal(geometry.missingHints, 0, `${id}: missing search hint`);
			}
			await navigate("farm");
			const name = page.getByRole("textbox", {
				name: "Farm name",
				exact: true,
			});
			const originalName = await name.inputValue(),
				changedName = "Smoke Farm";
			await name.fill(changedName);
			await name.blur();
			await page.getByRole("button", { name: "Undo", exact: true }).click();
			await page.waitForFunction(
				({ element, value }) =>
					element instanceof HTMLInputElement && element.value === value,
				{ element: await name.elementHandle(), value: originalName },
			);
			await page.getByRole("button", { name: "Redo", exact: true }).click();
			await page.waitForFunction(
				({ element, value }) =>
					element instanceof HTMLInputElement && element.value === value,
				{ element: await name.elementHandle(), value: changedName },
			);
			// Native desktop dragging has different behavior from simulated DOM events.
			// Undo it before export so the expected document contains only the farm edit.
			if (viewport.width > 900) {
				await navigate("inventory");
				await page
					.getByRole("button", { name: "Slot 5: Parsnip", exact: true })
					.dragTo(
						page.getByRole("button", { name: "Slot 4: Empty", exact: true }),
					);
				await page
					.getByRole("button", { name: "Slot 4: Parsnip", exact: true })
					.waitFor();
				await page.getByRole("button", { name: "Undo", exact: true }).click();
				await page
					.getByRole("button", { name: "Slot 5: Parsnip", exact: true })
					.waitFor();
			}
			await page
				.getByRole("button", { name: "Export save", exact: true })
				.click();
			const [download] = await Promise.all([
				page.waitForEvent("download"),
				page
					.getByRole("button", { name: "Download a copy", exact: true })
					.click(),
			]);
			await page.getByRole("button", { name: "Done", exact: true }).click();
			assert.equal(download.suggestedFilename(), "SmokeFarm_123");
			const exportedBytes = readFileSync(await download.path());
			assertExportedSave(exportedBytes, changedName);
			await page.getByRole("button", { name: "Exit", exact: true }).click();
			await load(exportedBytes);
			await navigate("farm");
			await page.waitForFunction(
				({ element, value }) =>
					element instanceof HTMLInputElement && element.value === value,
				{ element: await name.elementHandle(), value: changedName },
			);
			assert.deepEqual(errors, []);
			assert.equal(await page.locator("vite-error-overlay").count(), 0);
			await download.delete();
			results.push({
				viewport,
				sections: sections.length,
				exactExport: true,
				reimport: true,
				nativeDrag: viewport.width > 900,
				pageErrors: errors,
			});
		} finally {
			await context.close();
		}
	}
} finally {
	await browser.close();
	writeFileSync(output, JSON.stringify({ url, results }, null, 2));
}
console.log(
	`Browser smoke passed for ${results.length} viewports. Evidence: ${output}`,
);
