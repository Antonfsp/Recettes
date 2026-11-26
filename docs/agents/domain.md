# Domain Docs

How engineering skills should consume this project’s domain documentation.

## Before exploring, read these

- `GLOSSARY.md` at the project root, or `GLOSSARY-MAP.md` at the root if it exists.
- Relevant decisions in `docs/adr/`.

If these files do not exist, proceed silently. The domain-modeling skill creates them when terms or decisions are resolved.

## File structure

This is a single-context project: one root `GLOSSARY.md` and ADRs in `docs/adr/`.

## Use the glossary’s vocabulary

Use terms as defined in `GLOSSARY.md` for domain concepts. If a needed concept is missing, reconsider the terminology or note the gap for domain modeling.

## Flag ADR conflicts

If work contradicts an existing ADR, surface the conflict explicitly rather than silently overriding it.
