# a2-pi

A shareable [Pi](https://pi.dev) package containing A2's global extensions and agent skills.

## Install

From GitHub:

```bash
pi install git:github.com/itama8/a2-pi
```

Or from a local checkout:

```bash
git clone https://github.com/itama8/a2-pi.git ~/a2-pi
npm --prefix ~/a2-pi install --omit=dev
pi install ~/a2-pi
```

Restart Pi or run `/reload` after changing resources.

## Optional resource setup

### Tavily web tools

The `web-with-tvly` extension requires the external Tavily CLI and a Tavily account:

1. Sign in at [app.tavily.com](https://app.tavily.com) and copy an API key from the dashboard.
2. Install the CLI:

   ```bash
   curl -fsSL https://cli.tavily.com/install.sh | bash
   ```

3. Authenticate and verify the installation:

   ```bash
   tvly login --api-key tvly-YOUR_API_KEY
   tvly --status
   ```

Instead of storing the key through `tvly login`, you can export it in your shell:

```bash
export TAVILY_API_KEY=tvly-YOUR_API_KEY
```

Do not commit your API key. See the [official Tavily CLI documentation](https://docs.tavily.com/documentation/tavily-cli) for alternative installation and authentication methods.

### Subscription usage footer

The `usage-footer` extension shows Codex subscription usage in the Pi footer. It reads the existing `openai-codex` login from `~/.pi/agent/auth.json`.

The extension shows OpenCode Go usage only when an active model uses the `opencode-go` provider. OpenCode Go has no public usage API. The extension reads the authenticated dashboard.

Set these environment variables to enable OpenCode Go usage:

```bash
export OPENCODE_GO_WORKSPACE_ID='…'
export OPENCODE_GO_AUTH_COOKIE='…'
```

Or create `~/.config/pi-usage-footer/opencode-go.json` with permissions `600`:

```json
{ "workspaceId": "…", "authCookie": "…" }
```

The extension sends the cookie only to `opencode.ai`. Do not commit it. Use `/usage-refresh` to refresh the footer. Use `/usage-help` to show this setup in Pi.

### Saved reflection sessions

The `flag-reflection-candidate` skill writes reflection candidates to `~/.pi/saved-sessions/`. The directory is created automatically the first time the skill saves a session.

## Extensions

- `explore-mode` — read-only exploration mode (`/explore`)
- `files` — inspect files touched in the current branch (`/files`)
- `omarchy-system-theme` — use Pi's dark theme
- `plan-mode` — planning workflow (`/plan`, `/todos`, `--plan`)
- `prompt-editor` — switch editor/model modes (`/mode`)
- `usage-footer` — show Codex and active OpenCode Go subscription usage in the footer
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

Some resources require external CLIs, environment variables, or machine-specific setup; read each `SKILL.md` or extension README before use.

## Development

Install dependencies once, then register the checkout as a local Pi package:

```bash
npm --prefix ~/a2-pi install --omit=dev
pi install ~/a2-pi
```

Pi reads the checkout in place, so edits take effect after `/reload`. Generated `yeeet-suite` state is intentionally gitignored to prevent saved prompts and local paths from being published.

## Provenance

This collection includes resources from several upstream projects. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) before redistributing it.
