import names from "$resources/character-names";

// Birth and rename share the game character keys, which remain case-sensitive.
export const characterNames: ReadonlySet<string> = new Set(names);
