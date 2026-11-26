# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- Create an issue with `gh issue create --title "..." --body "..."`.
- Read with `gh issue view <number> --json number,title,body,labels,comments`.
- List with `gh issue list --state open`, adding label/state filters as needed.
- Use GitHub native sub-issues and issue dependencies when available; otherwise record parent/blocker references in the issue body.
- Apply/remove labels with `gh issue edit <number> --add-label/--remove-label`; close issues with `gh issue close`.

Infer the repository from `git remote -v`; `gh` does this automatically in the clone. File issues only in `Antonfsp/Recettes`.

## Pull requests as a request surface

**PRs as a request surface: no.** External PRs are not treated as feature requests.

## When a skill says “publish to the issue tracker”

Create a GitHub issue in `Antonfsp/Recettes`.

## When a skill says “fetch the relevant ticket”

Read the referenced GitHub issue with `gh issue view <number>`.

## Wayfinding operations

- Map: a single issue labelled `wayfinder:map`, holding Notes / Decisions-so-far / Fog.
- Child ticket: a GitHub sub-issue linked to the map; use `wayfinder:<type>` labels (`research`/`prototype`/`grilling`/`task`). If sub-issues are unavailable, add it to the map task list and put `Part of #<map>` at the top.
- Blocking: use native GitHub issue dependencies; fall back to a `Blocked by: #<n>` line if unavailable.
- Frontier: inspect open child issues, excluding assigned or blocked issues; the first in map order wins.
- Claim: assign the issue to `@me` before work.
- Resolve: comment with the answer, close the issue, then append a context pointer to the map’s Decisions-so-far.
