# Unit catalog identity, rename propagation, archive semantics, and presets as templates

## Status

Accepted.

## Context

Chefs could only choose from a fixed set of count units, and every Ingredient line started with an empty unit selection. Common count units and reusable qualitative phrases could not be curated, renamed, or removed, and a custom count label typed on one line was not reusable elsewhere. Ingredients also had no way to carry a preferred default amount.

The app already stores an Ingredient line's `unit_kind` and `unit_value` directly, keeps exact quantities, and treats qualitative amounts as free text per line. Existing data must keep working without migrating line values.

## Decision

- Count units and qualitative amount presets are separate catalog collections. Each entry has a stable numeric identity, one authored label, a built-in flag (units only), and an archived flag. Labels are trimmed, non-empty, unique case-insensitively within their collection, and count-unit labels cannot collide with the fixed metric labels `g`, `kg`, `ml`, and `L`.
- The seven built-in count units are seeded as ordinary catalog entries so they can be archived or deleted, but they cannot be renamed. Fixed metric units remain system units and never enter the catalog manager.
- On first initialization, distinct custom count labels already present on Ingredient lines are adopted into the Unit catalog idempotently. Existing qualitative text is not adopted and no qualitative presets are seeded.
- Recipe lines continue to store their existing `unit_kind` and `unit_value`. Renaming a count unit updates its catalog entry and, in one transaction, every matching custom count line plus every numeric Ingredient default that references the entry. Renaming a qualitative amount preset updates the catalog entry and Ingredient defaults that reference it but never rewrites authored line text, because presets act as templates.
- An Ingredient may reference at most one default amount: a count Unit, a Qualitative amount preset, or none. Defaults prefill a line when the Ingredient is added to a Recipe but never constrain the line, and changing a line never writes back to the default.
- Archiving hides an entry from general selection but is allowed while lines or Ingredient defaults reference it. An archived default still prefills and is marked as archived. Permanent deletion is allowed only for an archived entry with no line or default references. Restore returns the entry to general selection.

## Consequences

- Existing Recipes, Events, shopping lists, and PDFs keep working, and stored quantities and unit values are unchanged.
- Aggregation, scaling, display rounding, and shopping-list logic continue to use line values only; Ingredient defaults have no effect except through the line.
- Backup and restore include the catalog tables automatically.
- User-created labels are intentionally untranslated and not automatically pluralized; only built-in count units keep bilingual presentation.
