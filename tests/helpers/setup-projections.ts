import { prepareProjectionResources } from "$lib/editor/session/projection-resources.ts";

// Direct domain tests inspect synthetic documents without opening a session.
// Establish the same required indexes that makeEditorModel awaits in the app.
await prepareProjectionResources();
