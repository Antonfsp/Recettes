# Recettes — Product Specification

## Problem Statement

A chef needs a dependable, easy-to-use way to keep recipes organized and searchable, plan menus for events, and calculate the ingredient quantities needed for different guest counts. The app must work offline on the chef’s computer and be deliverable to a nontechnical person through an easy installer.

## Solution

Build a lightweight desktop recipe and event-planning app for Linux, Windows, and macOS. The chef can maintain a searchable recipe library, compose events from ordered courses and recipes, and see scaled recipe quantities and aggregated event ingredient requirements. The interface supports English and French, light and dark themes, printable PDFs, and simple full-library backup and restore.

## User Stories

1. As a chef, I want to create and edit Recipes, so that my Recipe library reflects the food I prepare.
2. As a chef, I want each Recipe to have a required title and positive whole-number yield, optional description, ingredient lines, ordered preparation steps, optional preparation and cooking times, and tags, so that I can record the information I need as the Recipe develops.
3. As a chef, I want to author each recipe in the language I choose, so that the recipe content feels natural to me without maintaining duplicate translations.
4. As a chef, I want to add recipe ingredients by selecting an existing catalog ingredient or explicitly creating a new one, so that the same ingredient can be recognized across recipes.
5. As a chef, I want to manage catalog ingredients in a simple view as well as create them inline, so that I can keep ingredient names accurate without interrupting recipe entry.
6. As a chef, I want to rename a catalog ingredient once and have its name update in linked recipes and events, so that shared ingredient information stays consistent.
7. As a chef, I want to archive ingredients that are still referenced and permanently delete them only when unused, so that existing recipes and events do not lose ingredient data.
8. As a chef, I want to archive recipes while preserving their use in existing events and preventing deletion while they are referenced, so that event plans remain usable.
9. As a chef, I want archived recipes and ingredients to be omitted from normal catalog search, so that my active choices remain uncluttered.
10. As a chef, I want one forgiving, case-insensitive partial search across recipe titles, ingredient names, and tags, where any query term can match, so that I can find recipes without remembering their exact wording.
11. As a chef, I want to use free-form tags, so that I can organize recipes according to my own categories and terminology.
12. As a chef, I want to create a named Event with a positive whole-number default guest count, so that I can plan a gathering.
13. As a chef, I want to create named Meal services within an Event, each with its own Courses and Recipe entries, so that a multi-day gathering can include separate meals.
14. As a chef, I want to create, name, and reorder Courses within a Meal service, so that each meal menu reflects the service I intend to provide.
15. As a chef, I want a Meal service to inherit the Event guest count or have its own positive whole-number override, so that meals with different attendance can be planned accurately.
16. As a chef, I want to place the same recipe in multiple courses as separate entries, so that each occurrence can use the appropriate course guest count.
17. As a chef, I want each Recipe’s ingredients scaled from its yield to its effective guest count, so that I can prepare the intended number of servings.
18. As a chef, I want to enter ingredient amounts as decimals and have calculations and event totals retain exact values while displayed quantities are rounded to at most two decimal places, so that the app stays readable without changing the underlying amounts.
19. As a chef, I want event requirements to aggregate repeated ingredients across recipe entries, so that I can see the total amount needed for the event.
20. As a chef, I want compatible metric units to convert within the same measurement dimension, such as grams to kilograms and millilitres to litres, so that equivalent amounts can be totaled.
21. As a chef, I want mass and volume to remain separate and count units to combine only when they share a built-in identity or matching custom label, so that the app does not make unsupported conversions.
22. As a chef, I want free-text qualitative amounts such as “to taste,” “as needed,” or “for garnish” preserved per Recipe entry and excluded from scaling/totals, so that they are not treated as measurable quantities.
23. As a chef, I want edits to a recipe to update every event that uses it, including past-dated events, so that event entries always reflect the current recipe.
24. As a chef, I want events to remain planning documents rather than frozen records of what was served, so that I understand that later recipe changes can alter past-dated event views.
25. As a chef, I want to view an event’s aggregated ingredient requirements as a read-only shopping list, so that I can see what to buy without changing recipe-derived quantities.
26. As a chef, I want to print or export an event menu and its aggregated ingredient requirements as a PDF, so that I can use them outside the app.
27. As a chef, I want to export an individual recipe as a printable PDF at its normal yield, so that I can share or print it.
28. As a chef, I want to export a recipe from an event with its event-scaled quantities and guest count, so that I can cook from the planned event quantities.
29. As a chef, I want the app interface available in English and French, so that I can use it in either language.
30. As a chef, I want the app to choose its initial interface language from the operating system and let me override it in settings, so that the app starts in a sensible language without taking away my choice.
31. As a chef, I want the app to follow the operating system’s light or dark theme by default and let me override it in settings, so that I can use the appearance I prefer.
32. As a chef, I want an elegant modern interface that is minimal and nearly monochrome with restrained color accents, so that the app feels focused and polished.
33. As a chef, I want my recipe library and event plans available without an internet connection or account, so that I can use the app locally and privately.
34. As a chef, I want to create a single portable backup of my library and restore it through normal file dialogs, so that I can protect or move my data without handling database files.
35. As a chef, I want restoring a backup to replace current app data only after clear confirmation, so that I do not accidentally overwrite my library.
36. As a chef, I want to initiate backups manually and keep them outside the app when needed, so that I control where copies are stored.
37. As a chef, I want to enter recipes manually, so that I can build a reliable library without depending on external recipe websites or import formats.
38. As a chef, I want a direct-download installer for the operating system I use, so that I can install the app without command-line steps or an app-store account.
39. As a chef, I want to install new releases manually, so that updates do not happen unexpectedly in the background.
40. As a chef, I want the app to open on my Recipe library and keep Recipes and Events as primary navigation areas, so that I can quickly find recipes or plan an event.
41. As a chef, I want Events presented by their service-derived date range, with undated Events separated, so that I can browse plans without a calendar view.
42. As a chef, I want to delete an Event and its Meal services after confirmation without deleting its linked Recipes or Ingredients, so that I can remove a plan I no longer need while preserving my library.
43. As a chef, I want to save an Event before its menu is complete, so that I can begin planning and add Courses and Recipes later.
44. As a chef, I want an Event PDF grouped by Meal service with each service’s ingredient subtotal and the combined Event total, so that I can print a complete multi-day overview.
45. As a chef, I want detailed cooking steps in separate event-scaled Recipe PDFs with Event/service/Course context and the effective guest count, so that each Recipe remains usable in the kitchen.
46. As a chef, I want PDF headings and labels in my selected app language while preserving each Recipe’s authored text, so that the output remains usable without silently translating recipe content.
47. As a chef, I want an Archived view with a Restore action for Recipes and Ingredients, so that I can bring an item back into normal use when needed.
48. As a chef, I want permanent deletion available only for unreferenced archived items, so that existing Recipes and Events retain valid links.
49. As a chef, I want the app to default to English when my operating system uses an unsupported language, so that I can start using the app without an extra setup step.
50. As a chef, I want the Recipe library sorted alphabetically and search results ranked by title, ingredient, then tag matches, so that the most relevant recipe is easy to find.
51. As a chef, I want upcoming Events shown nearest-first by start date, past-dated Events newest-first, and undated Events separately, so that I can focus on upcoming plans without losing access to older ones.
52. As a chef, I want common count-unit choices and the ability to enter custom count-unit labels, so that I can describe quantities such as cloves, cans, or bunches.
53. As a chef, I want to save a Recipe once it has its required title and yield and fill in ingredients and steps later, so that I can build my library gradually.
54. As a chef, I want a Recipe to be selectable for an Event only after it has a positive whole-number yield, so that the app can calculate reliable event quantities.
55. As a chef, I want built-in count units to have one identity with English and French labels, so that Recipes in both languages can aggregate the same unit correctly.
56. As a chef, I want incomplete Recipes to stay searchable and editable with a clear indicator, so that I can finish them later without confusing them with Event-ready Recipes.
57. As a chef, I want an Event recipe entry to inherit its Course guest count or have its own positive whole-number override, so that individual Recipes can serve a different number of guests from the rest of the Course.
58. As a chef, I want to be prevented from saving a Recipe without a positive yield, so that every saved Recipe stays scalable and usable in live Event plans.
59. As a chef, I want a concise bilingual welcome/empty state that explains local-only storage and manual backups, so that I understand how to get started and protect my Recipes.
60. As a chef, I want to reorder Recipe entries within each Course, so that the Event menu and PDF follow my intended presentation order.
61. As a chef, I want to reorder ingredient lines within a Recipe and preserve that order in its PDF, so that ingredients are presented in the sequence I prefer.
62. As a chef using Linux Mint 22.3 on amd64, I want a downloadable Debian package, so that I can install the first Linux release on my system.
63. As a chef, I want the Event date range derived from the earliest and latest dated Meal services, so that I do not have to enter the same dates twice.
64. As a chef, I want dated Meal services listed by date and time, with undated services last and manually reorderable, so that a multi-day menu follows its schedule.
65. As a chef, I want to save a named Meal service before it has any Courses, so that I can plan the schedule before the menu is complete.
66. As a chef, I want to save a named Course before it has any Recipe entries, so that I can outline a menu before choosing Recipes.
67. As a chef, I want to export an incomplete Event plan as a PDF showing its existing structure and empty ingredient requirements, so that I can print a planning outline before choosing Recipes.
68. As a chef, I want aggregated metric totals displayed in a suitable standard unit, so that quantities remain easy to read when Recipes use g/kg or ml/L.
69. As a chef, I want to manage a reusable Unit catalog of count units and qualitative amount presets, so that I can create, rename, archive, restore, and permanently delete the labels I actually use.
70. As a chef, I want the seven built-in count units seeded into the catalog and fixed metric units kept editable-free, so that common choices are ready while g, kg, ml, and L stay reliable.
71. As a chef, I want to give each Ingredient an optional default amount of a count unit, a qualitative amount preset, or none, so that adding it to a Recipe is quicker while the line remains authoritative.
72. As a chef, I want to create a unit or qualitative amount inline from the Recipe line picker, so that I can keep working without leaving the Recipe.
73. As a chef, I want to export an Event’s Recipes as a compact A4 handout sheet scaled to one fixed serving count, so that I can hand printed copies to Event participants.
74. As a chef, I want required fields marked and incomplete items clearly tagged, so that I know exactly what to fill in before I can save a Recipe or Event.

## Implementation Decisions

- The app is for one chef’s personal use. It has no accounts, collaboration, cloud dependency, or automatic cloud sync.
- Use `Recettes` as the working app name.
- Support Linux, Windows, and macOS, with Linux as the first development priority. The first guaranteed Linux target is Linux Mint 22.3 amd64, distributed as a Debian package; broader Linux distro/package coverage can follow.
- Use Tauri with a Rust backend and a React/TypeScript user interface.
- Keep recipe scaling, unit-aware aggregation, persistence, and backup/restore behavior in the Rust application layer. The UI presents these behaviors through Tauri commands.
- Store the local library in an embedded SQLite database. The chef interacts with it through the app’s library and backup/restore flows, not by opening database files.
- A Recipe requires a title and a positive whole-number serving yield before it can be saved; description, ingredient lines, ordered preparation steps, preparation/cooking times, and free-form tags are optional. A Recipe with no yield is Incomplete: it remains searchable and editable with a clear Incomplete indicator, but saving is blocked until a yield is entered. A Recipe with a yield is eligible for an Event or recipe PDF even when it has no ingredient lines. Each Recipe’s content is authored in one language.
- Recipe ingredient lines refer to shared ingredient identities. An ingredient has one entered name; the application interface is bilingual, but ingredient and recipe content is not automatically translated. New ingredients require explicit creation; similar names are not automatically merged.
- Support metric mass and volume units, common and custom named count units, and free-text qualitative amounts such as “to taste,” “as needed,” or “for garnish.” Convert only compatible units within a dimension: g/kg and ml/L. Do not convert mass to volume. Built-in count units share identities across their English/French labels; custom count units combine only when their normalized labels are identical. Preserve qualitative amounts per Recipe entry; do not scale or total them.
- Fixed metric units remain system units: g, kg, ml, and L are always available and cannot be created, renamed, archived, or deleted. The seven built-in count units are seeded into the Unit catalog as ordinary entries so they can be archived or deleted while retaining their bilingual presentation labels; built-in units cannot be renamed. The Unit catalog and Qualitative amount presets are separate collections, each with a stable identity, an authored label, and an archived flag. User-created labels are used unchanged in both interface languages. Labels are trimmed, non-empty, unique case-insensitively within their collection, and count-unit labels cannot collide with fixed metric labels.
- On initialization, distinct custom count labels already present on Ingredient lines are adopted into the Unit catalog idempotently; existing qualitative text is not adopted and no presets are seeded. Renaming a count unit updates the catalog entry and, in one transaction, every Ingredient line and numeric Ingredient default that uses it. Renaming a qualitative amount preset updates the catalog entry and Ingredient defaults that reference it but does not rewrite existing line text because presets act as templates.
- An Ingredient may carry one optional default amount: a count Unit, a Qualitative amount preset, or none; the two references cannot both be set. The default prefills an Ingredient line when the Ingredient is added to a Recipe, but changing a line never writes back to the default. Aggregation, scaling, shopping totals, and PDFs use the line values only. Archived units and presets disappear from general selection yet still prefill for an Ingredient whose default references them and are marked as archived.
- The Ingredients area is presented as “Ingredients & Units” with separate Ingredients and Units tabs. The Units tab groups count units and qualitative amounts with their own add actions. The Recipe line picker lists active count units and qualitative amount presets plus “New unit…” and “New qualitative amount…” actions that create and immediately select a catalog entry. The Archived view includes archived units and qualitative amount presets with Restore and permanent-delete actions. Permanent deletion is allowed only for an archived entry with no line or Ingredient-default references.
- Display aggregated mass in g below 1,000 g and kg at/above 1,000 g; display volume in ml below 1,000 ml and L at/above 1,000 ml, choosing the unit from the rounded display amount so a value never reads `1000 g` or `1000 ml`. Keep calculations exact; for Event-scaled output, round the exact amount before selecting the display unit.
- Ingredient lines have no separate preparation-note field; preparation details belong in the ordered preparation steps.
- Enter numeric ingredient quantities as decimals, not fraction-form text. Store and calculate exact values; event totals sum exact values before display. Outside Event-scaled output, display quantities rounded to at most two decimal places, omit trailing zeros, and use the decimal separator for the selected interface language.
- Round Event-scaled quantities for display only, after exact aggregation. Mass and volume strictly above 20 base units round to the nearest 10 g or 10 ml (half-up); values at or below 20 keep the at-most-two-decimal formatting. Quantities entered in kg or L keep their label and round in 0.01 steps. Numeric count quantities round to the nearest 0.5 (half-up), with any nonzero count floored at 0.5 (zero stays zero). This policy is always on and has no setting. It applies to Event recipe-entry ingredient lines and the Shopping list in Event PDFs, including per-Meal-service subtotals and the Event total; Recipe library/detail and base Recipe PDFs are unchanged.
- An Event requires a name and positive whole-number default guest count. It may contain no Meal services while planning begins. Meal services require a name and can be saved before they have Courses; they have optional date/time and their own Courses. Courses require a name and can be saved before they have Recipe entries. The Event’s date range is derived from the earliest/latest dated services; with no dated services, the Event is undated. A Meal service can inherit the Event guest count or override it with a positive whole number; Courses and Recipe entries may also override the guest count, with the most specific value applying.
- Allow manual ordering of Courses, Recipe entries within a Course, ingredient lines, and preparation steps. Preserve these orders in PDFs; new Recipe entries are appended to their Course.
- Launch on the Recipe library, with Recipes and Events as primary navigation areas. Browse Events in a chronological list, with undated events separated; no calendar view in v1.
- On a new installation, show concise bilingual guidance in the empty library, including actions to add a Recipe or plan an Event and a notice that data is local and backups are manual. Do not seed demo Recipes.
- Allow an Event to be saved with its required name and guest count before its menu is complete. Every Meal service and Course present in a saved Event must have a name; empty structure is allowed. Required fields are marked in the forms, incomplete items carry a visible Incomplete tag, and an incomplete form cannot be saved.
- Allow an Event to be deleted after confirmation. Deleting it removes its Meal services, Courses, and Recipe entries but not linked Recipes or Ingredients.
- Each Event recipe entry links to an Event-eligible Recipe. The same Recipe may appear more than once in an Event as separate entries. Scale each entry by its effective guest count (Recipe-entry override, else Course override, else Meal-service override, else Event guest count) divided by Recipe yield. Calculate and aggregate exact values; round only displayed quantities using the Event display rounding policy above and omit trailing zeros.
- A Recipe cannot be saved without a positive yield, including while an Event references it. Ingredient lines and other optional details may still be removed from a referenced Recipe because Event scaling depends only on its yield.
- Recipe edits propagate automatically to all linked event entries and totals, including past-dated events. Events are planning documents, not historical snapshots; there is no snapshot or refresh operation in v1.
- Archiving removes recipes, ingredients, units, or qualitative amount presets from normal catalog selection while retaining referenced data. Permanent deletion is blocked while referenced. Renaming a shared ingredient updates all linked recipes and events; renaming a count unit updates every line and numeric Ingredient default that uses it.
- Provide an Archived view and Restore action for Recipes, Ingredients, units, and qualitative amount presets. Permanent deletion is available only for archived items with no references.
- New backend commands expose listing, creating, renaming, archiving, restoring, and deleting units and qualitative amount presets. Ingredient read/write contracts carry the optional default amount. Backup and restore include the new catalog data automatically.
- Recipe sheet export: each Event card offers Export Recipe Sheet, disabled when the Event has no Recipe entries. A modal sets one positive whole-number serving count (default 6) and lists the Event’s deduplicated Recipes in first-appearance order, all checked, with inline validation. The A4 portrait PDF follows the active export template and repeats `Event name · X servings · Page Y / Z`; it shows each Recipe’s title, fixed serving count, optional prep/cook times, scaled Ingredient lines, and preparation steps, omitting descriptions, tags, Meal service/Course labels, and the Shopping list. Ingredient lines scale exactly from Recipe yield to the fixed serving count using line values: mass/volume above 20 g/ml round half-up to 10 g/ml (at most two decimals otherwise) and normalize to g/ml below 1,000 and kg/L at or above based on the rounded base amount; counts round half-up to 0.5 with any nonzero floored at 0.5; Qualitative amounts stay verbatim. Up to 6 Recipes per page: 1–3 stack full width (a lone Recipe places Ingredients and steps side by side when they fit), 4–6 use two columns filled down Column 1 first (2+2, 2+3, 3+3), and geometry reflows to the actually placed count when a long Recipe expands. Typography compacts from about 8 pt toward a 7 pt floor, and each Recipe takes only the height it needs so a shorter Recipe leaves room for the others before any type is reduced; a Recipe that still exceeds a full-height column fails with an error naming it.
- Search is a single case-insensitive partial-text search across recipe titles, ingredient names, and tags; a recipe matches when any query term is found in any of those fields.
- Sort the unfiltered Recipe library alphabetically by title. Rank search results by title match, then ingredient match, then tag match, using title as a stable tie-breaker.
- Order dated Meal services by date/time, preserve manual order for ties, and list undated services last with manual reordering within that group. List Events by their derived date-range start, with upcoming Events nearest-first, past-dated Events newest-first, and undated Events separately.
- Shopping lists are not shown in the Events interface. Event PDFs include per-service ingredient subtotals and a combined Event total.
- Recipe PDFs use the base Recipe yield when exported from the library and event-scaled quantities when exported from an Event. An Event PDF groups the ordered menu by Meal service, shows per-service ingredient subtotals and a combined Event total, and omits detailed recipe instructions. Incomplete Events can also be exported; show existing named structure and empty requirements where no Recipe entries exist. Individual event-scaled Recipe PDFs include Event, Meal service, Course, effective guest count, scaled ingredients, and authored instructions.
- Localize PDF headings and labels to the current app language while preserving recipe content in its authored language.
- The interface is English/French. Initial language and theme follow the operating system, with in-app overrides; default to English when the OS language is unsupported.
- Create one portable full-library backup through a normal save dialog. Restore through an open dialog and replace current data only after explicit confirmation. Backups are manual; there is no scheduled or cloud backup.
- Recipes are entered manually. Nutrition, pantry/inventory, cost tracking, website/file import, and collaboration are not included in v1.
- Distribute through direct downloads of OS-specific installers. The first version targets Linux Mint 22.3 amd64 only; add the recipient’s OS in a later release once confirmed, then validate remaining OS installers before claiming full cross-platform support. Updates are installed manually; v1 has no background auto-updater.
- Make the source repository public under the MIT license and publish installer binaries through public GitHub Releases, so the recipient can download without private repository access.
- Build the first Linux release as a `.deb` for Linux Mint 22.3 amd64; defer additional Linux formats/distributions.
- Defer signing/notarization spend until the recipient’s OS is known, then sign/notarize the target Windows/macOS build as required for a safer, easier install.
- Stage delivery: the first version targets Linux Mint 22.3 amd64 only; add the recipient’s OS in a later release once confirmed, then add remaining platform installers. Do not call the product cross-platform until Linux, Windows, and macOS are all supported and smoke-tested.
- Develop in small agentic milestones. The agent handles implementation, tests, and documentation; the user reviews running behavior and approves meaningful product decisions at milestones.

## Testing Decisions

- Test observable behavior through one app-level UI-to-Tauri end-to-end seam backed by a temporary SQLite database.
- Tests should assert user-visible behavior and persisted outcomes, not internal functions, data structures, or implementation details.
- Cover first-run/empty states; blocked incomplete Recipe and Event saves, required-field markers, incomplete indicators, Event/PDF eligibility, and yield validation on referenced Recipes; Recipe search; empty Event, Meal service, and Course creation; serving-based scaling; compatible-unit conversion and separation of incompatible units; built-in count-unit identity across English/French plus custom-unit matching; aggregation across Event and Meal service recipe entries; live propagation of Recipe and Ingredient edits; archive/restore and referenced-delete rules; Event deletion without deleting linked library data; backup/restore replacement behavior; unsupported-locale fallback; and user-visible ordering, PDF contents/context, and PDF language for incomplete Event, base-yield, event-scaled, and event-summary exports.
- Include cases for inherited and overridden Event, Meal service, Course, and Recipe-entry guest counts, repeated Recipe entries, fractional scaled quantities, display-only rounding, localized decimal formatting, aggregate-unit thresholds, normalized custom count-unit matching, and qualitative amounts preserved per entry. Verify Event totals are computed from exact values before display rounding and do not sum qualitative amounts.
- Include cases for built-in unit seeding, adoption of existing custom count labels, non-empty and duplicate validation, reserved metric labels, creating/renaming/archiving/restoring units and presets, rename propagation to lines and Ingredient defaults, archive-while-referenced, permanent-delete-only-when-unused, the three default-amount kinds, default prefill and override, and inline unit/preset creation. Verify fixed metric units are absent from the unit manager and that the “Ingredients & Units” tabs and Archived catalog sections are user-visible.
- Recipe sheet tests should cover the disabled empty-Event button, modal defaults (6 servings, all unique Recipes checked), serving-count and selection validation, the exact export payload, inline export errors, first-appearance deduplication and selective filtering, fixed-serving scaling with rounding and g/ml↔kg/L normalization, Qualitative amounts, Archived items, bilingual labels and decimal commas, built-in and custom count Units, both templates, and page/layout behavior for 1–6, 7–12, and 13+ Recipes including overflow expansion and the named-Recipe failure.
- Search tests should cover case-insensitive partial matches in titles, ingredient names, and tags, the any-query-term matching rule, and the agreed result ranking.
- Event list tests should cover upcoming/past date ordering and the separate undated section.
- The workspace contains no existing application or tests, so there is no prior test pattern to follow. Establish this boundary as the initial integration-test seam.
- Smoke-test the Linux `.deb` installation and launch on Linux Mint 22.3 amd64.
- Smoke-test the Linux Mint `.deb` for the first version. Once the recipient’s OS is confirmed and its installer is built, smoke-test that installer before handoff; validate remaining OS installers before claiming full cross-platform support.

## Out of Scope

- Multiple users, accounts, collaboration, cloud storage, and cloud synchronization.
- Mobile or web versions.
- Automatic recipe translation or bilingual recipe-content maintenance.
- Imperial units, mass-to-volume conversion, and automatic rounding of stored/calculated quantities.
- Managing, creating, renaming, or deleting mass and volume units, and adding new metric or imperial units.
- Translating or automatically pluralizing user-created unit and preset labels.
- Default quantities attached to Ingredients (only an optional default amount/unit is supported).
- Fraction-form quantity entry.
- Separate preparation notes attached to individual ingredient lines.
- Recipe imports from websites or external files.
- Nutrition, inventory/pantry tracking, cost or budget tracking, and editable shopping lists.
- Event snapshots, event history, or a completed/frozen event state.
- Automatic or scheduled backups, background app updates, and app-store distribution.
- Event calendar views and event archiving.
- Exact Windows/macOS installer package formats and broader Linux distro/package coverage; see Further Notes.

## Further Notes

- The project workspace was empty when this spec was prepared; there was no existing glossary, ADR, code, or test suite.
- Delivery is staged: the first version targets Linux Mint 22.3 amd64 via `.deb` only. Add the recipient’s OS in a later release once confirmed; the user expects to know it after the first version. Broader Linux distro/package coverage is deferred. The source repo is public under MIT, with binaries on public GitHub Releases. Defer signing costs until the recipient’s OS is known, then sign/notarize the target Windows/macOS build as required. The recipient’s OS and exact Windows/macOS package formats remain unresolved.
- The user approved one UI-to-Tauri end-to-end test seam with temporary SQLite.
- GitHub Issues in `Antonfsp/Recettes` are the configured project tracker. This file remains a design checkpoint at the project root. The source repository is public under the MIT license and installer binaries are published through public GitHub Releases. Triage-label configuration is omitted because the triage skill is not installed.
