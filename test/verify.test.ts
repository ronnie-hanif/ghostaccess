import { describe, expect, it } from "vitest";
import { parseCsv, rowToAccount, rowToLeaver } from "../src/csv.js";
import {
  classifyFinding,
  indexAccounts,
  normaliseEmail,
  normaliseStatus,
  summarise,
  verifyAll,
  verifyLeaver,
} from "../src/verify.js";
import type { AppAccountRecord, LeaverRecord } from "../src/types.js";

function leaver(partial: Partial<LeaverRecord>): LeaverRecord {
  return {
    email: "test@example.com",
    displayName: "Test Leaver",
    terminationDate: "2026-11-01",
    ticketId: "IT-9999",
    expectedApps: ["github"],
    ...partial,
  };
}

function account(partial: Partial<AppAccountRecord>): AppAccountRecord {
  return {
    app: "github",
    email: "test@example.com",
    displayName: "Test Leaver",
    status: "active",
    statusRaw: "active",
    role: "member",
    isOwner: false,
    isAdmin: false,
    lastActive: "2026-11-01",
    hasApiKeys: false,
    oauthGrants: 0,
    activeSessions: 0,
    ...partial,
  };
}

describe("normalisation", () => {
  it("normalises emails: trim + lowercase", () => {
    expect(normaliseEmail("  Heidi.Case@Example.COM ")).toBe("heidi.case@example.com");
    expect(normaliseEmail("bob@example.com")).toBe("bob@example.com");
  });

  it("matches a leaver to an account despite case differences", () => {
    const idx = indexAccounts([account({ email: "heidi.case@example.com" })]);
    const findings = verifyLeaver(leaver({ email: "Heidi.Case@Example.com" }), new Map([["github", idx]]));
    expect(findings[0].status).toBe("still-active");
  });

  it("normalises status token variants", () => {
    expect(normaliseStatus("Active")).toBe("active");
    expect(normaliseStatus("deactivated")).toBe("deactivated");
    expect(normaliseStatus("Suspended")).toBe("deactivated");
    expect(normaliseStatus("invited")).toBe("invited");
    expect(normaliseStatus("something-else")).toBe("unknown");
  });
});

describe("classifications", () => {
  it("gone: leaver not found in the export", () => {
    const f = classifyFinding(leaver({}), "github", null, true);
    expect(f.status).toBe("gone");
    expect(f.severity).toBe("info");
  });

  it("gone: deactivated account with no keys, grants or sessions is verified gone", () => {
    const f = classifyFinding(leaver({}), "github", account({ status: "deactivated", statusRaw: "deactivated" }), true);
    expect(f.status).toBe("gone");
    expect(f.severity).toBe("info");
  });

  it("still-active: active account, critical", () => {
    const f = classifyFinding(leaver({}), "github", account({}), true);
    expect(f.status).toBe("still-active");
    expect(f.severity).toBe("critical");
  });

  it("still-active: invited account was never removed", () => {
    const f = classifyFinding(leaver({}), "slack", account({ app: "slack", status: "invited", statusRaw: "invited" }), true);
    expect(f.status).toBe("still-active");
  });

  it("still-active: unrecognised status is never given the benefit of the doubt (A2)", () => {
    const f = classifyFinding(leaver({}), "github", account({ status: "unknown", statusRaw: "provisioned-weirdly" }), true);
    expect(f.status).toBe("still-active");
    expect(f.severity).toBe("critical");
  });

  it("owner-blocker: active owner, critical", () => {
    const f = classifyFinding(leaver({}), "github", account({ isOwner: true, role: "owner" }), true);
    expect(f.status).toBe("owner-blocker");
    expect(f.severity).toBe("critical");
  });

  it("owner-blocker beats deactivated: a deactivated owner still blocks", () => {
    const f = classifyFinding(
      leaver({}),
      "github",
      account({ status: "deactivated", statusRaw: "deactivated", isOwner: true }),
      true,
    );
    expect(f.status).toBe("owner-blocker");
  });

  it("api-access-remains: deactivated account whose API keys survive", () => {
    const f = classifyFinding(
      leaver({}),
      "github",
      account({ status: "deactivated", statusRaw: "deactivated", hasApiKeys: true }),
      true,
    );
    expect(f.status).toBe("api-access-remains");
    expect(f.severity).toBe("critical");
  });

  it("api-access-remains: OAuth grants alone are enough", () => {
    const f = classifyFinding(
      leaver({}),
      "github",
      account({ status: "deactivated", statusRaw: "deactivated", oauthGrants: 2 }),
      true,
    );
    expect(f.status).toBe("api-access-remains");
  });

  it("precedence: owner-blocker beats api-access-remains", () => {
    const f = classifyFinding(leaver({}), "github", account({ isOwner: true, hasApiKeys: true, oauthGrants: 3 }), true);
    expect(f.status).toBe("owner-blocker");
  });

  it("dormant-but-present: deactivated account with sessions still open, warning", () => {
    const f = classifyFinding(
      leaver({}),
      "slack",
      account({ app: "slack", status: "deactivated", statusRaw: "deactivated", activeSessions: 3 }),
      true,
    );
    expect(f.status).toBe("dormant-but-present");
    expect(f.severity).toBe("warning");
  });

  it("unverifiable: expected app with no export is an explicit finding, never a pass", () => {
    const f = classifyFinding(leaver({}), "notion", null, false);
    expect(f.status).toBe("unverifiable");
    expect(f.severity).toBe("warning");
    expect(f.evidence).toMatch(/not a pass/i);
  });

  it("unverifiable: leaver with no expected apps listed", () => {
    const findings = verifyLeaver(leaver({ expectedApps: [] }), new Map());
    expect(findings).toHaveLength(1);
    expect(findings[0].status).toBe("unverifiable");
  });
});

describe("duplicate rows merge worst-case (A3)", () => {
  it("an active duplicate beats a deactivated one, artifacts combine", () => {
    const idx = indexAccounts([
      account({ status: "deactivated", statusRaw: "deactivated", activeSessions: 1 }),
      account({ status: "active", statusRaw: "active", hasApiKeys: true }),
    ]);
    const merged = idx.get("test@example.com");
    expect(merged?.status).toBe("active");
    expect(merged?.hasApiKeys).toBe(true);
    expect(merged?.activeSessions).toBe(1);
  });
});

describe("verifyAll over a mini fixture", () => {
  it("produces one finding per leaver x expected app with expected counts", () => {
    const leavers = [
      leaver({ email: "a@example.com", expectedApps: ["github", "slack"] }),
      leaver({ email: "b@example.com", expectedApps: ["github", "notion"] }),
    ];
    const github = indexAccounts([
      account({ email: "a@example.com", status: "deactivated", statusRaw: "deactivated" }),
      account({ email: "b@example.com", isOwner: true }),
    ]);
    const slack = indexAccounts([account({ app: "slack", email: "a@example.com" })]);
    const findings = verifyAll(leavers, new Map([["github", github], ["slack", slack]]));
    expect(findings).toHaveLength(4);
    const counts = summarise(findings);
    expect(counts.gone).toBe(1); // a in github, deactivated clean
    expect(counts["still-active"]).toBe(1); // a in slack
    expect(counts["owner-blocker"]).toBe(1); // b in github
    expect(counts.unverifiable).toBe(1); // b in notion, no export
  });

  it("only checks expected apps — current employees in exports are ignored", () => {
    const github = indexAccounts([account({ email: "current@example.com" })]);
    const findings = verifyAll([leaver({})], new Map([["github", github]]));
    expect(findings).toHaveLength(1);
    expect(findings[0].status).toBe("gone");
  });
});

describe("csv mapping", () => {
  it("parses leavers and accounts from CSV text, including ';' app lists", () => {
    const leavers = parseCsv(
      "email,displayName,terminationDate,ticketId,expectedApps\n" +
        "a@example.com,A,2026-11-01,IT-1,github;slack\n",
    ).map(rowToLeaver);
    expect(leavers[0].expectedApps).toEqual(["github", "slack"]);

    const accounts = parseCsv(
      "email,status,isOwner,hasApiKeys,oauthGrants,activeSessions\n" +
        "a@example.com,deactivated,false,true,2,0\n",
    ).map((r) => rowToAccount("github", r));
    expect(accounts[0].status).toBe("deactivated");
    expect(accounts[0].hasApiKeys).toBe(true);
    expect(accounts[0].oauthGrants).toBe(2);
  });
});
