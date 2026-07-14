---
name: flag-reflection-candidate
description: Deterministically flag the current session for reflection by saving a candidate JSON under the configured Omakase project's reflections/candidates directory, then capturing mandatory user reflections.
---

# flag-reflection-candidate

This skill is strict and deterministic.

## Workflow (exact order)

1. Resolve `scripts/save-reflection-candidate.mjs` relative to this `SKILL.md`, then run it with Node (no flags).
2. Confirm the file was written to:
   - `$OMAKASE_PROJECT_ROOT/reflections/candidates/candidate-<sessionId>.json` when configured, otherwise `~/Projects/omakase-v2/reflections/candidates/candidate-<sessionId>.json`
3. Confirm file structure:
   - root object with `user_reflections` and flat `metadata`
4. Mandatory reflection capture prompt:
   - Ask the user to provide reflections in their own words (free-form, no forced format).
   - The request for user reflections is mandatory.
5. Update `user_reflections` in that same candidate file.

Never skip steps 1, 4, or 5.

## Reflection prompt policy

- Do not require a fixed Socratic questionnaire.
- Do not force a minimum number of questions.
- You may offer optional prompts only if the user asks for help reflecting.
- Always accept the user’s reflection style and wording as-is.

## Hard constraints

- Do not use deprecated `/session` flow.
- Do not pass alternate output paths.
- Candidate files must always be written under the Omakase project root's `reflections/candidates` directory.
- `OMAKASE_PROJECT_ROOT` may override the default `~/Projects/omakase-v2` project root.
- Reflection capture is mandatory before completion.
- Keep JSON valid.
