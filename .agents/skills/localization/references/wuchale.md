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

Run `npx wuchale` to extract. Check that each source reference appears only
in its owning feature. Edit `src/lib/i18n/catalogs/<feature>/<locale>.po`,
then run `npx wuchale check`. Preserve interpolation
indices and markup placeholders. Check unexpected omissions against the
source. Only clean obsolete messages after checking every affected reference.
Keep generated modules out of Git.

## Lessons from Inventory

- Use typed identifiers for editor choices. Keep translated captions in a
  reactive map checked with `satisfies Record<Choice, string>`. Use the
  original values for commands, including numeric IDs from native selects.
  Keep English history and diagnostic labels stable while those consumers
  remain untranslated. Check the source literals against their existing
  types where possible.
- Preserve the Effect failure through command wrappers and controllers.
  Identify a rejection by a discriminant and typed parameters. Keep
  `message` for diagnostics and unknown failures. Never dispatch on English
  wording. Format feedback when displayed with the field's `formatError`
  callback. A notification that only accepts text needs formatting when sent.
- Test a language change with a rejection visible. Check that the message
  changes, the same field remains invalid, and correction clears feedback.
  Confirm that unrelated failures with identical wording pass through.
- Check the active page after changing the extraction scope. A secondary
  process can validate a PO file while a dev server still serves an older
  compiled catalog. Verify a fresh build when the two disagree.
- Exercise a language change with a field or search open. Confirm the same
  control remains mounted and still refers to the same saved entity.

## Testing helper modules

Exercise translated functions in the browser, including calls that happen
only after expanding a section or loading a catalog. In the French pilot,
function-only `.svelte.ts` modules passed extraction but threw
`_w_runtime_ is not defined` when called. Putting static captions in a
module-level `$derived` object fixed this for pregnancy and gift labels.
Keep parameterized messages intact and check both languages after the change.
