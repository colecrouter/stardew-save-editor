import { fireEvent, render } from "@testing-library/svelte";

import type { SaveDocument } from "../../src/lib/editor/session/domain.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

/** Mount the production workspace with one file owner. Feature fixtures and
 * assertions stay in their suites; only shared acquisition/navigation/release live here. */
export async function renderTestWorkspace(
	document: SaveDocument,
	section?: string,
) {
	const opened = await openTestEditor(document);
	let unmount: (() => void) | undefined;
	const dispose = async () => {
		// Consumers must release borrowed registry subscriptions before the file closes.
		try {
			unmount?.();
		} finally {
			await opened.close();
		}
	};
	try {
		const page = render(WorkspaceHarness, { model: opened.model });
		unmount = () => page.unmount();
		if (section != null && section.length > 0)
			await fireEvent.click(page.getByRole("link", { name: section }));
		// Localized panels can suspend before inserting any controls. Wait for
		// their heading, leaving secondary data and pending states observable.
		if (
			section === "Progress" ||
			section === "Quest journal" ||
			section === "Pets"
		)
			await page.findByRole("heading", { level: 1, name: section });
		return { ...opened, page, dispose };
	} catch (cause) {
		// Failed setup has no caller-owned fixture yet, so it must release itself.
		await dispose();
		throw cause;
	}
}
