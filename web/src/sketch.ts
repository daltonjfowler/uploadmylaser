// In-browser previews, so the tools work before the class phrase is entered (or while the server
// works). Boxes and circles are exact. Text and SVG files are close. DXF shows a grey outline of its lines
// (dxf.ts). The server's preview replaces these as soon as it arrives.
import type { ColorChoice, DxfUnits, OpKind, PartExtras, Placement, TextSpec } from '../../shared/contracts';
import { TEXT_FONTS } from '../../shared/contracts';
import { OP_COLORS, UNSURE } from './ops';
import { sketchDxf, UNIT_MM, type DxfSketch } from './dxf';
import { pbmSize } from './photo';
import type { ShapeKind, ViewBox } from './shapes';
import type { Box, PartView } from './workspace';

export type Source =
  /** colors: the student's choice per colour key (replaced, never changed in place: Undo shares it) */
  /** pbm: a photo as dots (data), with a small picture of the dots (preview, a data URL) to draw locally */
  /** units: a DXF's "I drew in" ($INSUNITS code, see DxfUnits), ahead of what the file says */
  | { kind: 'file'; name: string; fileType: 'svg' | 'dxf' | 'pbm'; data: string; colors?: Record<string, ColorChoice>; preview?: string; units?: DxfUnits }
  | { kind: 'text'; text: TextSpec }
  | { kind: 'shape'; shape: ShapeKind; wMm: number; hMm: number; op: OpKind }
  /** Library shapes and the Line/Curve tools: an SVG path stretched from its bounds `vb` to wMm x hMm. */
  /** box: a Box maker panel; resizing it would break its finger joints */
  | { kind: 'path'; name: string; d: string; vb: ViewBox; closed: boolean; wMm: number; hMm: number; op: OpKind; box?: true;
      /** a part made to cut out whole (Snowflake and Snowman makers, holiday shapes): its thinnest line and
       *  height when made, the safe minimum then, and the maker that can make a new one */
      snow?: { thinMm: number; hMm: number; minMm: number; maker?: string } };
/** groupId: parts grouped with the Group button select and move together */
export interface DesignPart extends Placement, PartExtras { id: number; source: Source; groupId?: number }

const PX_MM = 25.4 / 96;
const UNITS: Record<string, number> = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: PX_MM, '': PX_MM };

/** users: the part ids drawing it. Pattern copies share one file, so they share one FileInfo instead of
 *  each reading the file again. It is let go when its last part is deleted. */
interface FileInfo { data: string; units?: number; w: number; h: number; img: HTMLImageElement | null; dxf: DxfSketch | null; known: boolean; users: Set<number> }
const files = new Map<number, FileInfo>();    // part id -> its file
const shared = new Map<string, FileInfo[]>(); // file data -> one FileInfo per "I drew in" units

/** A photo's preview is drawn with img.src, so only a picture inside the design itself is used: a web
 *  address in a .uml file would make the page fetch it. */
export const safePreview = (v: unknown): v is string => typeof v === 'string' && /^data:image\/(png|jpeg|gif|webp);base64,/i.test(v);

/** Natural size in mm, before scale and rotation. */
function fileInfo(p: DesignPart & { source: { kind: 'file' } }, onLoad: () => void): FileInfo {
  const cached = files.get(p.id);
  if (cached && cached.data === p.source.data && cached.units === p.source.units) return cached;
  release(p.id);
  let info = shared.get(p.source.data)?.find((f) => f.units === p.source.units);
  if (!info) {
    info = readFileInfo(p.source, onLoad);
    shared.set(info.data, [...(shared.get(info.data) ?? []), info]);
  }
  info.users.add(p.id);
  files.set(p.id, info);
  return info;
}

/** This part no longer draws its file; the file's sketch goes when no part draws it. */
function release(id: number): void {
  const f = files.get(id);
  if (!f) return;
  files.delete(id);
  f.users.delete(id);
  if (f.users.size) return;
  if (f.img?.src.startsWith('blob:')) URL.revokeObjectURL(f.img.src);
  const rest = (shared.get(f.data) ?? []).filter((x) => x !== f);
  if (rest.length) shared.set(f.data, rest);
  else shared.delete(f.data);
}

function readFileInfo(src: DesignPart['source'] & { kind: 'file' }, onLoad: () => void): FileInfo {
  const { data, fileType, units } = src;
  let info: FileInfo = { data, units, w: 50, h: 50, img: null, dxf: null, known: false, users: new Set() };
  if (fileType === 'pbm') {
    const size = pbmSize(data);
    if (size) info = { ...info, w: size[0], h: size[1], known: true };
    if (safePreview(src.preview)) {
      const img = new Image();
      img.onload = onLoad;
      img.src = src.preview;
      info.img = img;
    }
  } else if (fileType === 'svg') {
    const size = svgSize(data);
    if (size) info = { ...info, w: size[0], h: size[1], known: true };
    const img = new Image();
    img.onload = onLoad;
    img.src = URL.createObjectURL(new Blob([data], { type: 'image/svg+xml' }));
    info.img = img;
  } else {
    let sk: DxfSketch | null = null;
    try {
      sk = sketchDxf(data);
    } catch {
      sk = null; // the server reads it properly and explains any problem
    }
    if (sk) {
      const k = (units !== undefined ? UNIT_MM[units] : undefined) ?? sk.mmPerUnit; // the student's "I drew in" first
      info = { ...info, w: Math.max(sk.vb.w * k, 0.1), h: Math.max(sk.vb.h * k, 0.1), dxf: sk, known: true };
    } else {
      const size = dxfSize(data);
      if (size) info = { ...info, w: size[0], h: size[1], known: true };
    }
  }
  return info;
}

function svgSize(data: string): [number, number] | null {
  try {
    const root = new DOMParser().parseFromString(data, 'image/svg+xml').documentElement;
    if (root.nodeName.toLowerCase() !== 'svg') return null;
    const len = (v: string | null) => {
      const m = v?.trim().match(/^([\d.]+)\s*(mm|cm|in|pt|pc|px)?$/i);
      return m ? Number(m[1]) * UNITS[(m[2] ?? '').toLowerCase()] : null;
    };
    const vb = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
    const w = len(root.getAttribute('width')) ?? (vb?.length === 4 ? vb[2] * PX_MM : null);
    const h = len(root.getAttribute('height')) ?? (vb?.length === 4 ? vb[3] * PX_MM : null);
    return w && h && w > 0 && h > 0 ? [w, h] : null;
  } catch {
    return null;
  }
}

/** Fallback when we can't draw the lines: the extents AutoCAD saved, in the file's units. */
function dxfSize(data: string): [number, number] | null {
  const pt = (name: string) => {
    const m = data.match(new RegExp(`\\$${name}\\s*\\r?\\n\\s*10\\s*\\r?\\n\\s*(\\S+)\\s*\\r?\\n\\s*20\\s*\\r?\\n\\s*(\\S+)`));
    return m ? [Number(m[1]), Number(m[2])] : null;
  };
  const lo = pt('EXTMIN');
  const hi = pt('EXTMAX');
  if (!lo || !hi) return null;
  const w = hi[0] - lo[0];
  const h = hi[1] - lo[1];
  return w > 0 && h > 0 && w < 1e5 && h < 1e5 ? [w, h] : null;
}

let measurer: CanvasRenderingContext2D | null = null;
export const LINE_GAP = 1.6; // same as container/app/geometry/text_import.py

export function fontCss(font: string): string {
  const f = TEXT_FONTS.find((x) => x.id === font) ?? TEXT_FONTS[0];
  return (font === 'sans' || font === 'serif' ? 'bold ' : '') + `100px ${f.css.includes(',') ? f.css : `'${f.css}'`}`;
}

/** Text size in mm: the letter height is the height of a capital letter, like the server's. */
function textSize(t: TextSpec): [number, number] {
  measurer ??= document.createElement('canvas').getContext('2d');
  const g = measurer!;
  g.font = fontCss(t.font);
  const cap = g.measureText('H').actualBoundingBoxAscent || 70;
  const lines = (t.value || ' ').split('\n');
  const widest = Math.max(...lines.map((ln) => g.measureText(ln || ' ').width));
  const last = g.measureText(lines[lines.length - 1] || ' ');
  const k = t.heightMm / cap;
  // lines are LINE_GAP cap heights apart, like the server's
  const h = (lines.length - 1) * LINE_GAP * cap + last.actualBoundingBoxAscent + last.actualBoundingBoxDescent;
  return [Math.max(widest * k, 1), Math.max(h * k, t.heightMm)];
}

/** What to draw for a part the server hasn't processed. */
export function localView(p: DesignPart, onLoad: () => void): PartView {
  const s = p.source;
  let w: number;
  let h: number;
  if (s.kind === 'shape' || s.kind === 'path') [w, h] = [s.wMm, s.hMm];
  else if (s.kind === 'text') {
    const [tw, th] = textSize(s.text);
    [w, h] = [tw * p.scale, th * (p.scaleY ?? p.scale)];
  } else {
    const info = fileInfo(p as DesignPart & { source: { kind: 'file' } }, onLoad);
    [w, h] = [info.w * p.scale, info.h * (p.scaleY ?? p.scale)];
  }
  const turned = p.rotateDeg === 90 || p.rotateDeg === 270;
  const [bw, bh] = turned ? [h, w] : [w, h];
  const box: Box = [p.xMm - bw, p.yMm, p.xMm, p.yMm + bh];
  const view: PartView = { id: p.id, box, layers: [] };

  if (s.kind === 'shape') {
    const [x0, y0, x1, y1] = box;
    const path: [number, number][] = s.shape === 'box'
      ? [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
      : Array.from({ length: 65 }, (_, i) => {
        const a = (i / 64) * Math.PI * 2;
        return [(x0 + x1) / 2 + Math.cos(a) * (x1 - x0) / 2, (y0 + y1) / 2 + Math.sin(a) * (y1 - y0) / 2] as [number, number];
      });
    view.layers = [{ kind: s.op, paths: [path] }];
  } else if (s.kind === 'path') {
    view.sketch = { kind: 'path', d: s.d, vb: s.vb, color: OP_COLORS[s.op], fill: s.op === 'engrave' && s.closed, rot: p.rotateDeg, flipX: !!p.flipX, flipY: !!p.flipY };
  } else if (s.kind === 'text') {
    view.sketch = { kind: 'text', value: s.text.value || ' ', font: fontCss(s.text.font), color: OP_COLORS[s.text.op], fill: s.text.op === 'engrave', rot: p.rotateDeg, flipX: !!p.flipX, flipY: !!p.flipY };
  } else {
    const info = files.get(p.id);
    view.sketch = info?.dxf
      ? { kind: 'path', d: info.dxf.d, vb: info.dxf.vb, color: UNSURE, fill: false, rot: p.rotateDeg, flipX: !!p.flipX, flipY: !!p.flipY }
      : info?.img && info.known
        ? { kind: 'image', img: info.img, rot: p.rotateDeg, flipX: !!p.flipX, flipY: !!p.flipY }
        : { kind: 'label', text: info?.known ? s.name : `${s.name} (size shown after checking)`, rot: p.rotateDeg, flipX: !!p.flipX, flipY: !!p.flipY };
  }
  return view;
}

/** Forget a deleted part's cached image (kept while a copy of the same file still uses it). */
export function dropLocal(id: number): void {
  release(id);
}

/** Forget every part not in `ids` (after Undo or Open, parts go without being deleted one by one). */
export function keepLocal(ids: Iterable<number>): void {
  const keep = new Set(ids);
  for (const id of [...files.keys()]) if (!keep.has(id)) release(id);
}
