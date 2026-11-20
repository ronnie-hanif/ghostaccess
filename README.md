# ghostaccess

**Your leavers left. Their access didn't.**

Every offboarding tool records a *request*: a ticket closed, a workflow run, a
"deactivate" call that returned 200. Almost none of them read back the app's
actual user list to prove the person is gone. ghostaccess is the read-back: it
takes your leavers list and a user export from each app, matches them, and
tells you — per leaver, per app — whether the access is *actually* gone, with
an evidence report you can hand to an auditor.

## Why this exists

Deprovisioning fails quietly, in specific ways:

- **SSO disable ≠ gone.** Turning off SSO in your IdP does not close the local
  app account, and it does nothing to live sessions, personal API keys, or
  OAuth grants the person authorised. Those survive — sometimes for years.
- **SCIM covers a minority of your stack.** Most apps don't offer SCIM on the
  plan you bought, so deprovisioning is a human clicking through admin
  consoles from a checklist — and humans miss apps.
- **Owners can't be deprovisioned.** In many workspace apps, deactivating an
  owner silently no-ops (or is blocked) until ownership is transferred. The
  ticket says done; the owner account is still there.
- **Nobody re-checks.** The ticket closes on the day. Nobody looks at T+24h
  or T+7d to see whether the account reappeared, was never removed, or still
  holds keys.

ghostaccess checks. It's a natural companion to an identity inventory: the
inventory says what access *should* exist; ghostaccess proves what *still*
exists after someone leaves.

## Safety first

- **Read-only.** ghostaccess reads CSV files and writes reports. Nothing else.
- **Export-first.** v0.1 never calls GitHub, Slack, Google, or any other API.
- **Never auto-deletes.** It produces findings for a human to act on. It will
  never deactivate an account, revoke a key, or close a ticket.
- **No secrets.** No tokens, no credentials — it works on exports. (It reads
  *flags* like "has API keys: yes", never the keys themselves.)
- **Unverifiable is a finding, not a pass.** If an expected app's export
  wasn't provided, ghostaccess says so, loudly, per leaver.

## Install & run

Requires Node 18+.

```bash
npm install
npm run build
node dist/cli.js verify \
  --leavers examples/leavers.csv \
  --app-export github=examples/github.csv \
  --app-export slack=examples/slack.csv \
  --out examples/output
```

Against your own data: export your leavers list from your HRIS/ITSM, export
each app's user list from its admin console, and point ghostaccess at them.
App names in `--app-export <app>=...` must match the names in each leaver's
`expectedApps`.

### Input formats

`--leavers` — one row per leaver (see `examples/leavers.csv`):

| Column | Notes |
| --- | --- |
| `email`, `displayName` | As recorded; matching normalises email case/whitespace |
| `terminationDate` | ISO date they left |
| `ticketId` | Offboarding ticket reference, carried into the evidence report |
| `expectedApps` | `;`-separated app names this leaver should be checked in |

`--app-export` — one row per account in that app (uniform schema, see SPEC.md):

| Column | Notes |
| --- | --- |
| `email`, `displayName` | As exported |
| `status` | `active` · `deactivated` · `invited` (variants like `suspended` are normalised; anything unrecognised is treated as still present) |
| `role`, `isOwner`, `isAdmin` | Owner status matters: owners block deprovisioning |
| `lastActive` | ISO date, carried into evidence |
| `hasApiKeys` | `true` if personal API keys/tokens are present |
| `oauthGrants` | Count of OAuth grants / third-party app authorisations |
| `activeSessions` | Count of sessions still open |

## Sample output

Against the synthetic fixture in `examples/` (7 leavers, GitHub + Slack
exports; one leaver also expects Notion, whose export isn't provided):

```
ghostaccess — rules 1.0
7 leavers, 15 checks (leaver x app)

  Still active:            3
  Owner blocker:           1
  API access remains:      1
  Dormant but present:     2
  Unverifiable:            1
  Gone (verified):         7

  By severity:  critical 5  ·  warning 3  ·  info 7
```

Outputs written to `--out`:

- **`findings.csv`** — one row per leaver × app: status, severity, the matched
  account's evidence fields, and the recommended action. This is the
  remediation worklist.
- **`evidence.md`** — a timestamped, audit-style report: who was checked,
  against which export (with row counts), when, and the result per app.
  Built to be attached to a SOC 2 evidence request as proof that offboarding
  was *verified*, not assumed.

## Classifications

| Status | Severity | Meaning |
| --- | --- | --- |
| `owner-blocker` | critical | Still a workspace/org owner — deprovisioning silently no-ops until ownership moves |
| `api-access-remains` | critical | Account may be deactivated, but API keys / OAuth grants are still present |
| `still-active` | critical | Account present and not deactivated (incl. `invited`, and unrecognised statuses) |
| `dormant-but-present` | warning | Deactivated, but active sessions remain |
| `unverifiable` | warning | Expected app had no export provided — explicitly *not* a pass |
| `gone` | info | Not found, or deactivated with no keys, grants, or sessions — verified |

Classification precedence and every assumption behind it (labelled A1–A5)
live in [`src/verify.ts`](src/verify.ts) and [SPEC.md](SPEC.md). Rules are
versioned (`1.0`).

## Development

```bash
npm test            # Vitest — one test per classification + precedence, normalisation, unverifiable path
npm run build       # tsc -> dist/
npm run check:example   # build + run against the synthetic fixture
```

## Roadmap

- **v0.2** — Optional live read-only connectors (Google Workspace, GitHub,
  Slack) alongside the CSV path — read-back straight from the source, still
  never a write.
- **v0.3** — Re-check scheduling: run the same leaver set at T+1h / T+24h /
  T+7d and diff the findings, so "gone" is proven over time, not once.
- **Later** — Join findings back to the offboarding ticket automatically;
  per-app export adapters so real GitHub/Slack/Atlassian exports drop in
  without reshaping to the uniform schema first.

## License

MIT — see [LICENSE](LICENSE).
