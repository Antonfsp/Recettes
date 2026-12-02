# Recettes

Recettes is a local-first desktop app for organizing recipes and planning event
menus. It is designed for a chef who needs to scale recipes for different guest
counts and see the combined ingredient requirements for an event.

## Product direction

- A searchable recipe library and shared ingredient catalog.
- Events organized into meal services, courses, and recipe entries.
- Recipe scaling and ingredient totals using compatible metric and count units.
- Printable PDFs for recipes, event menus, and shopping lists.
- English and French interface, with local storage and manual backup/restore.

The first release targets Linux Mint 22.3 on amd64, distributed as a Debian
package. Windows, macOS, and broader Linux support are planned for later.

## Install Linux Mint

Download `Recettes_0.1.0_amd64.deb` from the latest GitHub Release. Open the
download in Software Install or double-click it, then choose **Install**.
Updates are manual: download and install a newer release when one is published.

## Development

The current implementation is the Tauri/React app shell: it opens on the Recipe
library, provides English/French first-run guidance and Recipes/Events
navigation, and persists language and appearance preferences in local SQLite.
Recipe and Event creation flows are subsequent milestones.

Install the prerequisites for [Tauri on Linux](https://v2.tauri.app/start/prerequisites/),
then run:

```sh
npm --prefix app install
npm --prefix app run tauri:dev
```

Run the frontend integration tests, typecheck, and production frontend build
with:

```sh
npm --prefix app test
npm --prefix app run build
```

## Project documents

- [Product specification](SPEC.md) — requirements, product decisions, and test
  approach.
- [Domain glossary](GLOSSARY.md) — agreed terms for recipes, events, and
  planning.
- [Agent instructions](AGENTS.md) — project guidance and links to domain docs.
- [Issue tracker guide](docs/agents/issue-tracker.md) — GitHub Issues
  conventions.
- [Domain documentation guide](docs/agents/domain.md) — how to use the glossary
  and architecture decision records.

## Current status

The application is being developed in small milestones based on the product
specification. The current UI-to-Tauri settings contract is covered by
integration tests using temporary SQLite databases.
