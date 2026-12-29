# Feature ownership

Leave ordinary copy in Svelte components. Put dynamic captions, field options
and error descriptions under the owning feature’s i18n directory. Split
modules by responsibility as the feature grows. Wuchale extracts the
.svelte.ts modules automatically. Opt in presentation components separately.

Never share a message solely because its English spelling matches. Check each
caller and use distinct contexts for independent meanings. Preserve player text,
game identifiers and typed command parameters.

Keep one PO catalog per language. Revisit partitioning after several features
using measured download size, loading costs and translator feedback. Record
language-specific decisions in languages/ without duplicating the catalog.
