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
`wuchale.config.ts`. Wuchale generates each native Svelte loader. The application
registers all loaders before initialization in `language.svelte.ts`. Leave
generated loaders out of source control.
When moving a file between
features, transfer its translations by source and context before cleaning
obsolete entries. Record language-specific decisions in languages/ without
duplicating the catalog.

## Localized game resources

Give each resource a class in a `.svelte.ts` module. Derive its lazy import
from the reactive language reference supplied by the layout's `Resources`.
Register game exports in `localizedInputs` in `tools/resource-inputs.mts`.
Complete tables load only the selected language. Mark an export as an overlay
when English already exists in the save or domain data. Resolve an empty
lookup for English in that case. Keep browser date and number preferences
independent of the selected translation.

Expose the table as a lazy derived promise on the layout's `Resources` instance.
Capture `const resources = getResources()` during component initialization.
Read `$derived(await resources.itemNames)` or the corresponding promise where
the data is displayed. Keep the owner reference instead of destructuring its
promises. History and Review capture the owner once and resolve only the
catalogs needed by each formatter. Read related promises together before
awaiting so they use the same language. Keep locale selection out of Effect commands.

Test a language switch with a selection or draft open. Check that an unavailable
table preserves source labels and that a late response cannot change a newer
selection. Search aliases must still resolve to the original save identifiers.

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
