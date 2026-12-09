# Recipe Planning

This context covers recipes, ingredients, and event menus used by a chef to plan food preparation.

## Recipes and events

**Recipe**:
A chef’s named cooking record, with its ingredient lines, serving yield, and preparation steps as they are entered.
_Avoid_: dish, entry (when referring to the reusable library item)

**Incomplete Recipe**:
A Recipe that does not yet have both a positive whole-number yield and at least one ingredient line, so it is not yet eligible for an Event.
_Avoid_: draft (unless a distinct draft state is later introduced)

**Recipe duplicate**:
An independent Recipe created by copying another Recipe’s content under a new title; it shares Ingredient identities but has no ongoing link to the original.
_Avoid_: variant, clone (unless a linked-variant model is introduced)

**Recipe yield**:
The positive whole number of servings represented by a recipe’s ingredient quantities.
_Avoid_: portions (unless the recipe explicitly defines a serving)

**Event**:
A named gathering with a default guest count and planned Meal services; its optional date range is derived from the services’ dates.
_Avoid_: service (unless the chef explicitly uses that term)

**Meal service**:
A named meal occasion within an Event, with optional date/time and its own Courses and Recipe entries.
_Avoid_: course (when referring to the meal occasion)

**Event date range**:
The span from the earliest to the latest dated Meal service; an Event with no dated services has no date range.
_Avoid_: manually entered Event dates

**Course**:
An ordered, named menu section within a Meal service that may contain Recipe entries.
_Avoid_: event recipe

**Event recipe entry**:
One occurrence of a Recipe placed in a Course; it uses the most specific guest count available from the Event, Meal service, Course, or entry.
_Avoid_: recipe snapshot

**Event guest count**:
The positive whole-number default number of guests for an Event.
_Avoid_: event yield

**Meal-service guest count**:
The positive whole-number guest count for a Meal service; it inherits the Event guest count unless explicitly overridden.
_Avoid_: service yield

**Recipe-entry guest count**:
The positive whole number of servings used to scale one Event recipe entry; it inherits the Course guest count unless explicitly overridden.
_Avoid_: per-recipe yield

**Course guest count**:
The positive whole number of servings used by Recipe entries in a Course unless an entry overrides it; it inherits the Meal-service guest count unless explicitly overridden.
_Avoid_: course yield

## Ingredients

**Ingredient**:
A shared catalog identity selected by recipe ingredient lines so the same item can be found and totaled across recipes.
_Avoid_: ingredient text (when referring to the shared identity)

**Ingredient catalog**:
The chef’s collection of shared ingredients used by recipes.
_Avoid_: pantry, inventory

**Archived item**:
A Recipe or Ingredient removed from normal selection but retained while it is referenced and available to restore.
_Avoid_: deleted item

**Ingredient line**:
An ingredient and its numeric quantity (with an optional unit) or qualitative amount within a recipe.
_Avoid_: ingredient (when referring to the recipe-specific quantity)

**Qualitative amount**:
A free-text non-numeric amount such as “to taste,” “as needed,” or “for garnish,” preserved per Recipe entry and excluded from scaling and numeric totals.
_Avoid_: zero quantity

## Units

**Unit**:
A named measurement label for a numeric **Ingredient line** quantity, such as `g`, `kg`, `clove`, or a chef-created count label.
_Avoid_: amount, measure, qualitative unit

**Unit kind**:
The dimension a **Unit** measures: mass, volume, or count.
_Avoid_: category, type

**Unit origin**:
Whether a count **Unit** is built in or created by the chef. Built-in count units keep bilingual labels and cannot be renamed.
_Avoid_: unit kind, unit type

**Unit catalog**:
The chef’s collection of selectable count **Units**, including the built-in count units and any the chef adds.
_Avoid_: unit list, custom units

**Qualitative amount preset**:
A reusable **Qualitative amount**, such as “to taste” or “for garnish,” that the chef can select instead of entering a numeric amount.
_Avoid_: qualitative unit, unitless amount

**Ingredient default amount**:
The **Unit** or **Qualitative amount preset** preselected when an **Ingredient** is added to a Recipe; it can be overridden on each **Ingredient line** and does not constrain the amount actually used.
_Avoid_: fixed amount, ingredient amount

## Planning output

**Shopping list**:
The read-only event view of aggregated ingredient requirements.
_Avoid_: inventory list

**Recipe sheet**:
A printable A4 handout of an Event’s Recipes, each scaled to one fixed serving count and listed once in first-appearance order.
_Avoid_: menu, cookbook (when referring to the participant handout)
