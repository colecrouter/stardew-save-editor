import { initializeLanguage } from "$lib/i18n/coordination.ts";

export const prerender = true;
export const ssr = false;

// The client-only root waits once before any translated children render.
export const load = async () => {
	await initializeLanguage();
};
