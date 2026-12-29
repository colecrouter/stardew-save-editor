import { writable } from "svelte/store";

import type { EditorLocale } from "./languages.ts";

// The client layout owns the selection. Standalone views start in English.
export const activeLanguage = writable<EditorLocale>("en");
