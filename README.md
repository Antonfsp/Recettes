# Recettes

Recettes is a planned, local-first desktop app for organizing recipes and
planning event menus. It is designed for a chef who needs to scale recipes for
different guest counts and see the combined ingredient requirements for an
event.

## Planned features

- A searchable recipe library and shared ingredient catalog.
- Events organized into meal services, courses, and recipe entries.
- Recipe scaling and ingredient totals using compatible metric and count units.
- Printable PDFs for recipes, event menus, and shopping lists.
- English and French interface, with local storage and manual backup/restore.

The product specification currently targets Linux Mint 22.3 on amd64 for the
first release, distributed as a Debian package. Windows, macOS, and broader
Linux support are planned for later. The application has not yet been
implemented in this workspace.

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

This repository currently contains project documentation only; there is no
application code or test suite yet. The initial implementation and its tests
will be developed in small milestones based on the specification.
