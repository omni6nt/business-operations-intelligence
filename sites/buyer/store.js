// Keeps each company's session in this browser. Only the visitor's own steps are saved, and
// they are checked again when they are read.
import { Session } from "./lib/session.js";

const PREFIX = "countersign:session:";
const OWN = "countersign:own-company";
const SHEET = "countersign:own-sheet";
const CONFIRMED = "countersign:confirmed-sites";
/** What this page last read or wrote, to notice a change made in another tab. */
const known = new Map();

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, text) => { try { localStorage.setItem(key, text); return true; } catch { return false; } };

/** @returns {{ session: Session, problem: string | null }} */
export function load(id, sample) {
  const text = read(PREFIX + id);
  known.set(id, text);
  if (text === null) return { session: new Session(sample), problem: null };
  try {
    return { session: Session.restore(sample, text), problem: null };
  } catch {
    return { session: new Session(sample), problem: "The saved records and history could not be checked, so they were not loaded. Your next step replaces them." };
  }
}
export const changedElsewhere = (id) => read(PREFIX + id) !== known.get(id);
/** Returns false when this browser refuses to keep it. */
export function save(id, session) {
  const text = session.save();
  if (!write(PREFIX + id, text)) return false;
  known.set(id, text);
  return true;
}
/** Returns false when this browser refuses to remove it. */
export function erase(ids) {
  try {
    for (const id of ids) { localStorage.removeItem(PREFIX + id); known.set(id, null); }
    return true;
  } catch { return false; }
}
export const isOurs = (key) => key === null || key.startsWith(PREFIX);

/** A company the visitor loaded from a file. It stays in this browser. */
export const ownCompany = () => { try { return JSON.parse(read(OWN)); } catch { return null; } };
export const keepOwnCompany = (sample) => write(OWN, JSON.stringify(sample));
/** The Google Sheet it follows: { id, gid, about, table, readAt, changedAt }. Null when it was pasted. */
export const ownSheet = () => { try { return JSON.parse(read(SHEET)); } catch { return null; } };
export const keepOwnSheet = (sheet) => write(SHEET, JSON.stringify(sheet));
/** Supplier websites whose address the owner has confirmed on this device. */
export const confirmedSites = () => { try { const list = JSON.parse(read(CONFIRMED)); return Array.isArray(list) ? list : []; } catch { return []; } };
export const confirmSite = (origin) => write(CONFIRMED, JSON.stringify([...new Set([...confirmedSites(), origin])].slice(-50)));
export const savedSteps = (id) => read(PREFIX + id);
export const keepSteps = (id, text) => write(PREFIX + id, text);
export const forgetOwnCompany = () => { try { localStorage.removeItem(OWN); localStorage.removeItem(SHEET); localStorage.removeItem(CONFIRMED); } catch { /* nothing was kept */ } };
