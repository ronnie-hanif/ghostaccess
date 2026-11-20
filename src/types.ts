/**
 * Data model for ghostaccess. See SPEC.md for the full description.
 * Everything here is parsed from CSV exports — v0.1 never calls an API.
 */

/** One row of the leavers list (HR / ITSM offboarding record). */
export interface LeaverRecord {
  /** Email as listed; matching is normalised (see verify.ts). */
  email: string;
  displayName: string;
  /** ISO date the person left, as recorded; "" if absent. */
  terminationDate: string;
  /** Offboarding ticket reference (e.g. IT-1001); "" if absent. */
  ticketId: string;
  /**
   * App names the leaver is expected to have had access to. These must
   * match the names given to --app-export on the command line. A leaver is
   * only checked against their expected apps (see SPEC.md, assumption A5).
   */
  expectedApps: string[];
}

/** Account status as exported by an app, normalised to these values. */
export type AccountStatus = "active" | "deactivated" | "invited" | "unknown";

/** One row of a per-app user export, mapped to a uniform schema (A4). */
export interface AppAccountRecord {
  /** App name this row came from (the --app-export key). */
  app: string;
  email: string;
  displayName: string;
  status: AccountStatus;
  /** Raw status token as exported, kept for evidence. */
  statusRaw: string;
  /** Role label as exported (e.g. "member", "admin", "owner"); "" if absent. */
  role: string;
  /** True if the account is a workspace/org owner in this app. */
  isOwner: boolean;
  isAdmin: boolean;
  /** ISO date of last activity as exported; "" if absent. */
  lastActive: string;
  /** True if personal API keys / tokens are flagged present. */
  hasApiKeys: boolean;
  /** Number of OAuth grants / third-party app authorisations present. */
  oauthGrants: number;
  /** Number of active sessions still open. */
  activeSessions: number;
}

export type FindingStatus =
  | "still-active"
  | "owner-blocker"
  | "dormant-but-present"
  | "api-access-remains"
  | "gone"
  | "unverifiable";

export type Severity = "critical" | "warning" | "info";

/** One verification result: a single leaver in a single app. */
export interface Finding {
  leaver: LeaverRecord;
  app: string;
  status: FindingStatus;
  severity: Severity;
  /** The matched account, or null when not found / not checked. */
  account: AppAccountRecord | null;
  /** Human-readable evidence: what was matched, with the fields that decided it. */
  evidence: string;
  recommendedAction: string;
}
