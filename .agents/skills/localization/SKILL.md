---
name: localization
description: Translate and review Stardew Save Editor features, resolve ambiguous Wuchale messages, and validate localized interactions.
---

Work through one interaction at a time. Read [feature organization](references/architecture.md), [Wuchale conventions](references/wuchale.md)
and the guide for the target language, currently [French](references/languages/french.md).

## Translate

1. Trace each message to its component and callers. Identify who sees it, the
   action or state it describes, and what each placeholder represents. Include
   accessible names, validation, empty states, and feedback after the action.
2. Check all references to shared messages before reusing a translation. Split
   context when meaning, grammatical role, or agreement differs. Inspect the
   running interaction when the source leaves room for doubt.
3. Check the game's localized resources for established terms. Record recurring
   editorial decisions in the language guide. Keep save IDs, mod values,
   filenames, and player names intact.
4. Keep dynamic labels and failures structured until display. Follow the
   typed choices and failure handling in the Wuchale guide.
5. Translate complete messages. Give the translator control of order, number,
   agreement, and punctuation. Fix fragile source fragments before translating.

For wiki-derived titles and descriptions, follow the [editorial content guidance](references/architecture.md#editorial-content). Keep each entry brief and recognizable.

## Review

Reconstruct the intended behavior from the control and its handler before
reading the translation. Compare the translated meaning, especially what is
removed, overwritten, or recoverable. Report concrete mismatches with source
locations and proposed wording.

Check extraction and placeholders, then run the behavior-specific checks in
AGENTS.md. Exercise switching languages with edits open, narrow and wide
layouts, keyboard labels, empty results, and representative counts. Report
what was exercised and unresolved cases. Reserve native-reviewed status for
wording reviewed by a fluent human.

## Page conversion checklist

Give each agent ownership of an interaction from the page through its saved
effects. Include these checks in the assignment and report any gaps at handoff.

- Cover navigation, headings, controls, tooltips, keyboard and accessible names,
  counts, filters, search, loading, empty, disabled and confirmation states.
- Trace dynamic game names, custom text and missing resources. Keep IDs stable
  across language changes. Check search and selection with an open draft.
- Exercise validation, rejected edits, correction, success notices and unrelated
  failures. Preserve technical diagnostics and localize known causes at display.
- Follow every write path, including batches and legacy commands. Capture typed
  display facts at commit time. Check Edit history headings, expanded operations,
  explicit group labels, Undo and Redo notices in both languages.
- Check Review separately against the original and final saves. Translate group
  titles, row captions, context, and before/after values for additions, edits and
  removals. Verify that later renames, moves or history eviction cannot rewrite
  earlier entries. Restoring a value clears its net difference but retains history.
- Add regression tests with a live language switch, preserve undo boundaries and
  saved values, and report validation and remaining English surfaces. Mark
  inapplicable items explicitly for read-only pages.

For parallel work, assign one integrator to shared schemas, presentation dispatch,
catalog extraction, translation conflicts, full validation and the signed commit.
Each feature owner supplies translations with context, tests and the shared
integration requirements. Avoid concurrent writes to the shared PO files.

For delegated conversions, start each feature owner with a fresh context
(`fork_turns: "none"` where available). Include the target language, owned
files, this checklist, shared interfaces, and where to return translations.
Ask for a short handoff covering tests, integration needs and remaining gaps.
