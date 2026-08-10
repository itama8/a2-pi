import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

type Window = { used: number; resetSeconds?: number };
type Snapshot = { label: string; windows: Array<{ label: string; window: Window }> };

const AUTH_PATH = join(homedir(), ".pi", "agent", "auth.json");
const GO_CONFIG_PATH = join(homedir(), ".config", "pi-usage-footer", "opencode-go.json");
const REFRESH_MS = 120_000;
const REQUEST_TIMEOUT_MS = 10_000;
const DARK_BLUE = "\x1b[38;5;18m";
const LIGHT_BLUE = "\x1b[38;5;24m";
const RESET = "\x1b[0m";

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function asNumber(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function formatDuration(seconds?: number): string {
  if (seconds === undefined) return "?";
  const minutes = Math.max(0, Math.ceil(seconds / 60));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h${remainder}m` : `${hours}h`;
}

function windowFrom(value: unknown): Window | undefined {
  const record = asObject(value);
  const used = record && asNumber(record.used_percent ?? record.usagePercent);
  if (used === undefined) return undefined;
  return {
    used: Math.max(0, Math.min(100, used)),
    resetSeconds: asNumber(record.reset_after_seconds ?? record.resetInSec),
  };
}

function usageBar(used: number, width = 8): string {
  // The filled portion is remaining subscription capacity, so it drains as usage rises.
  const remainingCells = Math.round(((100 - used) / 100) * width);
  return `${DARK_BLUE}[${"█".repeat(remainingCells)}${LIGHT_BLUE}${"░".repeat(width - remainingCells)}${DARK_BLUE}]${RESET}`;
}

function compact(snapshot: Snapshot): string {
  const windows = snapshot.windows
    .map(({ label, window }) => {
      const used = Math.round(window.used);
      const reset = window.resetSeconds !== undefined ? `/${formatDuration(window.resetSeconds)}` : "";
      return `${label} ${usageBar(used)} ${used}%${reset}`;
    })
    .join(" ");
  return `${snapshot.label} ${windows}`;
}

async function readAuth(): Promise<Record<string, unknown>> {
  return asObject(JSON.parse(await readFile(AUTH_PATH, "utf8"))) ?? {};
}

async function fetchCodex(): Promise<Snapshot> {
  const auth = await readAuth();
  const codex = asObject(auth["openai-codex"]);
  const access = codex?.access;
  const accountId = codex?.accountId;
  if (typeof access !== "string" || typeof accountId !== "string") {
    throw new Error("OpenAI Codex is not logged in through Pi");
  }

  const response = await fetch("https://chatgpt.com/backend-api/wham/usage", {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      Authorization: `Bearer ${access}`,
      "ChatGPT-Account-ID": accountId,
      originator: "Pi usage footer",
    },
  });
  if (!response.ok) throw new Error(`Codex usage request failed (${response.status})`);

  const body = asObject(await response.json());
  const rateLimit = asObject(body?.rate_limit);
  const windows: Snapshot["windows"] = [];
  const primary = windowFrom(rateLimit?.primary_window);
  const secondary = windowFrom(rateLimit?.secondary_window);
  if (primary) windows.push({ label: "5h", window: primary });
  if (secondary) windows.push({ label: "7d", window: secondary });
  if (windows.length === 0) throw new Error("Codex returned no visible usage windows");
  return { label: "Cx", windows };
}

async function goCredentials(): Promise<{ workspaceId: string; authCookie: string }> {
  const workspaceId = process.env.OPENCODE_GO_WORKSPACE_ID;
  const authCookie = process.env.OPENCODE_GO_AUTH_COOKIE;
  if (workspaceId && authCookie) return { workspaceId, authCookie };

  const config = asObject(JSON.parse(await readFile(GO_CONFIG_PATH, "utf8")));
  const configuredWorkspace = config?.workspaceId ?? config?.workspaceID ?? config?.workspace_id;
  const configuredCookie = config?.authCookie ?? config?.auth_cookie ?? config?.cookie;
  if (typeof configuredWorkspace === "string" && typeof configuredCookie === "string") {
    return { workspaceId: configuredWorkspace, authCookie: configuredCookie };
  }
  throw new Error(`Go dashboard credentials are not configured (${GO_CONFIG_PATH})`);
}

function parseGoWindow(html: string, name: string): Window | undefined {
  const normalized = html
    .replaceAll("&quot;", "\"")
    .replaceAll("&#34;", "\"")
    .replaceAll("\\\"", "\"")
    .replaceAll("\\u0022", "\"");
  const object = new RegExp(`["']?${name}["']?\\s*:\\s*(?:\\$R\\[\\d+\\]\\s*=\\s*)?\\{([^{}]*)\\}`, "s").exec(normalized)?.[1];
  if (!object) return undefined;
  const number = (field: string) => {
    const match = new RegExp(`["']?${field}["']?\\s*:\\s*["']?(-?\\d+(?:\\.\\d+)?)["']?`).exec(object);
    return match ? Number(match[1]) : undefined;
  };
  const used = number("usagePercent");
  if (!Number.isFinite(used)) return undefined;
  return { used: used!, resetSeconds: number("resetInSec") };
}

async function fetchGo(): Promise<Snapshot> {
  const { workspaceId, authCookie } = await goCredentials();
  const cookie = authCookie.includes("auth=") ? authCookie : `auth=${authCookie}`;
  const response = await fetch(`https://opencode.ai/workspace/${encodeURIComponent(workspaceId)}/go`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      Accept: "text/html,application/xhtml+xml",
      Cookie: cookie,
      "User-Agent": "Mozilla/5.0 Pi usage footer",
    },
  });
  if (!response.ok) throw new Error(`Go dashboard request failed (${response.status})`);
  const html = await response.text();
  const found = [
    ["5h", "rollingUsage"],
    ["7d", "weeklyUsage"],
    ["30d", "monthlyUsage"],
  ].flatMap(([label, field]) => {
    const window = parseGoWindow(html, field);
    return window ? [{ label, window }] : [];
  });
  if (found.length === 0) throw new Error("Go dashboard returned no usage windows");
  return { label: "Go", windows: found };
}

export default function (pi: ExtensionAPI) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let refreshing = false;
  let lastDetails = "Not refreshed yet.";

  const refresh = async (ctx: ExtensionContext) => {
    if (refreshing) return;
    refreshing = true;
    try {
      // Do not expose or poll Go usage unless the active Pi model uses that subscription.
      const goActive = ctx.model?.provider === "opencode-go";
      const providers = goActive ? ["Codex", "Go"] as const : ["Codex"] as const;
      const requests = goActive ? [fetchCodex(), fetchGo()] : [fetchCodex()];
      const results = await Promise.allSettled(requests);
      const parts: string[] = [];
      const details: string[] = [];
      for (const [index, result] of results.entries()) {
        const provider = providers[index];
        if (result.status === "fulfilled") {
          parts.push(compact(result.value));
          details.push(compact(result.value));
        } else {
          parts.push(`${provider} unavailable`);
          details.push(`${provider}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
        }
      }
      lastDetails = details.join("\n");
      ctx.ui.setStatus("usage-footer", parts.join(" | "));
    } finally {
      refreshing = false;
    }
  };

  pi.on("session_start", async (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    await refresh(ctx);
    timer = setInterval(() => void refresh(ctx), REFRESH_MS);
  });

  pi.on("model_select", async (_event, ctx) => {
    await refresh(ctx);
  });

  pi.on("session_shutdown", () => {
    if (timer) clearInterval(timer);
    timer = undefined;
  });

  pi.registerCommand("usage-refresh", {
    description: "Refresh Codex and OpenCode Go subscription usage in the footer",
    handler: async (_args, ctx) => {
      await refresh(ctx);
      ctx.ui.notify(lastDetails, "info");
    },
  });

  pi.registerCommand("usage-help", {
    description: "Show OpenCode Go dashboard credential setup needed by the usage footer",
    handler: async (_args, ctx) => {
      ctx.ui.notify(
        `Codex uses Pi's existing openai-codex login.\n\nFor Go, set OPENCODE_GO_WORKSPACE_ID and OPENCODE_GO_AUTH_COOKIE, or create ${GO_CONFIG_PATH}:\n{ "workspaceId": "…", "authCookie": "…" }\n\nThe cookie is only sent to opencode.ai and never displayed.`,
        "info",
      );
    },
  });
}
