// Keeping a design between visits (Dalton 2026-12-05: "exports don't save layers or cut colors", "it doesn't
// save if you close tab"). The colour choices were always saved, but the lines a student sees come from the
// server, and with no class phrase in a new tab the page had nothing to draw them with: every layer said
// "not in design", the colour list was empty and the design showed as faint grey outlines. So the server's
// last drawing of each part (its lines by colour, and the colours its file has) is kept with the design:
// in this browser and in the .uml file. The server's next answer replaces it as usual.
//
// The browser copy goes to IndexedDB, which holds far more than localStorage's ~5 MB (a big floor plan did
// not fit, so a reload brought back an older copy). No DOM here beyond indexedDB, so Node tests load it.

import type { OpKind } from '../../shared/contracts';

const RUN_ORDER: readonly OpKind[] = ['engrave', 'score', 'cut']; // web/src/ops.ts; no import, for Node tests

export type Pt = [number, number];
export interface KeptView {
  box: [number, number, number, number];
  layers: { kind: OpKind; paths: Pt[][]; groups?: number[] }[];
  unassigned?: Pt[][];
}
export type KeptColour = { key: string; kind: OpKind | null };
/** By part id: the server's drawing of that part, and the colours its file has (files only). */
export interface Kept { views: Record<string, KeptView>; colours: Record<string, KeptColour[]> }

/** Points kept at most: in a .uml file (it gets passed around) and in this browser. Beyond it, nothing is
 *  kept and the design waits for the server, as before. */
export const KEEP_POINTS_FILE = 250_000;
export const KEEP_POINTS_BROWSER = 400_000; // packed on every autosave: ~40 ms here per 250k, slower on a Chromebook

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r2 = (v: number) => Math.round(v * 100) / 100; // 0.01 mm is plenty for the screen

function cleanPath(p: unknown, max: { left: number }): Pt[] | null {
  if (!Array.isArray(p)) return null;
  const out: Pt[] = [];
  for (const q of p) {
    if (!Array.isArray(q) || q.length !== 2 || !fin(q[0]) || !fin(q[1])) return null;
    out.push([r2(q[0]), r2(q[1])]);
  }
  max.left -= out.length;
  return max.left < 0 ? null : out;
}

/** A kept view that is exactly what drawing it needs, or null (a damaged or edited file must not break the
 *  page). `max.left` counts the points still allowed and goes down. */
export function cleanView(v: unknown, max: { left: number }): KeptView | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const b = o.box;
  if (!Array.isArray(b) || b.length !== 4 || !b.every(fin)) return null;
  if (!Array.isArray(o.layers)) return null;
  const layers: KeptView['layers'] = [];
  for (const l of o.layers as unknown[]) {
    const L = l as Record<string, unknown> | null;
    if (!L || !RUN_ORDER.includes(L.kind as OpKind) || !Array.isArray(L.paths)) return null;
    const paths: Pt[][] = [];
    for (const p of L.paths) { const c = cleanPath(p, max); if (!c) return null; paths.push(c); }
    const layer: KeptView['layers'][number] = { kind: L.kind as OpKind, paths };
    if (L.groups !== undefined && L.groups !== null) { // the server sends null for no groups
      if (!Array.isArray(L.groups) || L.groups.length !== paths.length || !L.groups.every((g) => Number.isInteger(g))) return null;
      layer.groups = L.groups as number[];
    }
    layers.push(layer);
  }
  const out: KeptView = { box: b.map(r2) as KeptView['box'], layers };
  if (o.unassigned !== undefined) {
    if (!Array.isArray(o.unassigned)) return null;
    const un: Pt[][] = [];
    for (const p of o.unassigned) { const c = cleanPath(p, max); if (!c) return null; un.push(c); }
    out.unassigned = un;
  }
  return out;
}

/** A kept colour list, or null. */
export function cleanColours(v: unknown): KeptColour[] | null {
  if (!Array.isArray(v) || v.length > 10_000) return null;
  const out: KeptColour[] = [];
  for (const c of v) {
    const o = c as Record<string, unknown> | null;
    if (!o || typeof o.key !== 'string' || o.key.length > 300) return null;
    if (o.kind !== null && !RUN_ORDER.includes(o.kind as OpKind)) return null;
    out.push({ key: o.key, kind: o.kind as OpKind | null });
  }
  return out;
}

/** The kept part of a saved design, cleaned; points past `maxPoints` leave the rest out. */
export function cleanKept(v: unknown, maxPoints: number): Kept {
  const out: Kept = { views: {}, colours: {} };
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return out;
  const max = { left: maxPoints };
  for (const [id, view] of Object.entries((o.views && typeof o.views === 'object' ? o.views : {}) as Record<string, unknown>)) {
    const c = cleanView(view, max);
    if (c) out.views[id] = c;
    if (max.left < 0) break;
  }
  for (const [id, list] of Object.entries((o.colours && typeof o.colours === 'object' ? o.colours : {}) as Record<string, unknown>)) {
    const c = cleanColours(list);
    if (c) out.colours[id] = c;
  }
  return out;
}

/** What to keep of the parts now on screen: only server drawings (not grey sketches), all or nothing
 *  under `maxPoints`, so a kept design is never half coloured. */
export function packKept(
  parts: { id: number }[],
  viewOf: (id: number) => { box: number[] | null; layers: KeptView['layers']; unassigned?: Pt[][]; sketch?: unknown } | null,
  coloursOf: (id: number) => KeptColour[] | null,
  maxPoints: number,
): Kept | null {
  const out: Kept = { views: {}, colours: {} };
  const max = { left: maxPoints };
  for (const p of parts) {
    const v = viewOf(p.id);
    if (v && v.box && !v.sketch) {
      const c = cleanView({ box: v.box, layers: v.layers, ...(v.unassigned?.length ? { unassigned: v.unassigned } : {}) }, max);
      if (max.left < 0) return null;
      if (c) out.views[p.id] = c;
    }
    const cols = coloursOf(p.id);
    if (cols?.length) out.colours[p.id] = cols;
  }
  return Object.keys(out.views).length || Object.keys(out.colours).length ? out : null;
}

// ---------- IndexedDB: one store of keys and values ----------

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open('uploadmylaser', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('blocked'));
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function idbGet(key: string): Promise<unknown> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction('kv', 'readonly').objectStore('kv').get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
