#!/usr/bin/env node
/**
 * ghostaccess CLI — v0.1
 *
 *   ghostaccess verify --leavers <csv> --app-export <app>=<csv>
 *                      [--app-export <app>=<csv> ...] [--out <dir>]
 *
 * Read-only and export-first: it reads CSV exports you provide, writes
 * findings + an evidence report, and never calls any app's API, never
 * deactivates anything, and never stores secrets.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseCsv, rowToAccount, rowToLeaver } from "./csv.js";
import { evidenceMarkdown, findingsCsv, terminalSummary } from "./report.js";
import { indexAccounts, verifyAll } from "./verify.js";
import type { AppAccountRecord } from "./types.js";

const USAGE = `ghostaccess — your leavers left. Their access didn't. Prove it.

Usage:
  ghostaccess verify --leavers <csv> --app-export <app>=<csv> [--app-export <app>=<csv> ...] [--out <dir>]

Options:
  --leavers <csv>          Leavers list: email, displayName, terminationDate,
                           ticketId, expectedApps (';'-separated) (required)
  --app-export <app>=<csv> Per-app user export; repeat for each app. The app
                           name must match names in expectedApps.
  --out <dir>              Output directory (default: ./ghostaccess-out)
  --help                   Show this help

Outputs: findings.csv, evidence.md
Read-only: no API calls, no changes to any app, no secrets. An expected app
with no export is reported as UNVERIFIABLE — never as a pass.`;

interface CliArgs {
  leavers?: string;
  appExports: Array<{ app: string; path: string }>;
  out: string;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { appExports: [], out: "ghostaccess-out", help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--leavers") args.leavers = argv[++i] ?? "";
    else if (a === "--out") args.out = argv[++i] ?? args.out;
    else if (a === "--app-export") {
      const spec = argv[++i] ?? "";
      const eq = spec.indexOf("=");
      if (eq <= 0) {
        throw new Error(`--app-export must be <app>=<csv>, got: "${spec}"`);
      }
      args.appExports.push({ app: spec.slice(0, eq).trim(), path: spec.slice(eq + 1).trim() });
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return args;
}

function main(): number {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return argv.length === 0 ? 1 : 0;
  }
  if (argv[0] !== "verify") {
    console.error(`Unknown command: ${argv[0]}\n\n${USAGE}`);
    return 1;
  }

  let args: CliArgs;
  try {
    args = parseArgs(argv.slice(1));
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${USAGE}`);
    return 1;
  }
  if (!args.leavers) {
    console.error("Missing required --leavers <csv>\n\n" + USAGE);
    return 1;
  }

  const leaverRows = parseCsv(readFileSync(args.leavers, "utf8"));
  const leavers = leaverRows.map(rowToLeaver).filter((l) => l.email !== "");
  if (leavers.length === 0) {
    console.error(`No leavers found in ${args.leavers}`);
    return 1;
  }

  const inputs = [
    { label: `leavers: ${args.leavers} (${leaverRows.length} rows)` },
  ];
  const appIndexes = new Map<string, Map<string, AppAccountRecord>>();
  for (const { app, path } of args.appExports) {
    const rows = parseCsv(readFileSync(path, "utf8"));
    const accounts = rows.map((r) => rowToAccount(app, r));
    appIndexes.set(app, indexAccounts(accounts));
    inputs.push({ label: `app export "${app}": ${path} (${rows.length} rows)` });
  }

  const findings = verifyAll(leavers, appIndexes);

  mkdirSync(args.out, { recursive: true });
  writeFileSync(join(args.out, "findings.csv"), findingsCsv(findings));
  writeFileSync(join(args.out, "evidence.md"), evidenceMarkdown(findings, inputs));

  console.log(terminalSummary(findings));
  console.log(`\nWrote findings.csv, evidence.md to ${args.out}/`);
  return 0;
}

process.exit(main());
