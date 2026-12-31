import { activeLanguage } from "$lib/i18n/language.svelte.ts";

export const prerender = true;
export const ssr = false;

// The client-only root waits once before any translated children render.
export const load = async () => {
	await activeLanguage.initialize();
};
