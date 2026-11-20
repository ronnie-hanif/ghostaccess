# ghostaccess — offboarding verification evidence

Generated: 2026-11-20T05:39:44.379Z
Rules version: 1.0

## What was checked

ghostaccess re-read the user list of each app below and matched it, by
normalised email, against the leavers list. This is a read-back
verification: the offboarding ticket records that deactivation was
*requested*; this report records whether the access is actually gone.
ghostaccess is read-only and export-first — it made no API calls,
changed nothing in any app, and stores no secrets.

Inputs:

- leavers: examples/leavers.csv (7 rows)
- app export "github": examples/github.csv (12 rows)
- app export "slack": examples/slack.csv (12 rows)

- Leavers checked: 7
- Checks performed (leaver x app): 15

## Summary

| Result | Count |
| --- | ---: |
| Still active (critical) | 3 |
| Owner blocker (critical) | 1 |
| API access remains (critical) | 1 |
| Dormant but present (warning) | 2 |
| Unverifiable (warning) | 1 |
| Gone — verified (info) | 7 |
| **Total checks** | **15** |

By severity: critical 5 · warning 3 · info 7

## Results by leaver

### Alice Gone (alice.gone@example.com)

Terminated: 2026-10-15 · Offboarding ticket: IT-1001

| App | Result | Severity | Evidence |
| --- | --- | --- | --- |
| github | Gone (verified) | info | Matched account in github export (status=deactivated, role=member, lastActive=2026-10-14). Deactivated, with no API keys, OAuth grants or active sessions — verified gone. |
| slack | Gone (verified) | info | No account with email alice.gone@example.com found in the slack export. |

### Bob Active (bob.active@example.com)

Terminated: 2026-11-10 · Offboarding ticket: IT-1002

| App | Result | Severity | Evidence |
| --- | --- | --- | --- |
| github | Still active | critical | Matched account in github export (status=active, role=member, lastActive=2026-11-19, activeSessions=1). Account is still present and not deactivated. |
| slack | Gone (verified) | info | Matched account in slack export (status=deactivated, role=member, lastActive=2026-11-10). Deactivated, with no API keys, OAuth grants or active sessions — verified gone. |

### Carol Owner (carol.owner@example.com)

Terminated: 2026-11-12 · Offboarding ticket: IT-1003

| App | Result | Severity | Evidence |
| --- | --- | --- | --- |
| github | Owner blocker | critical | Matched account in github export (status=active, role=owner, owner=true, admin=true, lastActive=2026-11-19, activeSessions=1). Account is a workspace/org owner. |
| slack | Still active | critical | Matched account in slack export (status=active, role=admin, admin=true, lastActive=2026-11-19, activeSessions=2). Account is still present and not deactivated. |

### Dave Keys (dave.keys@example.com)

Terminated: 2026-09-30 · Offboarding ticket: IT-1004

| App | Result | Severity | Evidence |
| --- | --- | --- | --- |
| github | API access remains | critical | Matched account in github export (status=deactivated, role=member, lastActive=2026-09-30, apiKeys=true, oauthGrants=2). API keys / OAuth grants are still present. |
| slack | Dormant but present | warning | Matched account in slack export (status=deactivated, role=member, lastActive=2026-09-30, activeSessions=2). Account is deactivated but active sessions remain. |

### Erin Missing (erin.missing@example.com)

Terminated: 2026-11-05 · Offboarding ticket: IT-1005

| App | Result | Severity | Evidence |
| --- | --- | --- | --- |
| github | Gone (verified) | info | No account with email erin.missing@example.com found in the github export. |
| slack | Gone (verified) | info | No account with email erin.missing@example.com found in the slack export. |
| notion | Unverifiable | warning | Expected app "notion" was listed for this leaver, but no --app-export was provided for it. Not checked — this is not a pass. |

### Frank Dormant (frank.dormant@example.com)

Terminated: 2026-10-02 · Offboarding ticket: IT-1006

| App | Result | Severity | Evidence |
| --- | --- | --- | --- |
| github | Gone (verified) | info | Matched account in github export (status=deactivated, role=member, lastActive=2026-10-02). Deactivated, with no API keys, OAuth grants or active sessions — verified gone. |
| slack | Dormant but present | warning | Matched account in slack export (status=deactivated, role=member, lastActive=2026-10-02, activeSessions=3). Account is deactivated but active sessions remain. |

### Heidi Case (Heidi.Case@example.com)

Terminated: 2026-11-15 · Offboarding ticket: IT-1007

| App | Result | Severity | Evidence |
| --- | --- | --- | --- |
| github | Gone (verified) | info | No account with email heidi.case@example.com found in the github export. |
| slack | Still active | critical | Matched account in slack export (status=invited, role=member). Account is still present and not deactivated. |

## Method & assumptions

Classification precedence and assumptions A1–A5 are defined in
`src/verify.ts` and SPEC.md. In short: matching is by normalised email
only (no alias/fuzzy matching — a leaver using a different email in an
app reads as gone there, the known false-negative risk); an expected
app with no export provided is reported as **unverifiable**, never as
a pass; an unrecognised account status is treated as still present,
never as gone; duplicate export rows are merged worst-case.

## Limitations

- This report is only as current as the exports it was run on. Re-run
  on fresh exports at T+24h and T+7d after termination to catch
  delayed deprovisioning and re-created accounts.
- Apps the leaver used but that were never listed in their expected
  apps are out of scope and were not checked.
