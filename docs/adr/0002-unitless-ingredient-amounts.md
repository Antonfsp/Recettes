# Unitless numeric Ingredient amounts

## Status

Accepted.

## Context

Every numeric Ingredient line had to carry a Unit, so countable items such as eggs had to borrow an artificial count Unit or be recorded as a qualitative amount. The database schema enforced a Unit for every numeric amount, and shopping aggregation assumed one.

## Decision

- A numeric Ingredient line may have no Unit. Its quantity remains authoritative and scales like any other numeric amount.
- Unitless amounts aggregate separately from every Unit, keyed by Ingredient, and use the numeric-count display rounding when a total is shown.
- The Recipe line Unit picker offers “No unit”, and an Ingredient without a default amount pre-fills no Unit.
- Existing databases are migrated once by rebuilding `recipe_ingredient_lines` to relax the old CHECK constraint; stored lines are copied unchanged.

## Consequences

- Eggs can be entered as “3” with no Unit and still total across Recipes.
- Unitless quantities never convert to or merge with mass, volume, or count Units.
- PDFs and the Recipe detail show the bare quantity.
