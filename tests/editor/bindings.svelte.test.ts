import { waitFor } from "@testing-library/svelte";
import { Atom, AtomRegistry } from "effect/reactivity";
import { flushSync, mount, unmount } from "svelte";
import { expect, it } from "vitest";

import type { AdapterModel } from "./components/adapter-model.ts";
import AdapterLifecycleProbe from "./components/AdapterLifecycleProbe.svelte";

it("mounted Atom readers follow a model replacement within their provider registry", async () => {
	const registry = AtomRegistry.make();
	// Both feature models belong to the same provider. Registry replacement remains
	// a separate, keyed file-scope lifecycle, rather than a reactive hook operation.
	const modelFor = (day: number) =>
		({
			atomBindings: {
				registry,
				view: Atom.make({ calendar: { date: { day } } }),
				pending: Atom.make(0),
			},
		}) satisfies AdapterModel;
	let model = $state.raw(modelFor(2));
	const target = document.createElement("div");
	document.body.append(target);
	const component = mount(AdapterLifecycleProbe, {
		target,
		props: {
			get model() {
				return model;
			},
		},
	});
	try {
		flushSync();
		expect(
			target.querySelector('[aria-label="Adapter day"]')?.textContent?.trim(),
		).toBe("2");
		model = modelFor(8);
		flushSync();
		expect(
			target.querySelector('[aria-label="Adapter day"]')?.textContent?.trim(),
		).toBe("8");
	} finally {
		await unmount(component);
		target.remove();
		registry.dispose();
	}
});

it("a centrally handled defect shows one toast and the mounted UI can keep editing", async () => {
	const { calendarFarmFixture } = await import("../helpers/fixtures/farm.ts");
	const { Effect, Result } = await import("effect");
	const { vi } = await import("vitest");
	const { openTestEditor: openEditor } =
		await import("../helpers/open-editor.ts");
	const { setCalendarDate } =
		await import("../../src/lib/editor/calendar/calendar-operations.ts");
	const { default: Probe } =
		await import("./components/CommandBoundaryProbe.svelte");
	const report = vi.spyOn(console, "error").mockImplementation(() => {});
	// The follow-up command needs saved calendar mirrors and weather fields.
	const opened = await openEditor(calendarFarmFixture());
	const target = document.createElement("div");
	document.body.append(target);
	const component = mount(Probe, { target, props: { model: opened.model } });
	try {
		flushSync();
		// The production presenter must exist before the first announcement.
		const region = target.querySelector('[role="status"]');
		expect(region?.getAttribute("aria-live")).toBe("polite");
		expect(region?.querySelector(".toast")).toBeNull();
		expect(
			await opened.model.commands.transact(
				Effect.die(new Error("test defect")),
			),
		).toBeNull();
		flushSync();
		expect(target.querySelectorAll(".toast")).toHaveLength(1);
		// Identical successes wait independently. Only the front message is readable.
		opened.model.showNotice("Item data refreshed", "success");
		opened.model.showNotice("Item data refreshed", "success");
		const { registry, notice } = opened.model.atomBindings;
		expect(registry.get(notice)).toHaveLength(3);
		await waitFor(() => {
			expect(target.querySelectorAll(".toast")).toHaveLength(1);
			expect(target.querySelector(".toast")?.textContent).toContain(
				"Item data refreshed",
			);
		});
		expect(Boolean(region?.querySelector(".deeper-card"))).toBe(true);
		const front = target.querySelector(".toast button");
		const departing = front?.closest(".front-card");
		const beforeDismiss = departing?.getBoundingClientRect();
		front?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		flushSync();
		await Promise.resolve();
		// The outgoing card keeps its painted position while the stack reflows.
		expect(departing?.classList.contains("leaving")).toBe(true);
		expect(departing?.getBoundingClientRect().top).toBeCloseTo(
			beforeDismiss?.top ?? NaN,
		);
		await waitFor(() => {
			expect(target.querySelectorAll(".toast")).toHaveLength(1);
			expect(target.querySelector(".toast button")).not.toBe(front);
		});
		expect(registry.get(notice)).toHaveLength(2);
		expect(registry.get(notice)[0]?.message).toContain("couldn’t be completed");
		expect(Boolean(region?.querySelector(".back-card"))).toBe(true);
		const outcome = await opened.model.commands.transact(
			setCalendarDate({ day: 8 }),
		);
		flushSync();
		expect(outcome && Result.isSuccess(outcome)).toBe(true);
		// A later edit leaves the remaining confirmation visible until dismissal.
		expect(target.querySelector(".toast.success")?.textContent).toContain(
			"Item data refreshed",
		);
		expect(
			target.querySelector('[aria-label="Adapter day"]')?.textContent?.trim(),
		).toBe("8");
		expect(
			target
				.querySelector('[aria-label="Adapter pending"]')
				?.textContent?.trim(),
		).toBe("0");
		expect(report).toHaveBeenCalledTimes(1);
	} finally {
		await unmount(component);
		await opened.close();
		target.remove();
		report.mockRestore();
	}
});
