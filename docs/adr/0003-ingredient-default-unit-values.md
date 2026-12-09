# Ingredient default amounts store unit values

## Status

Accepted. Supersedes the default-amount reference model in ADR 0001.

## Context

An Ingredient’s default amount could only reference a count Unit from the catalog, so the Ingredient form could not offer g, kg, ml, or L even though Recipe lines already support them.

## Decision

- An Ingredient default amount is one of: a Unit value (kind and label), a Qualitative amount preset reference, or none.
- Unit defaults use the same kinds as Ingredient lines: mass, volume, built-in count, and custom count.
- Legacy `default_unit_id` references migrate to the stored unit kind and value on initialization; the legacy column is cleared.
- Renaming a custom count Unit updates Ingredient defaults. Archive state and permanent-deletion reference counts resolve through the Unit catalog for count kinds; metric defaults need no catalog row.

## Consequences

- The Ingredient default picker offers the same units as the Recipe line picker.
- Existing Ingredients keep their default after migration.
- A default never carries a quantity; it only prefills the line’s unit.
