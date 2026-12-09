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

The app is distributed for Linux Mint 22.3 on amd64 as a Debian package and for
Windows on x64 as an NSIS installer. macOS and broader Linux support are planned
for later.

## Install Linux Mint

Download `Recettes_0.6.0_amd64.deb` from the latest GitHub Release. Open the
download in Software Install or double-click it, then choose **Install**.
Updates are manual: download and install a newer release when one is published.

## Install Windows

Download `Recettes_0.6.0_x64-setup.exe` from the latest GitHub Release and run
it. The installer is not code-signed, so Windows SmartScreen may ask you to
confirm before it runs. Updates are manual: download and install a newer release
when one is published.

## Development

The application provides a Tauri/React shell with Recipe and Event creation,
archiving, PDF export, local SQLite persistence, and manual library backup and
restore.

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

## Releasing

Releases are built by GitHub Actions for Linux (`.deb`) and Windows (`.exe`)
whenever a `v*` tag is pushed. To publish a release:

1. Bump the version in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and
   `app/package.json`, then refresh the lockfiles with
   `cargo update -p recettes --manifest-path src-tauri/Cargo.toml` and
   `npm --prefix app install`.
2. Update the versioned installer filenames in the install sections above.
3. Commit, tag, and push:

   ```sh
   git commit -am "Prepare 0.6.0 release"
   git push origin main
   git tag v0.6.0
   git push origin v0.6.0
   ```

4. The `Release` workflow builds both platforms, uploads the installers to a
   draft release, and publishes it once both builds succeed.

To rebuild an existing release, run **Actions → Release → Run workflow** and
enter its tag.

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

The implementation is covered by Rust domain tests and frontend integration
tests. The latest Linux and Windows releases are available from the public
GitHub Releases page.
