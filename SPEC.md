# ghostaccess — SPEC (v0.1)

## Problem

Offboarding tooling records *requests*: a workflow ran, a ticket closed, an
API returned 200 on "deactivate". None of that proves the leaver's access is
gone. Accounts survive because the app wasn't SCIM-enabled on the purchased
plan, because the account owns a workspace (deprovisioning silently no-ops
for owners), or because SSO was disabled while the local account, its
sessions, its API keys and its OAuth grants lived on. ghostaccess is the
missing read-back step: after offboarding, re-read each app's user list and
verify, per leaver and per app, that the access is really gone — and produce
evidence of the verification.

## Design principles

1. **Export-first, read-only.** v0.1 consumes CSV exports only. No app APIs,
   no tokens, no stored secrets, no writes anywhere — and never, in any
   version, an automatic deletion. ghostaccess reports; humans remediate.
2. **Pure verification engine.** All classification logic lives in
   `src/verify.ts` as pure functions, unit-tested per classification. I/O
   (CSV, files, terminal) is at the edges (`src/csv.ts`, `src/report.ts`,
   `src/cli.ts`).
3. **Never silently pass.** Anything ghostaccess could not check is a
   finding (`unverifiable`), not an omission. Anything ambiguous fails
   toward "still present", never toward "gone".
4. **Assumptions are labelled, not hidden.** Every heuristic is numbered
   (A1–A5, below and in `verify.ts`) so a reviewer can disagree precisely.

## Data model

### Input: leavers list (`LeaverRecord`)

| Field | Type | Source column |
| --- | --- | --- |
| email | string | `email` |
| displayName | string | `displayName` |
| terminationDate | string (ISO date) | `terminationDate` |
| ticketId | string | `ticketId` |
| expectedApps | string[] | `expectedApps` (`;`- or `\|`-separated) |

### Input: per-app user export (`AppAccountRecord`)

One uniform schema for every app (A4): `email, displayName, status, role,
isOwner, isAdmin, lastActive, hasApiKeys, oauthGrants, activeSessions`.
`status` is normalised from the raw token (`statusRaw` is kept for
evidence): `active | deactivated | invited | unknown`.

### Output: `Finding`

`{ leaver, app, status, severity, account | null, evidence, recommendedAction }`

Statuses: `still-active`, `owner-blocker`, `dormant-but-present`,
`api-access-remains`, `gone`, `unverifiable`.
Severities: `critical` (owner-blocker, api-access-remains, still-active),
`warning` (dormant-but-present, unverifiable), `info` (gone — a verified
pass that belongs in the evidence pack).

Outputs: `findings.csv` (one row per leaver × app), `evidence.md`
(timestamped audit report), plus a terminal summary with counts by status
and severity.

## Classification precedence (summary — normative text is `src/verify.ts`)

First match wins, per leaver per expected app:

1. No export provided for the app → `unverifiable`.
2. No matching account in the export → `gone`.
3. Matched account `isOwner` → `owner-blocker` (even if deactivated:
   ownership must transfer before removal can complete).
4. `hasApiKeys` or `oauthGrants > 0` → `api-access-remains` (keys/grants
   survive deactivation; checked before still-active because they are the
   artifact that remains even after the account is later closed — the
   account's own status is still recorded in the evidence).
5. Status `active`, `invited`, or `unknown` → `still-active`.
6. Status `deactivated` with `activeSessions > 0` → `dormant-but-present`.
7. Status `deactivated`, no artifacts → `gone` (verified).

## Assumptions

- **A1 — Email-only matching.** Matching is by normalised email (trim +
  lowercase) only. No alias, name, or fuzzy matching in v0.1. A leaver who
  used a different email in an app reads as `gone` there — this is the
  known false-negative risk and the first thing a v0.2 adapter pass should
  reduce (e.g. matching on IdP-linked external IDs where exports carry them).
- **A2 — Status normalisation, fail toward present.** `active/enabled`,
  `deactivated/disabled/suspended/removed/deleted/deprovisioned`,
  `invited/pending` map to the three known statuses. Anything else maps to
  `unknown`, and `unknown` is classified as still present — ghostaccess
  never gives an unrecognised status the benefit of the doubt.
- **A3 — Duplicate rows merge worst-case.** If an export contains multiple
  rows for one email, they merge: owner/admin/keys if *any* row has them,
  grants and sessions summed, the least-deactivated status wins.
- **A4 — Uniform export schema.** Real app exports differ; v0.1 asks the
  operator to reshape them to one schema (fixtures show the shape). A
  column an app can't provide is empty/0/false — which can only lower an
  artifact count, never invent one. Per-app adapters are roadmap.
- **A5 — Scope is the expected-apps list.** A leaver is checked only in the
  apps listed for them. Exports also contain current employees and other
  non-leavers; they are ignored entirely. An app the leaver used but nobody
  listed is out of scope — which is exactly why `unverifiable` exists for
  the listed-but-not-exported case, and why the leavers list should be
  built from the IdP/app inventory, not from memory.

## Non-goals (v0.1)

- No live API calls of any kind (GitHub/Slack/Google connectors are roadmap,
  and will be read-only when they land).
- No remediation: ghostaccess never deactivates accounts, revokes keys or
  grants, kills sessions, transfers ownership, or closes tickets.
- No secret values: it reads flags and counts (`hasApiKeys`, grant counts),
  never key material.
- No database, server, or UI. The CLI *is* the product; the engine would be
  reused unchanged by a scheduler (T+24h / T+7d re-checks) later.
- No real tenant data in the repo: `examples/` is synthetic, end to end.

## Fixture design

`examples/leavers.csv` has 7 synthetic leavers; `examples/github.csv` and
`examples/slack.csv` have 12 accounts each (leavers plus current staff, who
must be ignored). Together they exercise every classification:

- **Alice Gone** — deactivated clean in GitHub, absent in Slack: `gone` ×2.
- **Bob Active** — still `active` in GitHub, deactivated clean in Slack.
- **Carol Owner** — GitHub org **owner** (owner-blocker) and still an active
  Slack admin.
- **Dave Keys** — deactivated in GitHub but API keys + 2 OAuth grants remain;
  deactivated in Slack with 2 sessions still open (dormant).
- **Erin Missing** — gone from GitHub and Slack, but also expects **Notion**,
  for which no export is provided: `unverifiable`.
- **Frank Dormant** — deactivated clean in GitHub; deactivated in Slack with
  3 active sessions.
- **Heidi Case** — leaver email is mixed-case (`Heidi.Case@Example.com`) to
  exercise normalisation; absent in GitHub, still `invited` in Slack.

Expected totals: 15 checks — gone 7, still-active 3, owner-blocker 1,
api-access-remains 1, dormant-but-present 2, unverifiable 1
(critical 5 · warning 3 · info 7).
