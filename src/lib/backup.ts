import * as db from "./db";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import identity from "../appIdentity.json";
import { getAppVersion } from "../constants/config";
import { validateTables, type BackupTables } from "./backupValidation";
import { saveBackupFile } from "./saveBackupFile";
import { recordExport, runAutoExport, turnOnAutoExport } from "./backupStatus";
import { repairedSearchText } from "./noteContent";
import { applyBackupPreferences, readBackupPreferences, validateBackupPreferences, type BackupPreferences } from "./backupPreferences";
import { BackupTooLargeError, MAX_BACKUP_BYTES } from "./backupSize";

type Row = Record<string, unknown>;
type Envelope = { meta: { format: string; version: number; appVersion: string; exportedAt: string; platform: string }; tables: Record<string, Row[] | Row | null>; sequences?: Record<string, number>; preferences?: BackupPreferences };
const TABLES = Object.entries(identity.tables);
const SAFETY = `${identity.id}-safety-backup.json`;
const MAX_BYTES = MAX_BACKUP_BYTES;
let importing = false;

function object(value: unknown): value is Row { return !!value && typeof value === "object" && !Array.isArray(value); }

/** UTF-8 size of `text`, stopping early once it passes `limit`. */
function utf8Length(text: string, limit = Infinity): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes++;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length && text.charCodeAt(index + 1) >= 0xdc00 && text.charCodeAt(index + 1) <= 0xdfff) { bytes += 4; index++; }
    else bytes += 3;
    if (bytes > limit) return bytes;
  }
  return bytes;
}

function exceedsUtf8Limit(text: string): boolean { return utf8Length(text, MAX_BYTES) > MAX_BYTES; }

function attachmentChars(tables: Envelope["tables"]): number {
  const notes = tables.notes;
  return Array.isArray(notes) ? notes.reduce((sum, row) => sum + (typeof row.attachments === "string" ? row.attachments.length : 0), 0) : 0;
}

/** Parse and validate a backup in this app's own format (versions 1 and 2). */
export function parseBackup(json: string): { envelope: { meta: Row; tables: BackupTables }; sequences: Record<string, number>; preferences?: BackupPreferences } {
  if (json.length > MAX_BYTES || exceedsUtf8Limit(json)) throw new Error("Backup exceeds 50 MB");
  const raw: unknown = JSON.parse(json);
  if (!object(raw) || !object(raw.meta) || !object(raw.tables)) throw new Error("Invalid backup");
  if (raw.meta.format !== identity.backupFormat || (raw.meta.version !== 1 && raw.meta.version !== 2)) throw new Error("This backup belongs to another app or an unsupported version");
  const tables: Row = {};
  for (const [key] of TABLES) {
    const value = raw.tables[key];
    if (value === undefined) throw new Error(`Backup does not contain ${identity.title} data (${key})`);
    tables[key] = value;
    if (Array.isArray(value)) {
      const ids = new Set<unknown>();
      for (const row of value) {
        if (!object(row)) throw new Error(`Invalid ${key} row`);
        if (row.id !== undefined) {
          if (!Number.isSafeInteger(row.id) || Number(row.id) <= 0 || ids.has(row.id)) throw new Error(`Invalid or duplicate ${key} ID`);
          ids.add(row.id);
        }
      }
    }
  }
  const checked = validateTables(tables);
  if (!checked.ok) throw new Error(checked.error);
  const sequences: Record<string, number> = {};
  if (raw.sequences !== undefined) {
    if (!object(raw.sequences)) throw new Error("Invalid ID sequences");
    for (const [, table] of TABLES) {
      const value = raw.sequences[table];
      if (value !== undefined) {
        if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error("Invalid ID sequence");
        sequences[table] = Number(value);
      }
    }
  }
  return { envelope: { meta: raw.meta, tables: checked.data }, sequences, preferences: validateBackupPreferences(raw.preferences) };
}

async function snapshot(tx: db.DbExecutor) {
  const tables: Envelope["tables"] = {};
  for (const [key, table] of TABLES) {
    const rows = await tx.query<Row>(`SELECT * FROM ${table}`);
    tables[key] = rows;
  }
  const sequences: Record<string, number> = {};
  for (const row of await tx.query<{ name: string; seq: number }>("SELECT name, seq FROM sqlite_sequence")) {
    if (TABLES.some(([, table]) => table === row.name)) sequences[row.name] = row.seq;
  }
  const preferences = await readBackupPreferences();
  const envelope = { meta: { format: identity.backupFormat, version: 2, appVersion: getAppVersion(), exportedAt: new Date().toISOString(), platform: Platform.OS }, tables, sequences, preferences };
  const json = JSON.stringify(envelope);
  // Explain an oversized export instead of failing with the import validator's message.
  if (json.length > MAX_BYTES || exceedsUtf8Limit(json)) throw new BackupTooLargeError(utf8Length(json), attachmentChars(tables));
  parseBackup(json);
  return { envelope, json };
}

/**
 * Estimated size of the next export without building it. Counts the stored
 * bytes of every column plus JSON keys and punctuation; attachments, which
 * dominate large backups, are plain base64 and need no escaping.
 */
export async function estimateBackupBytes(): Promise<number> {
  let total = 2048; // Envelope metadata, ID sequences and preferences.
  for (const [key, table] of TABLES) {
    const columns = (await db.query<{ name: string }>(`PRAGMA table_info(${table})`)).map(column => column.name);
    total += key.length + 4;
    if (!columns.length) continue;
    const keys = columns.reduce((sum, column) => sum + column.length + 4, 2);
    const values = columns.map(column => `COALESCE(LENGTH(CAST("${column}" AS BLOB)), 4) + 2`).join(" + ");
    const row = await db.get<{ bytes: number | null }>(`SELECT SUM(${values} + ${keys}) AS bytes FROM ${table}`);
    total += Number(row?.bytes ?? 0);
  }
  return total;
}

/** What Android would copy to the cloud: the notes and the copy kept from the last import. */
export async function estimateCloudBytes(): Promise<number> {
  const safety = new File(Paths.document, SAFETY);
  return await estimateBackupBytes() + (safety.exists ? safety.size : 0);
}

export async function buildBackupEnvelope(): Promise<Envelope> {
  return (await db.withTransaction(snapshot)).envelope;
}

async function backupJson(): Promise<string> {
  return (await db.withTransaction(snapshot)).json;
}

export function hasSafetyBackup(): boolean { return new File(Paths.document, SAFETY).exists; }

export async function exportBackupToFile(): Promise<string | null> {
  const uri = await saveBackupFile(`${identity.id}-backup`, backupJson, exportBackup);
  if (uri) recordExport();
  return uri;
}
export const turnOnWeeklyExport = () => turnOnAutoExport(`${identity.id}-backup`, backupJson);
export const autoExportIfDue = () => runAutoExport(`${identity.id}-backup`, backupJson);

export async function exportBackup(): Promise<string> {
  const json = await backupJson();
  const file = new File(Paths.cache, `${identity.id}-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  file.write(json);
  try {
    const exports = Paths.cache.list().filter((entry): entry is File => entry instanceof File && entry.name.startsWith(`${identity.id}-backup-`) && entry.name.endsWith(".json")).sort((a, b) => b.name.localeCompare(a.name));
    for (const stale of exports.slice(3)) stale.delete();
  } catch { /* Cleanup must not invalidate a completed export. */ }
  if (!await Sharing.isAvailableAsync()) throw new Error("File sharing is unavailable.");
  await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: `${identity.title} backup`, UTI: "public.json" });
  return file.uri;
}

export async function readBackupFile(uri: string): Promise<string> {
  const file = new File(uri);
  try {
    if (!file.exists || (file.size !== null && file.size > MAX_BYTES)) throw new Error("Backup is missing or exceeds 50 MB");
    return await file.text();
  } finally {
    if (file.uri.startsWith(`${Paths.cache.uri.replace(/\/$/, "")}/`)) {
      try { file.delete(); } catch { /* A provider may keep the picker copy locked. */ }
    }
  }
}

export function previewBackup(json: string): string {
  const { envelope } = parseBackup(json);
  return TABLES.map(([key]) => {
    const value = envelope.tables[key as keyof typeof envelope.tables];
    return `${key}: ${Array.isArray(value) ? value.length : value ? 1 : 0}`;
  }).join(" · ");
}

async function replace(json: string, recovery: boolean): Promise<{ preferencesRestored: boolean; preferences?: BackupPreferences }> {
  if (importing) throw new Error("A restore is already in progress");
  importing = true;
  try {
    const { envelope, sequences, preferences } = parseBackup(json);
    await db.withTransaction(async tx => {
      if (!recovery) {
        const temp = new File(Paths.document, `${SAFETY}.tmp`);
        temp.write((await snapshot(tx)).json);
        temp.move(new File(Paths.document, SAFETY), { overwrite: true });
      }
      // Children are removed first.
      for (const [, table] of [...TABLES].reverse()) await tx.execute(`DELETE FROM ${table}`);
      for (const [key, table] of TABLES) {
        const value = envelope.tables[key as keyof typeof envelope.tables];
        const rows = Array.isArray(value) ? value : value ? [value] : [];
        const columns = new Set((await tx.query<{ name: string }>(`PRAGMA table_info(${table})`)).map(column => column.name));
        for (const source of rows) {
          const row = { ...source };
          if (table === "notes" && typeof row.content === "string" && row.content) {
            row.plain_text = repairedSearchText(row.content, String(row.plain_text ?? ""));
          }
          const entries = Object.entries(row).filter(([column, value]) => columns.has(column) && value !== undefined);
          if (!entries.length) throw new Error(`Empty ${table} row`);
          await tx.execute(`INSERT INTO ${table} (${entries.map(([column]) => `"${column}"`).join(", ")}) VALUES (${entries.map(() => "?").join(", ")})`, entries.map(([, value]) => value));
        }
      }
      for (const [table, sequence] of Object.entries(sequences)) {
        const existing = await tx.get<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = ?", [table]);
        if (existing) await tx.execute("UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = ?", [sequence, table]);
        else await tx.execute("INSERT INTO sqlite_sequence(name, seq) VALUES (?, ?)", [table, sequence]);
      }
      // Validate the records actually written before committing the replacement.
      await snapshot(tx);
    });
    return { preferencesRestored: await applyBackupPreferences(preferences, true), preferences };
  } finally { importing = false; }
}

export function importBackup(json: string) { return replace(json, false); }
export async function restoreSafetyBackup() {
  const file = new File(Paths.document, SAFETY);
  if (!file.exists) throw new Error("No recovery copy available");
  return replace(await file.text(), true);
}
