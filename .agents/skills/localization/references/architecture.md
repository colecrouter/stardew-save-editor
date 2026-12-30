# Feature ownership

Leave ordinary copy in Svelte components. Put dynamic captions, field options
and error descriptions under the owning feature’s i18n directory. Split
modules by responsibility as the feature grows. Wuchale extracts the
.svelte.ts modules automatically. Opt in presentation components separately.

Never share a message solely because its English spelling matches. Check each
caller and use distinct contexts for independent meanings. Preserve player text,
game identifiers and typed command parameters.

Each feature owns its PO files under `src/lib/i18n/catalogs/<feature>/`.
Keep its UI, history, diagnostics and Review formatters together. Shared UI
owns the messages it renders in `shared/`. Do not move matching English
messages to shared code to deduplicate translations. Even within a feature,
default to distinct contexts for independent controls or grammatical roles.

When adding a feature, register its presentation files under one owner in
`wuchale.config.ts`. Add `<feature>.loader.svelte.ts` beside the other loader
entry points, re-exporting the shared runtime. When moving a file between
features, transfer its translations by source and context before cleaning
obsolete entries. Record language-specific decisions in languages/ without
duplicating the catalog.

## Editorial content

Use the game's extracted names for vanilla IDs. Preserve unknown IDs and custom
names. Wiki venues can distinguish rooms or homes that share a game map. Match
a venue to a game key only when it conveys the same information.

Keep editorial translations beside the source dataset, keyed by stable IDs.
For Events, translate the compact title and summary in `events/translations/fr.json`.
Keep the scene recognizable at a glance. Preserve heart counts, prerequisites
and distinctions between parts. Avoid adding spoilers or walkthrough steps.
Keep an empty source summary empty. Consult the localized game and community
wiki for terminology. Preserve source attribution and identify adaptations.

After reading the English source and reviewing the translation, update that
entry's `sourceHash` with the lowercase SHA-256 hex digest of the UTF-8 bytes
of `JSON.stringify([event.name, event.description])`. Never refresh hashes
in bulk to clear a failing check. Run `vp test tests/editor/event-translations.test.ts`
and test search in both languages with the same event selected.
