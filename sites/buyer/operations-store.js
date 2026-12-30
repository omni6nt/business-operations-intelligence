// Keeps each company's session in this browser. Only the visitor's own steps are saved, and
// they are checked again when they are read.
import { Session } from "./lib/session.js";

const PREFIX = "business-operations:session:";
/** What this page last read or wrote, to notice a change made in another tab. */
const known = new Map();

const read = (id) => { try { return localStorage.getItem(PREFIX + id); } catch { return null; } };

/** @returns {{ session: Session, problem: string | null }} */
export function load(id, sample) {
  const text = read(id);
  known.set(id, text);
  if (text === null) return { session: new Session(sample), problem: null };
  try {
    return { session: Session.restore(sample, text), problem: null };
  } catch {
    return { session: new Session(sample), problem: "The saved records and history could not be checked, so they were not loaded. Your next step replaces them." };
  }
}
export const changedElsewhere = (id) => read(id) !== known.get(id);

/** Returns false when this browser refuses to keep it. */
export function save(id, session) {
  try {
    localStorage.setItem(PREFIX + id, session.save());
    known.set(id, session.save());
    return true;
  } catch { return false; }
}
/** Returns false when this browser refuses to remove it. */
export function erase(ids) {
  try {
    for (const id of ids) { localStorage.removeItem(PREFIX + id); known.set(id, null); }
    return true;
  } catch { return false; }
}
export const isOurs = (key) => key === null || key.startsWith(PREFIX);
