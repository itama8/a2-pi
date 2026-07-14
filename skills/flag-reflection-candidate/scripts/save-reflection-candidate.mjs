#!/usr/bin/env node
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";

const PROJECT_ROOT = process.env.OMAKASE_PROJECT_ROOT || path.join(os.homedir(), "Projects", "omakase-v2");
const OUTPUT_DIR = path.join(PROJECT_ROOT, "reflections", "candidates");

function encodeCwdForSessionDir(cwd) {
  return `--${cwd.replace(/\//g, "-").replace(/^-+/, "")}--`;
}

function sessionBucketForCwd(cwd) {
  return path.join(os.homedir(), ".pi", "agent", "sessions", encodeCwdForSessionDir(cwd));
}

function findLatestSessionFile(bucketDir) {
  const files = readdirSync(bucketDir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => path.join(bucketDir, f));
  if (!files.length) {
    throw new Error(`No session files found in ${bucketDir}`);
  }
  files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return files[0];
}

function toNum(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function computeStats(sessionFile) {
  const lines = readFileSync(sessionFile, "utf8").split(/\r?\n/).filter(Boolean);

  let sessionId = "";
  let messageUser = 0;
  let messageAssistant = 0;
  let messageToolCalls = 0;
  let messageToolResults = 0;
  let tokenInput = 0;
  let tokenOutput = 0;
  let tokenCacheRead = 0;
  let tokenCacheWrite = 0;
  let costTotal = 0;

  for (const line of lines) {
    const entry = JSON.parse(line);

    if (entry?.type === "session" && typeof entry.id === "string") {
      sessionId = entry.id;
      continue;
    }

    if (entry?.type !== "message" || !entry.message) continue;

    const msg = entry.message;
    if (msg.role === "user") {
      messageUser += 1;
      continue;
    }

    if (msg.role === "assistant") {
      messageAssistant += 1;
      const content = Array.isArray(msg.content) ? msg.content : [];
      messageToolCalls += content.filter((c) => c?.type === "toolCall").length;
      const usage = msg.usage || {};
      tokenInput += toNum(usage.input);
      tokenOutput += toNum(usage.output);
      tokenCacheRead += toNum(usage.cacheRead);
      tokenCacheWrite += toNum(usage.cacheWrite);
      costTotal += toNum(usage?.cost?.total);
      continue;
    }

    if (msg.role === "toolResult") {
      messageToolResults += 1;
    }
  }

  return {
    sessionFile,
    sessionId,
    messageUser,
    messageAssistant,
    messageToolCalls,
    messageToolResults,
    messageTotal: messageUser + messageAssistant + messageToolCalls + messageToolResults,
    tokenInput,
    tokenOutput,
    tokenCacheRead,
    tokenCacheWrite,
    tokenTotal: tokenInput + tokenOutput + tokenCacheRead + tokenCacheWrite,
    costTotal: Number(costTotal.toFixed(6))
  };
}

function writeCandidate(stats) {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const candidate = {
    user_reflections: "",
    metadata: {
      projectRoot: PROJECT_ROOT,
      sessionFile: stats.sessionFile,
      sessionId: stats.sessionId,
      messageUser: stats.messageUser,
      messageAssistant: stats.messageAssistant,
      messageToolCalls: stats.messageToolCalls,
      messageToolResults: stats.messageToolResults,
      messageTotal: stats.messageTotal,
      tokenInput: stats.tokenInput,
      tokenOutput: stats.tokenOutput,
      tokenCacheRead: stats.tokenCacheRead,
      tokenCacheWrite: stats.tokenCacheWrite,
      tokenTotal: stats.tokenTotal,
      costTotal: stats.costTotal
    }
  };

  const filePath = path.join(OUTPUT_DIR, `candidate-${stats.sessionId}.json`);
  writeFileSync(filePath, `${JSON.stringify(candidate, null, 2)}\n`, "utf8");
  return filePath;
}

function main() {
  const cwd = process.cwd();
  const bucket = sessionBucketForCwd(cwd);
  const sessionFile = findLatestSessionFile(bucket);
  const stats = computeStats(sessionFile);
  const filePath = writeCandidate(stats);

  console.log(JSON.stringify({ filePath, stats }, null, 2));
}

main();
