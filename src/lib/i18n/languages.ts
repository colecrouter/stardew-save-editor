// Wuchale and the language menu share the list of reviewed UI languages.
// The extractor can discover additional game languages independently.
export const languages = ["en", "fr"] as const;
export type EditorLocale = (typeof languages)[number];
