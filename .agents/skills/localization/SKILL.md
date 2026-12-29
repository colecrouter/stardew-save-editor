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
