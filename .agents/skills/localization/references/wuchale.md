# Wuchale

Check the extraction scope in wuchale.config.ts. Keep extraction at the
presentation boundary. Review script literals for event names, lookup keys,
and serialized values. Exclude non-display literals with @wc-ignore where needed.

For ambiguous messages, add context at the source and check the resulting
msgctxt in both catalogs. Use a stable description of meaning reused across
components. For example, these two senses need separate entries.

```svelte
<!-- @wc-context: Slot state -->
<span>Empty</span>

<!-- @wc-context: Empty a container -->
<button>Empty</button>
```

Run `npx wuchale` to extract, inspect the diff under src/lib/i18n/catalogs,
edit the target PO file, then run `npx wuchale check`. Preserve interpolation
indices and markup placeholders. Check unexpected omissions against the
source. Only clean obsolete messages after checking every affected reference.
Keep generated modules out of Git.

## Lessons from Inventory

- Verify both sides of a lookup. Wuchale can extract a quoted object key or
  switch case along with the displayed value. For plain domain errors, leave
  the case literal in English with `case /* @wc-ignore */ "…":` and translate
  the return value. Test the original input in the target language.
- Check the active page after changing the extraction scope. A secondary
  process can validate a PO file while a dev server still serves an older
  compiled catalog. Verify a fresh build when the two disagree.
- Exercise a language change with a field or search open. Confirm the same
  control remains mounted and still refers to the same saved entity.
