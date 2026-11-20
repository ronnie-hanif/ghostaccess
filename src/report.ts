import { toCsv } from "./csv.js";
import { RULES_VERSION, severityCounts, summarise } from "./verify.js";
import type { Finding, FindingStatus } from "./types.js";

export const STATUS_LABELS: Record<FindingStatus, string> = {
  "still-active": "Still active",
  "owner-blocker": "Owner blocker",
  "api-access-remains": "API access remains",
  "dormant-but-present": "Dormant but present",
  unverifiable: "Unverifiable",
  gone: "Gone (verified)",
};

/** One row per leaver × app — the remediation worklist. */
export function findingsCsv(findings: Finding[]): string {
  return toCsv(
    [
      "leaverEmail",
      "displayName",
      "terminationDate",
      "ticketId",
      "app",
      "status",
      "severity",
      "accountStatus",
      "role",
      "isOwner",
      "isAdmin",
      "lastActive",
      "hasApiKeys",
      "oauthGrants",
      "activeSessions",
      "evidence",
      "recommendedAction",
    ],
    findings.map((f) => [
      f.leaver.email,
      f.leaver.displayName,
      f.leaver.terminationDate,
      f.leaver.ticketId,
      f.app,
      f.status,
      f.severity,
      f.account ? f.account.statusRaw || f.account.status : "",
      f.account?.role ?? "",
      f.account ? String(f.account.isOwner) : "",
      f.account ? String(f.account.isAdmin) : "",
      f.account?.lastActive ?? "",
      f.account ? String(f.account.hasApiKeys) : "",
      f.account ? String(f.account.oauthGrants) : "",
      f.account ? String(f.account.activeSessions) : "",
      f.evidence,
      f.recommendedAction,
    ]),
  );
}

export function terminalSummary(findings: Finding[]): string {
  const c = summarise(findings);
  const s = severityCounts(findings);
  const leavers = new Set(findings.map((f) => f.leaver.email.toLowerCase())).size;
  const lines = [
    `ghostaccess — rules ${RULES_VERSION}`,
    `${leavers} leavers, ${findings.length} checks (leaver x app)`,
    "",
    `  Still active:            ${c["still-active"]}`,
    `  Owner blocker:           ${c["owner-blocker"]}`,
    `  API access remains:      ${c["api-access-remains"]}`,
    `  Dormant but present:     ${c["dormant-but-present"]}`,
    `  Unverifiable:            ${c.unverifiable}`,
    `  Gone (verified):         ${c.gone}`,
    "",
    `  By severity:  critical ${s.critical}  ·  warning ${s.warning}  ·  info ${s.info}`,
  ];
  return lines.join("\n");
}

export interface EvidenceInput {
  /** Description of an input file, e.g. "leavers: examples/leavers.csv (7 rows)". */
  label: string;
}

/**
 * Timestamped, audit-style evidence report — the file you attach to a
 * SOC 2 evidence request to show offboarding was *verified*, not assumed.
 */
export function evidenceMarkdown(
  findings: Finding[],
  inputs: EvidenceInput[],
  generatedAt: Date = new Date(),
): string {
  const c = summarise(findings);
  const s = severityCounts(findings);
  const leaverEmails = [...new Set(findings.map((f) => f.leaver.email.toLowerCase()))];
  const out: string[] = [
    "# ghostaccess — offboarding verification evidence",
    "",
    `Generated: ${generatedAt.toISOString()}`,
    `Rules version: ${RULES_VERSION}`,
    "",
    "## What was checked",
    "",
    "ghostaccess re-read the user list of each app below and matched it, by",
    "normalised email, against the leavers list. This is a read-back",
    "verification: the offboarding ticket records that deactivation was",
    "*requested*; this report records whether the access is actually gone.",
    "ghostaccess is read-only and export-first — it made no API calls,",
    "changed nothing in any app, and stores no secrets.",
    "",
    "Inputs:",
    "",
    ...inputs.map((i) => `- ${i.label}`),
    "",
    `- Leavers checked: ${leaverEmails.length}`,
    `- Checks performed (leaver x app): ${findings.length}`,
    "",
    "## Summary",
    "",
    "| Result | Count |",
    "| --- | ---: |",
    `| Still active (critical) | ${c["still-active"]} |`,
    `| Owner blocker (critical) | ${c["owner-blocker"]} |`,
    `| API access remains (critical) | ${c["api-access-remains"]} |`,
    `| Dormant but present (warning) | ${c["dormant-but-present"]} |`,
    `| Unverifiable (warning) | ${c.unverifiable} |`,
    `| Gone — verified (info) | ${c.gone} |`,
    `| **Total checks** | **${findings.length}** |`,
    "",
    `By severity: critical ${s.critical} · warning ${s.warning} · info ${s.info}`,
    "",
    "## Results by leaver",
    "",
  ];

  for (const email of leaverEmails) {
    const rows = findings.filter((f) => f.leaver.email.toLowerCase() === email);
    const l = rows[0].leaver;
    out.push(
      `### ${l.displayName} (${l.email})`,
      "",
      `Terminated: ${l.terminationDate || "—"} · Offboarding ticket: ${l.ticketId || "—"}`,
      "",
      "| App | Result | Severity | Evidence |",
      "| --- | --- | --- | --- |",
    );
    for (const f of rows) {
      out.push(
        `| ${f.app} | ${STATUS_LABELS[f.status]} | ${f.severity} | ${f.evidence.replace(/\|/g, "/")} |`,
      );
    }
    out.push("");
  }

  out.push(
    "## Method & assumptions",
    "",
    "Classification precedence and assumptions A1–A5 are defined in",
    "`src/verify.ts` and SPEC.md. In short: matching is by normalised email",
    "only (no alias/fuzzy matching — a leaver using a different email in an",
    "app reads as gone there, the known false-negative risk); an expected",
    "app with no export provided is reported as **unverifiable**, never as",
    "a pass; an unrecognised account status is treated as still present,",
    "never as gone; duplicate export rows are merged worst-case.",
    "",
    "## Limitations",
    "",
    "- This report is only as current as the exports it was run on. Re-run",
    "  on fresh exports at T+24h and T+7d after termination to catch",
    "  delayed deprovisioning and re-created accounts.",
    "- Apps the leaver used but that were never listed in their expected",
    "  apps are out of scope and were not checked.",
    "",
  );
  return out.join("\n");
}
