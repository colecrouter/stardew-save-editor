# Explanatory comments and readability

When writing or changing logic, explain each meaningful step's intended outcome in
nearby comments. Include assumptions, representations, branch meanings, and reasons
for choices where relevant. Simple expressions may still need explanation: brevity
of syntax does not establish obviousness of intent.

Write comments so a reader can compare the intended behavior with the implementation
and spot disagreements. Explain what we intend to accomplish rather than merely
translating the expression into English.

Preserve explanatory comments and navigational comments. Update them when behavior
changes. Do not remove them solely because you consider the code self-explanatory.

Before finishing, read the changed code's comments as a narrative: can the owner
recover the purpose and progression without mentally executing every expression?
Then check that the implementation agrees with that narrative.

Match the explanatory density of the supplied examples. Do not require a comment on
every line or invent reasons you cannot establish.

Write Svelte markup with generous line breaks between elements, control-flow blocks,
attributes and content. Let Oxfmt normalize it; do not compact the source into chains
of adjacent elements. Follow CONTRIBUTING.md for tooling and validation.

# Test validation

Choose local validation by the behavior the change can affect. CI runs comprehensive
validation on pull requests.

| Change                                            | Required local validation                                 |
| ------------------------------------------------- | --------------------------------------------------------- |
| Documentation or comments                         | Relevant formatting checks                                |
| Formatting configuration                          | Formatting check                                          |
| Lint rules                                        | Relevant lint checks                                      |
| TypeScript configuration                          | Relevant type checks                                      |
| CI configuration                                  | Workflow validation and affected commands where practical |
| CSS or visual styling                             | Relevant component tests or visual verification           |
| Isolated component behavior                       | Affected component tests                                  |
| Feature-specific domain logic                     | Affected domain and component tests                       |
| Individual tests                                  | Changed test files                                        |
| Shared test helpers                               | Representative consumers and affected suites              |
| Shared editor behavior, including shared controls | Full suite before handoff                                 |
| Import/export, serialization, history, or routing | Full suite before handoff                                 |
| Test runner or global setup                       | Full suite before handoff                                 |

Run focused tests during development. Reuse passing results when subsequent edits
cannot affect them. Run the full suite once at the end when the table calls for it.
Documentation, formatting and unrelated lint fixes do not invalidate passing
tests. Report the commands, results and why their scope fits the change. Avoid
adding unrelated checks as requirements.

- File: `vp test tests/editor/farm.test.ts`
- Related files: `vp test tests/editor/farm`
- Case: `vp test tests/editor/farm.test.ts -t "invalid farm"`
- Domain: `vp test --project node`
- Components: `vpr test:browser`
- Static checks: `vpr check`

Use fresh synthetic documents for domain, model and component arrangements.
Use focused XML for codec semantics and the public save for real-world
compatibility or preservation that requires its data. Exercise serialization
when XML representation or preservation is part of the guarantee. See
[fixture examples and coverage ownership](tests/README.md). Running comprehensive
validation does not require writing an integration test for every feature.

Use a pull request for changes to `main` and wait for required checks and review
before merging. Follow CI after pushing a fix, resolve failures in scope, and
report outstanding checks or blockers before handoff.

# Internationalization

Use the repository localization skill when adding, translating, or reviewing
user-facing messages. Write complete messages and preserve translator comments.
Give identical source text distinct contexts when its meaning or grammatical
role changes. Keep translated presentation separate from game identifiers,
save values, and player-provided text.
