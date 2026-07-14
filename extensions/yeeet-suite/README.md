# yeeet-suite

if you cant think of any use for this, just use
- `/copyeeet` to copy any prompt in the session tree to your clipboard.
- `/yeeet-this` to yeeet those diamonds in the rough to the default yeeet-path. you can map this to your preferred default path later.

sometimes when i am in a flow state, ideas form and get clearer in my head as i am typing. i dont want to stop, but i also feel the anxiety of typing a shit prompt and derailing the model. so i made a /yeeet command to yeeet that prompt somewhere i can find it later or my agent can.

prompts get saved with metadata that points to their original location. pi can find that spot and fetch surrounding context without looking at the whole session, should you wish to bookmark that spot to pick up in another session.

i love using pi in the terminal no matter how good the guis get, i still like the terminal.

there isnt much to this, just start using it and you'll find fun ways.

## Commands
- `/yeeet-this`
  - Built-in command available out of the box.
  - Saves selected user prompt in legacy block format.
  - Uses `yeeet-this` mapping if set; otherwise defaults to `~/.pi/agent/extensions/yeeet-suite/my-yeeeted-prompts.md`.
- `/copyeeet`
  - Copies any prompt in the session tree to clipboard.
- `/yeeet <md-file-path>`
  - Opens **Yeeet-Box** to register or rewrite `/yeeet-<name>` mappings.
  - Supports suffix `this` to map `/yeeet-this`.
  - Pass just `<filename>.md` to create that file in `pwd`.
- `/yeeet-<name>`
  - Opens yeeet-able prompts and lets you pick one.
  - In picker: press `c` to copy selected prompt text to clipboard.
- `/yeeet-map`
  - Opens a map to view all yeeet paths.
  - You can change yeeet command names or paths.
  - `r/Enter` remap path, `n` rename command (except `yeeet-this`), `d` delete mapping.

## Persistence
- Registry file: `registry.json` in this extension folder.
- Dynamic commands are hydrated from registry on startup.

## Yeeet append format (`/yeeet-*`)
- Appends one metadata HTML comment per prompt:
  - `<!-- prompt-XX: sessionId=... entryId=... sourceTimestamp=... -->`
- Followed by blank line and raw prompt text.

## Notes
- Run `/reload` after extension changes.
