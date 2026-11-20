/**
 * Minimal CSV parse/write + export-row mapping.
 * Hand-rolled on purpose: quoted fields, embedded commas and "" escapes are
 * handled; nothing fancier is needed for HR/app exports, and v0.1 keeps
 * zero runtime dependencies. (Same parser as passready, by design.)
 */

import { normaliseStatus } from "./verify.js";
import type { AppAccountRecord, LeaverRecord } from "./types.js";

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (nonEmpty.length === 0) return [];
  const headers = nonEmpty[0].map((h) => h.trim());
  return nonEmpty.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (r[idx] ?? "").trim();
    });
    return obj;
  });
}

function escapeCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(headers: string[], rows: string[][]): string {
  const lines = [headers.join(",")];
  for (const r of rows) lines.push(r.map(escapeCell).join(","));
  return lines.join("\n") + "\n";
}

function truthy(v: string | undefined): boolean {
  return /^(true|yes|y|1)$/i.test((v ?? "").trim());
}

function toCount(v: string | undefined): number {
  const n = parseInt((v ?? "").trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function splitApps(v: string | undefined): string[] {
  return (v ?? "")
    .split(/[;|]/)
    .map((a) => a.trim())
    .filter(Boolean);
}

/** Map one leavers-file row to a LeaverRecord. */
export function rowToLeaver(row: Record<string, string>): LeaverRecord {
  return {
    email: row["email"] ?? "",
    displayName: row["displayName"] ?? "",
    terminationDate: row["terminationDate"] ?? "",
    ticketId: row["ticketId"] ?? "",
    expectedApps: splitApps(row["expectedApps"]),
  };
}

/** Map one app-export row to an AppAccountRecord (uniform schema, A4). */
export function rowToAccount(
  app: string,
  row: Record<string, string>,
): AppAccountRecord {
  const statusRaw = row["status"] ?? "";
  return {
    app,
    email: row["email"] ?? "",
    displayName: row["displayName"] ?? "",
    status: normaliseStatus(statusRaw),
    statusRaw,
    role: row["role"] ?? "",
    isOwner: truthy(row["isOwner"]),
    isAdmin: truthy(row["isAdmin"]),
    lastActive: row["lastActive"] ?? "",
    hasApiKeys: truthy(row["hasApiKeys"]),
    oauthGrants: toCount(row["oauthGrants"]),
    activeSessions: toCount(row["activeSessions"]),
  };
}
