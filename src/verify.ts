/**
 * ghostaccess verification engine — PURE functions, no I/O.
 * Unit-tested in test/verify.test.ts.
 *
 * The idea, in one line: an offboarding ticket records a *request* to
 * deactivate someone. This engine reads back the app's actual user list
 * and proves whether the leaver is really gone.
 *
 * RULES_VERSION: "1.0" — bump when classification precedence or the
 * status mapping changes, and re-run the tests.
 *
 * ---------------------------------------------------------------------------
 * CLASSIFICATION PRECEDENCE (first match wins, per leaver per app):
 *
 *   1. unverifiable        No export was provided for an expected app.
 *                          An explicit finding — NEVER a silent pass.
 *   2. gone                No matching account in the export.
 *   3. owner-blocker       Matched account is a workspace/org owner.
 *                          Deprovisioning silently no-ops for owners in
 *                          many apps (the account can't be removed until
 *                          ownership is transferred), so this is checked
 *                          before everything else about the account —
 *                          even a "deactivated" owner still blocks.
 *   4. api-access-remains  API keys flagged present, or OAuth grants > 0.
 *                          Keys and grants survive account deactivation;
 *                          they are checked before still-active because
 *                          they are the artifact that remains even after
 *                          the account itself is later closed. The
 *                          account's own status is still in the evidence.
 *   5. still-active        Account status is active or invited — or the
 *                          status token is unrecognised (A2: unknown is
 *                          never given the benefit of the doubt).
 *   6. dormant-but-present Account is deactivated, but active sessions
 *                          remain open against it.
 *   7. gone                Account is deactivated and no keys, grants or
 *                          sessions remain — verified gone.
 *
 * Severities: owner-blocker / api-access-remains / still-active are
 * critical; dormant-but-present / unverifiable are warnings; gone is
 * info (a verified pass — it belongs in the evidence pack, not an alert).
 * ---------------------------------------------------------------------------
 * ASSUMPTIONS (labelled, because a verifier that hides them is worse
 * than one that states them):
 *
 * A1. Matching is by normalised email only (trim + lowercase). v0.1 does
 *     no alias, name, or fuzzy matching: a leaver who used a different
 *     email in an app will read as "gone" there. Labelled loudly because
 *     it is the known false-negative risk — see SPEC.md.
 * A2. Status tokens are normalised (active/enabled, deactivated/disabled/
 *     suspended/removed, invited/pending). Anything unrecognised maps to
 *     "unknown" and is treated as still present, never as gone.
 * A3. Duplicate rows for one email in an export are merged worst-case:
 *     owner/admin/keys if ANY row has them, grants/sessions summed,
 *     active beats deactivated. An export should never contain dupes;
 *     if it does, ghostaccess believes the worst row.
 * A4. All app exports are mapped to one uniform schema (status, owner,
 *     admin, lastActive, api keys, OAuth grants, sessions). Real exports
 *     differ per app; a column an app doesn't provide is empty/0/false,
 *     which can only lower an artifact count, never invent one.
 * A5. Scope is the leaver's expected-apps list. Accounts a leaver has in
 *     apps nobody listed are out of scope for that leaver — and exports
 *     also contain current employees, who are ignored entirely: only
 *     leavers are verified.
 * ---------------------------------------------------------------------------
 */

import type {
  AccountStatus,
  AppAccountRecord,
  Finding,
  FindingStatus,
  LeaverRecord,
} from "./types.js";

export const RULES_VERSION = "1.0";

/** Normalise an email for matching (assumption A1). */
export function normaliseEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Normalise an exported status token (assumption A2). */
export function normaliseStatus(raw: string): AccountStatus {
  const t = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["active", "enabled", "member", "confirmed"].includes(t)) return "active";
  if (
    ["deactivated", "disabled", "suspended", "removed", "deleted", "deprovisioned"].includes(t)
  )
    return "deactivated";
  if (["invited", "pending", "invitation_pending", "not_accepted"].includes(t))
    return "invited";
  return "unknown";
}

/** Merge duplicate rows for one account, worst-case (assumption A3). */
export function mergeAccounts(rows: AppAccountRecord[]): AppAccountRecord {
  const first = rows[0];
  const statusRank: Record<AccountStatus, number> = {
    active: 3,
    invited: 2,
    unknown: 2,
    deactivated: 1,
  };
  const merged: AppAccountRecord = { ...first };
  for (const r of rows.slice(1)) {
    if (statusRank[r.status] > statusRank[merged.status]) {
      merged.status = r.status;
      merged.statusRaw = r.statusRaw;
    }
    merged.isOwner = merged.isOwner || r.isOwner;
    merged.isAdmin = merged.isAdmin || r.isAdmin;
    merged.hasApiKeys = merged.hasApiKeys || r.hasApiKeys;
    merged.oauthGrants += r.oauthGrants;
    merged.activeSessions += r.activeSessions;
    if (r.lastActive > merged.lastActive) merged.lastActive = r.lastActive;
    if (!merged.role && r.role) merged.role = r.role;
  }
  return merged;
}

/** Index one app's accounts by normalised email, merging duplicates. */
export function indexAccounts(
  accounts: AppAccountRecord[],
): Map<string, AppAccountRecord> {
  const byEmail = new Map<string, AppAccountRecord[]>();
  for (const a of accounts) {
    const key = normaliseEmail(a.email);
    const list = byEmail.get(key) ?? [];
    list.push(a);
    byEmail.set(key, list);
  }
  const index = new Map<string, AppAccountRecord>();
  for (const [key, rows] of byEmail) {
    index.set(key, rows.length === 1 ? rows[0] : mergeAccounts(rows));
  }
  return index;
}

function describeAccount(a: AppAccountRecord): string {
  const bits = [
    `status=${a.statusRaw || a.status}`,
    a.role ? `role=${a.role}` : "",
    a.isOwner ? "owner=true" : "",
    a.isAdmin ? "admin=true" : "",
    a.lastActive ? `lastActive=${a.lastActive}` : "",
    a.hasApiKeys ? "apiKeys=true" : "",
    a.oauthGrants > 0 ? `oauthGrants=${a.oauthGrants}` : "",
    a.activeSessions > 0 ? `activeSessions=${a.activeSessions}` : "",
  ].filter(Boolean);
  return bits.join(", ");
}

const ACTIONS: Record<FindingStatus, string> = {
  "owner-blocker":
    "Transfer workspace/org ownership to a current employee first, then deactivate — deprovisioning silently no-ops while this account owns the workspace.",
  "api-access-remains":
    "Revoke the API keys and OAuth grants explicitly; they survive account deactivation. Then re-verify.",
  "still-active":
    "Deactivate the account in this app now and re-verify. Disabling SSO alone does not close app accounts, sessions, keys or grants.",
  "dormant-but-present":
    "Account is deactivated but sessions/artifacts remain — force sign-out / revoke sessions in the app, then re-verify.",
  unverifiable:
    "No export was provided for this app, so access could NOT be verified. Export the app's user list and re-run; do not close the offboarding ticket on this app yet.",
  gone: "None — verified gone in this app.",
};

/** Classify one leaver in one app. `account` is the merged match, or null. */
export function classifyFinding(
  leaver: LeaverRecord,
  app: string,
  account: AppAccountRecord | null,
  exportProvided: boolean,
): Finding {
  const base = { leaver, app, account };

  if (!exportProvided) {
    return {
      ...base,
      account: null,
      status: "unverifiable",
      severity: "warning",
      evidence: `Expected app "${app}" was listed for this leaver, but no --app-export was provided for it. Not checked — this is not a pass.`,
      recommendedAction: ACTIONS.unverifiable,
    };
  }

  if (account === null) {
    return {
      ...base,
      status: "gone",
      severity: "info",
      evidence: `No account with email ${normaliseEmail(leaver.email)} found in the ${app} export.`,
      recommendedAction: ACTIONS.gone,
    };
  }

  const desc = describeAccount(account);

  if (account.isOwner) {
    return {
      ...base,
      status: "owner-blocker",
      severity: "critical",
      evidence: `Matched account in ${app} export (${desc}). Account is a workspace/org owner.`,
      recommendedAction: ACTIONS["owner-blocker"],
    };
  }

  if (account.hasApiKeys || account.oauthGrants > 0) {
    return {
      ...base,
      status: "api-access-remains",
      severity: "critical",
      evidence: `Matched account in ${app} export (${desc}). API keys / OAuth grants are still present.`,
      recommendedAction: ACTIONS["api-access-remains"],
    };
  }

  if (account.status === "active" || account.status === "invited" || account.status === "unknown") {
    return {
      ...base,
      status: "still-active",
      severity: "critical",
      evidence: `Matched account in ${app} export (${desc}). Account is still present and not deactivated.`,
      recommendedAction: ACTIONS["still-active"],
    };
  }

  // status === "deactivated" from here on.
  if (account.activeSessions > 0) {
    return {
      ...base,
      status: "dormant-but-present",
      severity: "warning",
      evidence: `Matched account in ${app} export (${desc}). Account is deactivated but active sessions remain.`,
      recommendedAction: ACTIONS["dormant-but-present"],
    };
  }

  return {
    ...base,
    status: "gone",
    severity: "info",
    evidence: `Matched account in ${app} export (${desc}). Deactivated, with no API keys, OAuth grants or active sessions — verified gone.`,
    recommendedAction: ACTIONS.gone,
  };
}

/**
 * Verify one leaver against every app in their expected-apps list.
 * `appIndexes` maps app name -> indexed accounts for each provided export.
 */
export function verifyLeaver(
  leaver: LeaverRecord,
  appIndexes: Map<string, Map<string, AppAccountRecord>>,
): Finding[] {
  if (leaver.expectedApps.length === 0) {
    return [
      {
        leaver,
        app: "(none listed)",
        status: "unverifiable",
        severity: "warning",
        account: null,
        evidence:
          "This leaver's row lists no expected apps, so nothing could be checked. Not a pass.",
        recommendedAction:
          "List the apps this leaver had access to in the leavers file and re-run.",
      },
    ];
  }
  return leaver.expectedApps.map((app) => {
    const index = appIndexes.get(app);
    if (index === undefined) return classifyFinding(leaver, app, null, false);
    const account = index.get(normaliseEmail(leaver.email)) ?? null;
    return classifyFinding(leaver, app, account, true);
  });
}

export function verifyAll(
  leavers: LeaverRecord[],
  appIndexes: Map<string, Map<string, AppAccountRecord>>,
): Finding[] {
  return leavers.flatMap((l) => verifyLeaver(l, appIndexes));
}

/** Status counts in a stable, worst-first order. */
export function summarise(findings: Finding[]): Record<FindingStatus, number> {
  const counts: Record<FindingStatus, number> = {
    "still-active": 0,
    "owner-blocker": 0,
    "api-access-remains": 0,
    "dormant-but-present": 0,
    unverifiable: 0,
    gone: 0,
  };
  for (const f of findings) counts[f.status]++;
  return counts;
}

export function severityCounts(findings: Finding[]): Record<string, number> {
  const counts = { critical: 0, warning: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  return counts;
}
