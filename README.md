# a2-pi

A shareable [Pi](https://pi.dev) package containing A2's global extensions and agent skills.

## Install

From GitHub after this repository is published:

```bash
pi install git:github.com/a2ajinkya/a2-pi
```

Or from a local checkout:

```bash
git clone https://github.com/a2ajinkya/a2-pi.git ~/a2-pi
npm --prefix ~/a2-pi install --omit=dev
pi install ~/a2-pi
```

Restart Pi or run `/reload` after changing resources.

## Extensions

- `explore-mode` — read-only exploration mode (`/explore`)
- `files` — inspect files touched in the current branch (`/files`)
- `omarchy-system-theme` — use Pi's dark theme
- `plan-mode` — planning workflow (`/plan`, `/todos`, `--plan`)
- `prompt-editor` — switch editor/model modes (`/mode`)
- `pi-rewind-hook` — automatic git checkpoints and rewind support
- `skill-interpolation` — expand shell interpolation in skills
- `web-with-tvly` — Tavily-backed `web` tool with live progress UI
- `yeeet-suite` — save and recover useful prompts

## Skills

- `flag-reflection-candidate`
- `frontend-design`
- `liteparse-ingest`
- `obsidian`
- `omarchy`
- `pi-ai`
- `pi-share`
- `session-search`
- `uv`
- `web` (bundled with `web-with-tvly`)
- `writing-great-skills`

Some resources require external CLIs, environment variables, or machine-specific setup; read each `SKILL.md` or extension README before use. In particular, `web-with-tvly` requires `tvly`, and `flag-reflection-candidate` targets `~/Projects/omakase-v2` unless `OMAKASE_PROJECT_ROOT` is set.

## Development

Install dependencies once, then register the checkout as a local Pi package:

```bash
npm --prefix ~/a2-pi install --omit=dev
pi install ~/a2-pi
```

Pi reads the checkout in place, so edits take effect after `/reload`. Generated `yeeet-suite` state is intentionally gitignored to prevent saved prompts and local paths from being published.

## Provenance

This collection includes resources from several upstream projects. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) before redistributing it.
