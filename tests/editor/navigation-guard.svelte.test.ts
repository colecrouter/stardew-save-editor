import { render } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { expect, it, vi } from "vitest";

import { type BeforeNavigate, beforeNavigate } from "$app/navigation";

import { setPanelDrafts } from "../../src/lib/editor/session/panel-context.ts";
import EditorLayout from "../../src/routes/editor/+layout.svelte";

vi.mock("$app/navigation", () => ({
	beforeNavigate: vi.fn<typeof beforeNavigate>(),
	afterNavigate: vi.fn<typeof import("$app/navigation").afterNavigate>(),
	onNavigate: vi.fn<typeof import("$app/navigation").onNavigate>(),
}));

vi.mock(
	"../../src/lib/editor/session/panel-context.ts",
	async (importOriginal) => {
		const context =
			await importOriginal<
				typeof import("../../src/lib/editor/session/panel-context.ts")
			>();
		return {
			...context,
			setPanelDrafts: vi.fn<typeof context.setPanelDrafts>(
				context.setPanelDrafts,
			),
		};
	},
);

it("guards dirty panels on link clicks and native unload", ({
	onTestFinished,
}) => {
	const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
	onTestFinished(() => confirm.mockRestore());
	render(EditorLayout, {
		children: createRawSnippet(() => ({ render: () => "<div></div>" })),
	});
	const navigate = vi.mocked(beforeNavigate).mock.calls[0]?.[0];
	const drafts = vi.mocked(setPanelDrafts).mock.calls[0]?.[0];
	if (!navigate || !drafts) throw new Error("Missing editor navigation guard");

	// Use the layout's real draft registry so edits are observed at navigation time.
	let dirty = false;
	const unregister = drafts.register(() => dirty, true);
	onTestFinished(unregister);
	const cancel = vi.fn<() => void>();
	const from = {
		url: new URL("/editor/calendar", location.origin),
		route: { id: "/editor/calendar" as const },
		params: {},
		scroll: null,
	};
	const navigation: BeforeNavigate = {
		type: "link",
		event: new PointerEvent("click"),
		from,
		to: {
			...from,
			url: new URL("/editor/farm", location.origin),
			route: { id: "/editor/farm" },
		},
		willUnload: false,
		shallow: false,
		complete: Promise.resolve(),
		cancel,
	};

	navigate(navigation);
	dirty = true;
	navigate({ ...navigation, to: from });
	expect(cancel).not.toHaveBeenCalled();
	expect(confirm).not.toHaveBeenCalled();

	// Dismissing a cross-panel link leaves the draft registered. A full-page
	// link still uses the same explicit confirmation, even to the same panel.
	navigate(navigation);
	expect(cancel).toHaveBeenCalledOnce();
	expect(confirm).toHaveBeenCalledWith(
		"Leave this panel and discard its unapplied changes?",
	);
	expect(drafts.dirty).toBe(true);
	navigate({ ...navigation, to: from, willUnload: true });
	expect(cancel).toHaveBeenCalledTimes(2);

	confirm.mockReturnValue(true);
	navigate(navigation);
	expect(cancel).toHaveBeenCalledTimes(2);

	// For a native leave the browser owns the warning, so only cancel the hook.
	confirm.mockClear();
	navigate({ ...navigation, type: "leave", to: null, willUnload: true });
	expect(cancel).toHaveBeenCalledTimes(3);
	expect(confirm).not.toHaveBeenCalled();
});
