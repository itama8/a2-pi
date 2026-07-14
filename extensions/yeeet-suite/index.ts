import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

type SessionMessageEntry = {
	type: "message";
	id: string;
	timestamp?: string;
	message?: {
		role?: string;
		content?: unknown;
	};
};

type PromptRecord = {
	entryId: string;
	timestamp: string;
	text: string;
};

type YeeetRegistryEntry = {
	suffix: string;
	commandName: string;
	targetMdPath: string;
	createdAt: string;
	updatedAt?: string;
};

type YeeetRegistryFile = {
	version: 1;
	entries: YeeetRegistryEntry[];
};

type CommandContext = any;

const EXTENSION_DIR = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY_FILE_PATH = path.join(EXTENSION_DIR, "registry.json");
const DEFAULT_YEEET_THIS_FILE = path.join(EXTENSION_DIR, "my-yeeeted-prompts.md");
const RESERVED_SUFFIXES = new Set(["yeet-this", "yeeet"]);

function extractPromptText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const block of content) {
		if (!block || typeof block !== "object") continue;
		const item = block as Record<string, unknown>;
		if (item.type === "text" && typeof item.text === "string") {
			parts.push(item.text);
		}
	}
	return parts.join("\n").trim();
}

function collectPrompts(entries: unknown[]): PromptRecord[] {
	return entries
		.filter((entry): entry is SessionMessageEntry => {
			if (!entry || typeof entry !== "object") return false;
			const e = entry as Record<string, unknown>;
			if (e.type !== "message") return false;
			const msg = e.message as Record<string, unknown> | undefined;
			return msg?.role === "user";
		})
		.map((entry) => ({
			entryId: entry.id,
			timestamp: entry.timestamp ?? "",
			text: extractPromptText(entry.message?.content),
		}))
		.filter((p) => p.text.length > 0);
}

async function pickPrompt(
	prompts: PromptRecord[],
	ctx: CommandContext,
	options?: { enterLabel?: string; enableCopyKey?: boolean },
): Promise<PromptRecord | undefined> {
	if (prompts.length === 0) {
		ctx.ui.notify("No user prompts found in this session tree.", "info");
		return undefined;
	}

	const selected = await ctx.ui.custom<string | undefined>((tui, theme, _kb, done) => {
		let idx = prompts.length - 1;
		let scroll = 0;
		let maxScroll = 0;
		let viewport = 28;
		let lastContentW = 80;
		let promptRanges: Array<{ start: number; end: number }> = [];

		const idTone = (s: string) => `\x1b[38;5;244m${s}\x1b[39m`;
		const promptTone = (s: string) => `\x1b[38;5;250m${s}\x1b[39m`;
		const selectedBg = (s: string) => `\x1b[48;5;236m${s}\x1b[49m`;

		const buildBody = (contentW: number) => {
			const body: string[] = [];
			promptRanges = [];
			for (let i = 0; i < prompts.length; i++) {
				const p = prompts[i];
				const selectedRow = i === idx;
				const marker = selectedRow ? theme.fg("muted", "❯") : theme.fg("dim", "·");
				const start = body.length;
				const idLine = idTone(`${marker} ${p.entryId}`);
				body.push(idLine);

				const wrapped = wrapTextWithAnsi(p.text, Math.max(20, contentW - 4));
				for (const row of wrapped) {
					const promptRow = promptTone(`  ${row}`);
					body.push(promptRow);
				}
				body.push("");
				const end = Math.max(start, body.length - 1);
				promptRanges.push({ start, end });
			}
			return body;
		};

		const keepSelectionInView = () => {
			const range = promptRanges[idx];
			if (!range) return;
			const blockHeight = range.end - range.start + 1;
			if (blockHeight >= viewport) {
				scroll = range.start;
			} else {
				if (range.start < scroll) scroll = range.start;
				if (range.end >= scroll + viewport) scroll = range.end - viewport + 1;
			}

			scroll = Math.max(0, Math.min(scroll, maxScroll));
		};

		return {
			render: (width: number): string[] => {
				const boxW = Math.max(90, width);
				const contentW = boxW - 4;
				lastContentW = contentW;
				const headerLines: string[] = [];
				headerLines.push(theme.fg("text", theme.bold("Yeeet-ables")));
				headerLines.push(
					`${theme.fg("warning", "↑/↓")} ${theme.fg("muted", "move selection")} ${theme.fg("dim", "•")} ` +
					`${theme.fg("warning", "j/k")} ${theme.fg("muted", "scroll text")} ${theme.fg("dim", "•")} ` +
					`${theme.fg("success", "Enter")} ${theme.fg("muted", options?.enterLabel ?? "save")}` +
					`${options?.enableCopyKey ? ` ${theme.fg("dim", "•")} ${theme.fg("accent", "c")} ${theme.fg("muted", "copy")}` : ""} ${theme.fg("dim", "•")} ` +
					`${theme.fg("error", "Esc")} ${theme.fg("muted", "cancel")}`,
				);
				headerLines.push(theme.fg("borderMuted", "─".repeat(Math.max(10, contentW))));

				const body = buildBody(contentW);
				viewport = 28;
				maxScroll = Math.max(0, body.length - viewport);
				keepSelectionInView();
				const visibleBody = body.slice(scroll, scroll + viewport);
				const selectedRange = promptRanges[idx];

				const framed: string[] = [];
				framed.push(theme.fg("borderMuted", `┌${"─".repeat(contentW + 2)}┐`));

				for (const raw of headerLines) {
					const t = truncateToWidth(raw, contentW);
					const pad = Math.max(0, contentW - visibleWidth(t));
					framed.push(`${theme.fg("borderMuted", "│")} ${t}${" ".repeat(pad)} ${theme.fg("borderMuted", "│")}`);
				}

				for (let i = 0; i < visibleBody.length; i++) {
					const raw = visibleBody[i]!;
					const t = truncateToWidth(raw, contentW);
					const pad = Math.max(0, contentW - visibleWidth(t));
					const absoluteRow = scroll + i;
					const inSelected = Boolean(selectedRange && absoluteRow >= selectedRange.start && absoluteRow <= selectedRange.end);
					const inner = `${t}${" ".repeat(pad)}`;
					const painted = inSelected ? selectedBg(inner) : inner;
					framed.push(`${theme.fg("borderMuted", "│")} ${painted} ${theme.fg("borderMuted", "│")}`);
				}

				framed.push(theme.fg("borderMuted", `└${"─".repeat(contentW + 2)}┘`));
				return framed;
			},
			invalidate() {},
			handleInput: (data: string) => {
				if (matchesKey(data, Key.escape)) return done(undefined);
				if (matchesKey(data, Key.enter)) return done(prompts[idx]?.entryId);
				if (options?.enableCopyKey && matchesKey(data, "c")) {
					const current = prompts[idx];
					if (!current) return;
					const copied = copyTextToClipboard(current.text);
					if (!copied.ok) {
						ctx.ui.notify(copied.reason, "error");
					} else {
						ctx.ui.notify("Copied prompt text to clipboard.", "info");
					}
					return;
				}

				const body = buildBody(lastContentW);
				maxScroll = Math.max(0, body.length - viewport);
				const step = Math.max(1, Math.floor(viewport / 3));

				if (matchesKey(data, Key.up)) {
					idx = Math.max(0, idx - 1);
					keepSelectionInView();
					tui.requestRender();
					return;
				}

				if (matchesKey(data, Key.down)) {
					idx = Math.min(prompts.length - 1, idx + 1);
					keepSelectionInView();
					tui.requestRender();
					return;
				}

				if (matchesKey(data, "k")) {
					scroll = Math.max(0, scroll - step);
					tui.requestRender();
					return;
				}

				if (matchesKey(data, "j")) {
					scroll = Math.min(maxScroll, scroll + step);
					tui.requestRender();
				}
			},
		};
	}, { overlay: true, overlayOptions: { width: "88%", maxHeight: "92%", anchor: "center", margin: 1 } });

	if (!selected) return undefined;
	return prompts.find((p) => p.entryId === selected);
}

function normalizeSuffix(input: string): string {
	return input.trim().toLowerCase().replace(/^\/yeeet-/, "");
}

function validateSuffix(suffix: string): string | undefined {
	if (!suffix) return "Command name is required.";
	if (!/^[a-z0-9-]+$/.test(suffix)) return "Use lowercase letters, numbers, and dashes only.";
	if (RESERVED_SUFFIXES.has(suffix)) return "That suffix is reserved.";
	if (suffix.startsWith("-")) return "Suffix cannot start with a dash.";
	if (suffix.endsWith("-")) return "Suffix cannot end with a dash.";
	return undefined;
}

function shortLocalTimestamp(isoLike?: string): string {
	const d = isoLike ? new Date(isoLike) : new Date();
	const date = Number.isNaN(d.getTime()) ? new Date() : d;
	const yyyy = date.getFullYear();
	const mm = String(date.getMonth() + 1).padStart(2, "0");
	const dd = String(date.getDate()).padStart(2, "0");
	const hh = String(date.getHours()).padStart(2, "0");
	const mi = String(date.getMinutes()).padStart(2, "0");
	return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

function ensureParentDir(filePath: string) {
	const dir = path.dirname(filePath);
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function registryPath(): string {
	return REGISTRY_FILE_PATH;
}

function loadRegistry(): YeeetRegistryFile {
	const filePath = registryPath();
	if (!existsSync(filePath)) return { version: 1, entries: [] };
	try {
		const raw = readFileSync(filePath, "utf8");
		const parsed = JSON.parse(raw) as Partial<YeeetRegistryFile>;
		if (parsed.version !== 1 || !Array.isArray(parsed.entries)) return { version: 1, entries: [] };
		return {
			version: 1,
			entries: parsed.entries.filter((e): e is YeeetRegistryEntry => Boolean(e && typeof e === "object" && typeof (e as YeeetRegistryEntry).suffix === "string" && typeof (e as YeeetRegistryEntry).commandName === "string" && typeof (e as YeeetRegistryEntry).targetMdPath === "string" && typeof (e as YeeetRegistryEntry).createdAt === "string")),
		};
	} catch {
		return { version: 1, entries: [] };
	}
}

function saveRegistry(registry: YeeetRegistryFile) {
	const filePath = registryPath();
	ensureParentDir(filePath);
	const tempPath = `${filePath}.tmp`;
	writeFileSync(tempPath, `${JSON.stringify(registry, null, 2)}\n`, "utf8");
	renameSync(tempPath, filePath);
}

function resolveYeeetThisTargetPath(): string {
	const registry = loadRegistry();
	const mapped = registry.entries.find((e) => e.commandName === "yeeet-this")?.targetMdPath;
	if (mapped && mapped.toLowerCase().endsWith(".md")) return mapped;
	return DEFAULT_YEEET_THIS_FILE;
}

function resolveMdPath(cwd: string, userArg: string): { ok: true; absolutePath: string } | { ok: false; reason: string } {
	const trimmed = userArg.trim();
	if (!trimmed) return { ok: false, reason: "Usage: /yeeet <md-file-path>" };
	if (/\s/.test(trimmed)) return { ok: false, reason: "Spaces are not allowed in this input." };
	const resolved = path.isAbsolute(trimmed) ? trimmed : path.resolve(cwd, trimmed);
	if (!resolved.toLowerCase().endsWith(".md")) {
		return { ok: false, reason: "Target file must end with .md" };
	}
	return { ok: true, absolutePath: resolved };
}

function ensureWritableMdPath(filePath: string): { ok: true } | { ok: false; reason: string } {
	if (!filePath.toLowerCase().endsWith(".md")) return { ok: false, reason: "Target file must end with .md" };
	try {
		ensureParentDir(filePath);
		if (!existsSync(filePath)) writeFileSync(filePath, "", "utf8");
		return { ok: true };
	} catch {
		return { ok: false, reason: `Cannot create file at ${filePath}. Use a writable path.` };
	}
}

async function promptForSuffix(ctx: CommandContext, targetMdPath: string): Promise<string | undefined> {
	return ctx.ui.custom<string | undefined>((tui, theme, _kb, done) => {
		let value = "";
		let cursor = 0;
		let touched = false;
		let error = "";
		let widthHint = 76;
		const idTone = (s: string) => `\x1b[38;5;244m${s}\x1b[39m`;

		const validateLive = (): boolean => {
			const suffix = normalizeSuffix(value);
			const baseError = validateSuffix(suffix);
			if (baseError) {
				error = baseError;
				return false;
			}
			error = "";
			return true;
		};

		const withCursor = (input: string) => {
			if (!input) return `${theme.fg("accent", "█")}${theme.fg("dim", "<name>")}`;
			const left = input.slice(0, cursor);
			const right = input.slice(cursor);
			return `${left}${theme.fg("accent", "█")}${right}`;
		};

		return {
			render: (width: number): string[] => {
				const boxW = Math.max(90, width);
				const contentW = boxW - 4;
				widthHint = contentW;
				validateLive();
				const lines: string[] = [];
				lines.push(theme.fg("text", theme.bold("Yeeet-Box")));
				lines.push(theme.fg("muted", "Register a new yeeet command"));
				lines.push(theme.fg("borderMuted", "─".repeat(Math.max(10, contentW))));
				lines.push(`${theme.fg("dim", "Target file:")} ${idTone(targetMdPath)}`);
				lines.push("");
				lines.push(`${theme.fg("dim", "Command:")} ${theme.fg("accent", "/yeeet-")}${withCursor(value)}`);
				lines.push(theme.fg("dim", "allowed: a-z, 0-9, - • ←/→ move cursor"));
				if (error && touched) {
					lines.push(theme.fg("error", `Error: ${error}`));
				} else if (!error && touched) {
					lines.push(theme.fg("muted", "Name looks good."));
				}
				lines.push("");
				lines.push(
					`${theme.fg("success", "Enter")} ${theme.fg("muted", "confirm")} ${theme.fg("dim", "•")} ` +
					`${theme.fg("error", "Esc")} ${theme.fg("muted", "cancel")}`,
				);

				const framed: string[] = [];
				framed.push(theme.fg("borderMuted", `┌${"─".repeat(contentW + 2)}┐`));
				for (const raw of lines) {
					const t = truncateToWidth(raw, contentW);
					const pad = Math.max(0, contentW - visibleWidth(t));
					framed.push(`${theme.fg("borderMuted", "│")} ${t}${" ".repeat(pad)} ${theme.fg("borderMuted", "│")}`);
				}
				framed.push(theme.fg("borderMuted", `└${"─".repeat(contentW + 2)}┘`));
				return framed;
			},
			invalidate() {},
			handleInput: (data: string) => {
				if (matchesKey(data, Key.escape)) return done(undefined);
				if (matchesKey(data, Key.enter)) {
					if (!validateLive()) {
						tui.requestRender();
						return;
					}
					return done(normalizeSuffix(value));
				}
				if (matchesKey(data, Key.left)) {
					cursor = Math.max(0, cursor - 1);
					tui.requestRender();
					return;
				}
				if (matchesKey(data, Key.right)) {
					cursor = Math.min(value.length, cursor + 1);
					tui.requestRender();
					return;
				}
				if (data === "\u007f" || data === "\b") {
					touched = true;
					if (cursor > 0) {
						value = `${value.slice(0, cursor - 1)}${value.slice(cursor)}`;
						cursor -= 1;
					}
					tui.requestRender();
					return;
				}
				if (data.length === 1) {
					touched = true;
					if (/\s/.test(data)) {
						error = "Spaces are not allowed in this input.";
						tui.requestRender();
						return;
					}
					const next = `${value.slice(0, cursor)}${data}${value.slice(cursor)}`;
					if (visibleWidth(next) <= Math.max(12, widthHint - 12)) {
						value = next;
						cursor += 1;
						tui.requestRender();
					}
				}
			},
		};
	}, { overlay: true, overlayOptions: { width: "88%", maxHeight: "92%", anchor: "center", margin: 1 } });
}

function appendClassicYeet(targetFile: string, sessionId: string, prompt: PromptRecord) {
	const block = [
		"",
		"----- PROMPT START -----",
		`sessionId: ${sessionId}`,
		`entryId: ${prompt.entryId}`,
		prompt.timestamp ? `timestamp: ${prompt.timestamp}` : "",
		"",
		prompt.text,
		"",
		"----- PROMPT END -----",
		"",
	].filter(Boolean).join("\n");
	appendFileSync(targetFile, `${block}\n`, "utf8");
}

function copyTextToClipboard(text: string): { ok: true } | { ok: false; reason: string } {
	const attempts: Array<{ cmd: string; args?: string[] }> = [
		{ cmd: "wl-copy" },
		{ cmd: "xclip", args: ["-selection", "clipboard"] },
		{ cmd: "xsel", args: ["--clipboard", "--input"] },
	];

	for (const tool of attempts) {
		const result = spawnSync(tool.cmd, tool.args ?? [], {
			input: text,
			encoding: "utf8",
			stdio: ["pipe", "ignore", "ignore"],
		});
		if (!result.error && result.status === 0) return { ok: true };
	}

	return { ok: false, reason: "No clipboard utility found (tried wl-copy, xclip, xsel)." };
}

function readTextFromClipboard(): { ok: true; text: string } | { ok: false; reason: string } {
	const attempts: Array<{ cmd: string; args?: string[] }> = [
		{ cmd: "wl-paste", args: ["-n"] },
		{ cmd: "xclip", args: ["-selection", "clipboard", "-o"] },
		{ cmd: "xsel", args: ["--clipboard", "--output"] },
	];

	for (const tool of attempts) {
		const result = spawnSync(tool.cmd, tool.args ?? [], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		});
		if (!result.error && result.status === 0) {
			return { ok: true, text: String(result.stdout ?? "") };
		}
	}

	return { ok: false, reason: "No clipboard paste utility found (tried wl-paste, xclip, xsel)." };
}

function getNextPromptNumberFromTail(targetFile: string): number {
	if (!existsSync(targetFile)) return 1;
	try {
		const size = statSync(targetFile).size;
		if (size <= 0) return 1;
		const fd = openSync(targetFile, "r");
		try {
			for (const windowSize of [16 * 1024, 26 * 1024]) {
				const tailBytes = Math.min(size, windowSize);
				const buffer = Buffer.alloc(tailBytes);
				readSync(fd, buffer, 0, tailBytes, size - tailBytes);
				const tail = buffer.toString("utf8");
				const matches = [...tail.matchAll(/<!--\s*prompt-(\d+):/g)];
				if (matches.length > 0) {
					const last = matches[matches.length - 1];
					return Number(last?.[1] ?? 0) + 1;
				}
			}
			return 1;
		} finally {
			closeSync(fd);
		}
	} catch {
		return 1;
	}
}

function appendYeeetBlock(targetFile: string, sessionId: string, prompt: PromptRecord) {
	const nextNumber = getNextPromptNumberFromTail(targetFile);
	const label = `prompt-${String(nextNumber).padStart(2, "0")}`;
	const sourceTs = prompt.timestamp ? shortLocalTimestamp(prompt.timestamp) : "";
	const metaComment = sourceTs
		? `<!-- ${label}: sessionId=${sessionId} entryId=${prompt.entryId} sourceTimestamp=${sourceTs} -->`
		: `<!-- ${label}: sessionId=${sessionId} entryId=${prompt.entryId} -->`;

	const hasExistingContent = existsSync(targetFile) && statSync(targetFile).size > 0;
	const lines = [
		hasExistingContent ? "" : undefined,
		metaComment,
		"",
		prompt.text,
		"",
	].filter((line): line is string => line !== undefined);

	appendFileSync(targetFile, `${lines.join("\n")}\n`, "utf8");
}

type YeeetMapRow = {
	commandName: string;
	suffix: string;
	targetMdPath: string;
	createdAt: string;
	updatedAt?: string;
	isBuiltIn?: boolean;
};

export default function yeeetSuiteExtension(pi: ExtensionAPI) {
	const dynamicRegistered = new Set<string>();
	const commandTargets = new Map<string, string>();

	const registerDynamicCommand = (commandName: string, targetMdPath: string) => {
		if (commandName === "yeeet-this") return;
		commandTargets.set(commandName, targetMdPath);
		if (dynamicRegistered.has(commandName)) return;
		dynamicRegistered.add(commandName);
		pi.registerCommand(commandName, {
			description: `Pick a user prompt and append to ${targetMdPath}`,
			handler: async (_args, ctx) => {
				const prompts = collectPrompts(ctx.sessionManager.getEntries() as unknown[]);
				const chosen = await pickPrompt(prompts, ctx, { enableCopyKey: true });
				if (!chosen) return;
				const liveTarget = commandTargets.get(commandName);
				if (!liveTarget) {
					ctx.ui.notify(`/${commandName} is unmapped. Recreate it with /yeeet.`, "error");
					return;
				}
				ensureParentDir(liveTarget);
				appendYeeetBlock(liveTarget, ctx.sessionManager.getSessionId(), chosen);
				ctx.ui.notify(`Yeeeted prompt to ${liveTarget}`, "info");
			},
		});
	};

	const buildMapRows = (): YeeetMapRow[] => {
		const registry = loadRegistry();
		const rows: YeeetMapRow[] = [...registry.entries];
		if (!rows.some((r) => r.commandName === "yeeet-this")) {
			rows.unshift({
				commandName: "yeeet-this",
				suffix: "this",
				targetMdPath: DEFAULT_YEEET_THIS_FILE,
				createdAt: new Date(0).toISOString(),
				isBuiltIn: true,
			});
		}
		rows.sort((a, b) => {
			if (a.commandName === "yeeet-this") return -1;
			if (b.commandName === "yeeet-this") return 1;
			return a.commandName.localeCompare(b.commandName);
		});
		return rows;
	};

	const saveMapRows = (rows: YeeetMapRow[]) => {
		const registry: YeeetRegistryFile = {
			version: 1,
			entries: rows.map((r) => ({
				suffix: r.suffix,
				commandName: r.commandName,
				targetMdPath: r.targetMdPath,
				createdAt: r.createdAt,
				updatedAt: r.updatedAt,
			})),
		};
		saveRegistry(registry);
		const allowed = new Set(rows.map((r) => r.commandName));
		for (const key of [...commandTargets.keys()]) {
			if (!allowed.has(key)) commandTargets.delete(key);
		}
		for (const r of rows) {
			if (r.commandName !== "yeeet-this") registerDynamicCommand(r.commandName, r.targetMdPath);
		}
	};

	// Built-in /yeeet-this (legacy save format, with mapped/default target path)
	pi.registerCommand("yeeet-this", {
		description: "Pick a user prompt and append to mapped yeeet-this path (or default my-yeeeted-prompts.md in this extension folder)",
		handler: async (args, ctx) => {
			const prompts = collectPrompts(ctx.sessionManager.getEntries() as unknown[]);
			if (prompts.length === 0) {
				ctx.ui.notify("No user prompts found in this session tree.", "info");
				return;
			}

			let chosen = prompts[prompts.length - 1];
			const arg = args.trim();
			if (arg) {
				const byId = prompts.find((p) => p.entryId.startsWith(arg));
				if (!byId) {
					ctx.ui.notify(`No prompt found for entry id prefix: ${arg}`, "error");
					return;
				}
				chosen = byId;
			} else {
				const picked = await pickPrompt(prompts, ctx, { enableCopyKey: true });
				if (!picked) return;
				chosen = picked;
			}

			const targetFile = resolveYeeetThisTargetPath();
			ensureParentDir(targetFile);
			appendClassicYeet(targetFile, ctx.sessionManager.getSessionId(), chosen);
			ctx.ui.notify(`Saved prompt to ${targetFile}`, "info");
		},
	});

	pi.registerCommand("copyeeet", {
		description: "Pick a user prompt from this session tree and copy the raw prompt text to clipboard",
		handler: async (_args, ctx) => {
			const prompts = collectPrompts(ctx.sessionManager.getEntries() as unknown[]);
			const chosen = await pickPrompt(prompts, ctx, { enterLabel: "copy to clipboard" });
			if (!chosen) return;

			const copied = copyTextToClipboard(chosen.text);
			if (!copied.ok) {
				ctx.ui.notify(copied.reason, "error");
				return;
			}

			ctx.ui.notify("Copied prompt text to clipboard.", "info");
		},
	});

	pi.registerCommand("yeeet-map", {
		description: "Open yeeet mapping editor (remap/rename/delete)",
		handler: async (_args, ctx) => {
			const rows = buildMapRows();
			if (rows.length === 0) {
				ctx.ui.notify("No yeeet mappings yet.", "info");
				return;
			}

			type Mode = "browse" | "remap" | "rename" | "delete-confirm";
			await ctx.ui.custom<void>((tui, theme, _kb, done) => {
				let idx = 0;
				let mode: Mode = "browse";
				let input = "";
				let cursor = 0;
				let error = "";

				const current = () => rows[Math.max(0, Math.min(idx, rows.length - 1))];
				const setMode = (next: Mode) => {
					mode = next;
					input = "";
					cursor = 0;
					error = "";
				};
				const withCursor = (value: string, placeholder: string) => {
					if (!value) return `${theme.fg("accent", "█")}${theme.fg("dim", placeholder)}`;
					const left = value.slice(0, cursor);
					const right = value.slice(cursor);
					return `${left}${theme.fg("accent", "█")}${right}`;
				};
				const commit = () => {
					saveMapRows(rows);
					tui.requestRender();
				};
				const selectedBg = (s: string) => `\x1b[48;5;236m${s}\x1b[49m`;
				const idTone = (s: string) => `\x1b[38;5;244m${s}\x1b[39m`;
				const pathTone = (s: string) => `\x1b[38;5;250m${s}\x1b[39m`;

				return {
					render: (width: number): string[] => {
						const boxW = Math.max(96, width);
						const contentW = boxW - 4;
						const lines: string[] = [];
						const selectedRows = new Set<number>();
						lines.push(theme.fg("text", theme.bold("Yeeet Map")));
						lines.push(
							`${theme.fg("warning", "↑/↓")} ${theme.fg("muted", "select")} ${theme.fg("dim", "•")} ` +
							`${theme.fg("accent", "r")} ${theme.fg("muted", "remap")} ${theme.fg("dim", "•")} ` +
							`${theme.fg("accent", "n")} ${theme.fg("muted", "rename")} ${theme.fg("dim", "•")} ` +
							`${theme.fg("accent", "d")} ${theme.fg("muted", "delete")} ${theme.fg("dim", "•")} ` +
							`${theme.fg("success", "Enter")} ${theme.fg("muted", mode === "browse" ? "remap" : "save")} ${theme.fg("dim", "•")} ` +
							`${theme.fg("error", "Esc")} ${theme.fg("muted", mode === "browse" ? "close" : "cancel")}`,
						);
						lines.push(theme.fg("borderMuted", "─".repeat(Math.max(10, contentW))));
						for (let i = 0; i < rows.length; i++) {
							const r = rows[i]!;
							const marker = i === idx ? theme.fg("muted", "❯") : theme.fg("dim", "·");
							const badge = r.commandName === "yeeet-this" ? ` ${theme.fg("warning", "[default]")}` : "";
							const cmdLine = idTone(`${marker} /${r.commandName}${badge}`);
							const pathRows = wrapTextWithAnsi(r.targetMdPath, Math.max(20, contentW - 4));
							const selected = i === idx;
							const start = lines.length;
							lines.push(cmdLine);
							for (const row of pathRows) {
								lines.push(pathTone(`  ${row}`));
							}
							lines.push("");
							if (selected) {
								for (let rIdx = start; rIdx < lines.length; rIdx++) selectedRows.add(rIdx);
							}
						}
						lines.push(theme.fg("borderMuted", "─".repeat(Math.max(10, contentW))));
						const cur = current();
						if (mode === "browse") {
							lines.push(theme.fg("muted", "Tip: Enter/r to edit the path for selected command."));
						} else if (mode === "remap") {
							lines.push(theme.fg("text", `Remap /${cur?.commandName}`));
							lines.push(`${theme.fg("dim", "New path (.md):")} ${withCursor(input, "<type path>")}`);
							lines.push(theme.fg("dim", "ctrl+v paste • ctrl+d clear input"));
						} else if (mode === "rename") {
							lines.push(theme.fg("text", `Rename /${cur?.commandName}`));
							lines.push(`${theme.fg("dim", "Command:")} ${theme.fg("accent", "/yeeet-")}${withCursor(input, "<name>")}`);
						} else if (mode === "delete-confirm") {
							lines.push(theme.fg("error", `Delete /${cur?.commandName}? Enter confirm • Esc cancel`));
						}
						if (error) lines.push(theme.fg("error", error));

						const framed: string[] = [];
						framed.push(theme.fg("borderMuted", `┌${"─".repeat(contentW + 2)}┐`));
						for (let i = 0; i < lines.length; i++) {
							const raw = lines[i]!;
							const t = truncateToWidth(raw, contentW);
							const pad = Math.max(0, contentW - visibleWidth(t));
							const inner = `${t}${" ".repeat(pad)}`;
							const painted = selectedRows.has(i) ? selectedBg(inner) : inner;
							framed.push(`${theme.fg("borderMuted", "│")} ${painted} ${theme.fg("borderMuted", "│")}`);
						}
						framed.push(theme.fg("borderMuted", `└${"─".repeat(contentW + 2)}┘`));
						return framed;
					},
					invalidate() {},
					handleInput: (data: string) => {
						const cur = current();
						if (!cur) return done();
						if (matchesKey(data, Key.escape)) {
							if (mode === "browse") return done();
							setMode("browse");
							tui.requestRender();
							return;
						}
						if (mode === "browse") {
							if (matchesKey(data, Key.up)) {
								idx = Math.max(0, idx - 1);
								tui.requestRender();
								return;
							}
							if (matchesKey(data, Key.down)) {
								idx = Math.min(rows.length - 1, idx + 1);
								tui.requestRender();
								return;
							}
							if (matchesKey(data, Key.enter) || matchesKey(data, "r")) {
								setMode("remap");
								input = cur.targetMdPath;
								cursor = input.length;
								tui.requestRender();
								return;
							}
							if (matchesKey(data, "n")) {
								if (cur.commandName === "yeeet-this") {
									error = "Built-in /yeeet-this cannot be renamed.";
									tui.requestRender();
									return;
								}
								setMode("rename");
								input = cur.suffix;
								cursor = input.length;
								tui.requestRender();
								return;
							}
							if (matchesKey(data, "d")) {
								setMode("delete-confirm");
								tui.requestRender();
							}
							return;
						}

						if (mode === "delete-confirm" && matchesKey(data, Key.enter)) {
							rows.splice(idx, 1);
							idx = Math.max(0, Math.min(idx, rows.length - 1));
							commit();
							setMode("browse");
							ctx.ui.notify("Mapping deleted.", "info");
							return;
						}

						if (mode === "remap" && (matchesKey(data, Key.ctrl("v")) || data === "\u0016")) {
							const pasted = readTextFromClipboard();
							if (!pasted.ok) {
								error = pasted.reason;
								tui.requestRender();
								return;
							}
							const clean = pasted.text.replace(/\r/g, "").replace(/\n+/g, "");
							if (/\s/.test(clean)) {
								error = "Spaces are not allowed in this input.";
								tui.requestRender();
								return;
							}
							if (clean.length > 0) {
								input = `${input.slice(0, cursor)}${clean}${input.slice(cursor)}`;
								cursor += clean.length;
							}
							error = "";
							tui.requestRender();
							return;
						}
						if (mode === "remap" && (matchesKey(data, Key.ctrl("d")) || data === "\u0004")) {
							input = "";
							cursor = 0;
							error = "";
							tui.requestRender();
							return;
						}
						if (matchesKey(data, Key.left)) {
							cursor = Math.max(0, cursor - 1);
							tui.requestRender();
							return;
						}
						if (matchesKey(data, Key.right)) {
							cursor = Math.min(input.length, cursor + 1);
							tui.requestRender();
							return;
						}
						if (data === "\u007f" || data === "\b") {
							if (cursor > 0) {
								input = `${input.slice(0, cursor - 1)}${input.slice(cursor)}`;
								cursor -= 1;
							}
							tui.requestRender();
							return;
						}
						if (mode === "remap" && matchesKey(data, Key.enter)) {
							const resolved = resolveMdPath(ctx.cwd, input);
							if (!resolved.ok) {
								error = resolved.reason;
								tui.requestRender();
								return;
							}
							const writable = ensureWritableMdPath(resolved.absolutePath);
							if (!writable.ok) {
								error = writable.reason;
								tui.requestRender();
								return;
							}
							cur.targetMdPath = resolved.absolutePath;
							cur.updatedAt = new Date().toISOString();
							commit();
							setMode("browse");
							ctx.ui.notify(`Remapped /${cur.commandName}`, "info");
							return;
						}
						if (mode === "rename" && matchesKey(data, Key.enter)) {
							const suffix = normalizeSuffix(input);
							const invalid = validateSuffix(suffix);
							if (invalid) {
								error = invalid;
								tui.requestRender();
								return;
							}
							const nextCommandName = `yeeet-${suffix}`;
							if (rows.some((r, i) => i !== idx && r.commandName === nextCommandName)) {
								error = `/${nextCommandName} already exists.`;
								tui.requestRender();
								return;
							}
							commandTargets.delete(cur.commandName);
							cur.suffix = suffix;
							cur.commandName = nextCommandName;
							cur.updatedAt = new Date().toISOString();
							commit();
							setMode("browse");
							ctx.ui.notify(`Renamed to /${nextCommandName}. Run /reload to drop old runtime alias.`, "info");
							return;
						}
						if (data.length === 1) {
							if (/\s/.test(data)) {
								error = "Spaces are not allowed in this input.";
								tui.requestRender();
								return;
							}
							input = `${input.slice(0, cursor)}${data}${input.slice(cursor)}`;
							cursor += 1;
							error = "";
							tui.requestRender();
						}
					},
				};
			}, { overlay: true, overlayOptions: { width: "92%", maxHeight: "92%", anchor: "center", margin: 1 } });
		},
	});

	pi.registerCommand("yeeet", {
		description: "Register a /yeeet-* command for a target markdown file",
		handler: async (args, ctx) => {
			const resolved = resolveMdPath(ctx.cwd, args);
			if (!resolved.ok) {
				ctx.ui.notify(resolved.reason, "error");
				return;
			}

			const writable = ensureWritableMdPath(resolved.absolutePath);
			if (!writable.ok) {
				ctx.ui.notify(writable.reason, "error");
				return;
			}

			const registry = loadRegistry();
			const suffix = await promptForSuffix(ctx, resolved.absolutePath);
			if (!suffix) {
				ctx.ui.notify("Yeeet command registration canceled.", "info");
				return;
			}

			const commandName = `yeeet-${suffix}`;
			const existingEntry = registry.entries.find((e) => e.commandName === commandName || e.suffix === suffix);
			if (existingEntry) {
				const ok = await ctx.ui.confirm(
					"Rewrite yeeet command",
					`/${commandName} already points to:\n${existingEntry.targetMdPath}\n\nRewrite it to:\n${resolved.absolutePath}?`,
				);
				if (!ok) {
					ctx.ui.notify("Yeeet command rewrite canceled.", "info");
					return;
				}
			}

			const now = new Date().toISOString();
			const priorIdx = registry.entries.findIndex((e) => e.commandName === commandName || e.suffix === suffix);
			if (priorIdx >= 0) {
				registry.entries[priorIdx] = {
					...registry.entries[priorIdx],
					suffix,
					commandName,
					targetMdPath: resolved.absolutePath,
					updatedAt: now,
				};
			} else {
				registry.entries.push({
					suffix,
					commandName,
					targetMdPath: resolved.absolutePath,
					createdAt: now,
				});
			}
			saveRegistry(registry);
			if (commandName !== "yeeet-this") {
				registerDynamicCommand(commandName, resolved.absolutePath);
			}
			ctx.ui.notify(`Registered /${commandName} -> ${resolved.absolutePath}`, "info");
		},
	});

	// Hydrate persisted commands for current cwd on extension load.
	const hydrated = loadRegistry();
	for (const entry of hydrated.entries) {
		registerDynamicCommand(entry.commandName, entry.targetMdPath);
	}
}
