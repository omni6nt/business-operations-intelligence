// Keeps each company's session in this browser. Only the visitor's own steps are saved, and
// they are checked again when they are read.
import { Session } from "./lib/session.js";

const PREFIX = "countersign:session:";
const OWN = "countersign:own-company";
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
export const forgetOwnCompany = () => { try { localStorage.removeItem(OWN); } catch { /* nothing was kept */ } };
