import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  Download, MousePointer2, Pencil, Type, Square, Circle, Triangle, Minus, Trash2,
  Copy, Undo2, Redo2, Lock, Unlock, Brush, Eraser, X, ChevronUp, ChevronDown,
  Palette, Maximize, Image as ImageIcon,
} from 'lucide-react';
import StudioFrame, { Panel, UploadBox } from '../components/StudioFrame';
import { Field, TextInput, Select } from '../components/Field';
import { blobToDataUrl, canvasBlob, db, downloadBlob, downloadText } from '../lib/storage';
import { useAutoSaveProject } from '../lib/useAutoSaveProject';

type ShapeKind = 'rect' | 'circle' | 'ellipse' | 'triangle' | 'star' | 'line' | 'text' | 'path' | 'image';
type PathPoint = { x: number; y: number };
type PathHandles = { in: PathPoint; out: PathPoint };
type Item = {
  id: string; kind: ShapeKind;
  x: number; y: number; w: number; h: number;
  fill: string; stroke: string; strokeWidth: number;
  text?: string; fontFamily?: string; fontSize?: number;
  letterSpacing?: number; weight?: string;
  role?: 'brand-name' | 'tagline';
  points?: PathPoint[]; handles?: PathHandles[];
  data?: string; assetId?: string; opacity?: number; groupId?: string;
  rotation?: number;
  locked?: boolean;
  paint?: string;               // PNG dataUrl of the painted region
  paintRevision?: number;       // bump to force redraw
};
type Corner = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type Transform = {
  mode: 'move' | 'resize' | 'rotate';
  id: string;
  corner?: Corner;
  startPointer: { x: number; y: number };
  startItem: Item;
  startBounds: { w: number; h: number };
  startPositions: Map<string, { x: number; y: number }>;
};
type Drawer = 'canvas' | 'paint' | null;

const PAINTABLE: ShapeKind[] = ['rect', 'circle', 'ellipse', 'triangle', 'star'];
const CANVAS_PRESETS = [
  { label: 'Landscape', w: 800, h: 600 },
  { label: 'Square', w: 800, h: 800 },
  { label: 'Portrait', w: 600, h: 800 },
  { label: 'HD Wide', w: 1200, h: 800 },
  { label: 'Icon', w: 512, h: 512 },
];

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const safe = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' } as Record<string, string>)[c]);
const bezierHandles = (points: PathPoint[]): PathHandles[] => points.map((point, index) => {
  const prev = points[Math.max(0, index - 1)], next = points[Math.min(points.length - 1, index + 1)];
  const dx = (next.x - prev.x) / 6, dy = (next.y - prev.y) / 6;
  return { in: { x: point.x - dx, y: point.y - dy }, out: { x: point.x + dx, y: point.y + dy } };
});
const bezierPath = (item: Item) => {
  const points = item.points || [];
  if (!points.length) return '';
  const handles = item.handles?.length === points.length ? item.handles : bezierHandles(points);
  return `M ${points[0].x} ${points[0].y} ` + points.slice(1).map((point, index) => {
    const from = handles[index], to = handles[index + 1];
    return `C ${from.out.x} ${from.out.y}, ${to.in.x} ${to.in.y}, ${point.x} ${point.y}`;
  }).join(' ');
};

export default function LogoStudio({ onBack, onSave, initialData }: { onBack: () => void; onSave: (name: string, data: string) => void; initialData?: string }) {
  const parsed = useMemo(() => { try { return initialData ? JSON.parse(initialData) : null; } catch { return null; } }, [initialData]);
  const stageRef = useRef<SVGSVGElement>(null);
  const drawing = useRef(false);
  const drag = useRef<Transform | null>(null);
  const paintCanvas = useRef<HTMLCanvasElement>(document.createElement('canvas'));
  const paintCtx = useRef<CanvasRenderingContext2D | null>(null);
  if (!paintCtx.current) paintCtx.current = paintCanvas.current.getContext('2d');
  const painting = useRef(false);
  const lastPaintPoint = useRef<{ x: number; y: number } | null>(null);
  const historyStart = useRef<Item[] | null>(null);
  const historyTimer = useRef<number | null>(null);

  const [canvasSize, setCanvasSize] = useState({ w: parsed?.width || 800, h: parsed?.height || 600 });
  const [canvasBg, setCanvasBg] = useState<string>(parsed?.canvasBg || 'transparent');

  const [name, setName] = useState(parsed?.name || 'Untitled brand');
  const [tagline, setTagline] = useState(parsed?.tagline || 'MAKE IT MATTER');
  const [items, setItems] = useState<Item[]>(() => {
    if (Array.isArray(parsed?.items)) return parsed.items.map((i: any) => ({ ...i, rotation: i.rotation || 0 }));
    const primary = parsed?.primary || '#9c7bff', secondary = parsed?.secondary || '#151622', fontFamily = parsed?.font || 'Arial';
    const symbol: Item = parsed?.symbol === 'circle'
      ? { id: uid(), kind: 'circle', x: 400, y: 230, w: 108, h: 108, fill: primary, stroke: 'none', strokeWidth: 0 }
      : parsed?.symbol === 'diamond'
      ? { id: uid(), kind: 'path', x: 400, y: 230, w: 130, h: 130, fill: 'none', stroke: primary, strokeWidth: 8, points: [{ x: 400, y: 165 }, { x: 465, y: 230 }, { x: 400, y: 295 }, { x: 335, y: 230 }, { x: 400, y: 165 }] }
      : parsed?.symbol === 'star'
      ? { id: uid(), kind: 'star', x: 400, y: 230, w: 150, h: 150, fill: primary, stroke: 'none', strokeWidth: 0 }
      : { id: uid(), kind: 'rect', x: 400, y: 230, w: 112, h: 112, fill: primary, stroke: 'none', strokeWidth: 0 };
    const title: Item = { id: uid(), kind: 'text', x: parsed?.layout === 'inline' ? 570 : 400, y: parsed?.layout === 'inline' ? 240 : 430, w: 360, h: 60, fill: secondary, stroke: 'none', strokeWidth: 0, text: parsed?.name || 'NOVA', fontFamily, fontSize: parsed?.layout === 'inline' ? 34 : 40, letterSpacing: 0, weight: '700', role: 'brand-name' };
    const sub: Item = { id: uid(), kind: 'text', x: 400, y: 490, w: 420, h: 35, fill: primary, stroke: 'none', strokeWidth: 0, text: parsed?.tagline || 'MAKE IT MATTER', fontFamily, fontSize: 13, letterSpacing: 3, weight: '500', role: 'tagline' };
    return [symbol, title, sub];
  });

  const [selected, setSelected] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tool, setTool] = useState<'select' | 'pen' | 'text' | 'paint'>('select');
  const [fill, setFill] = useState(parsed?.primary || '#8b5cf6');
  const [stroke, setStroke] = useState(parsed?.secondary || '#171827');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [brushColor, setBrushColor] = useState('#fb7185');
  const [brushSize, setBrushSize] = useState(20);
  const [brushMode, setBrushMode] = useState<'paint' | 'erase'>('paint');
  const [text, setText] = useState('Your brand');
  const [font, setFont] = useState(parsed?.font || 'Arial');
  const [fontSize, setFontSize] = useState(48);
  const [spacing, setSpacing] = useState(2);
  const [history, setHistory] = useState<Item[][]>([]);
  const [future, setFuture] = useState<Item[][]>([]);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [sharedColors, setSharedColors] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('picses-shared-palette') || '[]'); } catch { return []; } });
  const [paintRevision, setPaintRevision] = useState(0);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);

  const active = items.find((i) => i.id === selected) || null;
  const paintable = !!active && PAINTABLE.includes(active.kind);

  /* ---------- history ---------- */
  const commit = (next: Item[]) => { setHistory((h) => [...h.slice(-29), items]); setFuture([]); setItems(next); };
  const undo = () => {
    if (!history.length) return;
    setFuture((f) => [...f.slice(-29), items]);
    setItems(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
  };
  const redo = () => {
    if (!future.length) return;
    setHistory((h) => [...h.slice(-29), items]);
    setItems(future[future.length - 1]);
    setFuture((f) => f.slice(0, -1));
  };
  const commitDebounced = (next: Item[]) => {
    if (historyTimer.current) window.clearTimeout(historyTimer.current);
    historyTimer.current = window.setTimeout(() => { setHistory((h) => [...h.slice(-29), items]); setFuture([]); }, 300);
    setItems(next);
  };

  const update = (patch: Partial<Item>, opts: { debounce?: boolean } = {}) => {
    if (!active) return;
    const next = items.map((v) => (v.id === active.id ? { ...v, ...patch } : v));
    if (opts.debounce) commitDebounced(next); else setItems(next);
  };

  /* ---------- palette ---------- */
  useEffect(() => {
    const onPalette = (event: Event) => setSharedColors((event as CustomEvent<{ colors: string[] }>).detail?.colors || []);
    window.addEventListener('picses:palette-updated', onPalette);
    return () => window.removeEventListener('picses:palette-updated', onPalette);
  }, []);

  /* ---------- file / asset rehydration ---------- */
  useEffect(() => {
    let cancelled = false;
    void Promise.all(items.map(async (item) => {
      if (!item.assetId) return item;
      const asset = await db.assets.get(item.assetId);
      return asset ? { ...item, data: await blobToDataUrl(asset.blob) } : item;
    })).then((next) => { if (!cancelled && next.some((v, i) => v.data !== items[i]?.data)) setItems(next); });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line

  /* ---------- coordinate helper ---------- */
  const point = (e: React.PointerEvent<SVGSVGElement> | PointerEvent) => {
    const svg = stageRef.current!;
    const p = svg.createSVGPoint(); p.x = (e as any).clientX; p.y = (e as any).clientY;
    const m = svg.getScreenCTM(); if (!m) return { x: 0, y: 0 };
    const q = p.matrixTransform(m.inverse());
    return { x: q.x, y: q.y };
  };

  /* ---------- bounds helper (for hit-test + transform handles) ---------- */
  const boundsOf = (it: Item) => {
    if (it.kind === 'text') {
      const w = Math.max(it.w || 0, (it.text || '').length * (it.fontSize || 48) * 0.55);
      return { w, h: (it.fontSize || 48) * 1.2 };
    }
    return { w: it.w || 0, h: it.h || 0 };
  };

  /* ---------- shape drawing (also used inside paint clip) ---------- */
  const drawShapePath = (ctx: CanvasRenderingContext2D, it: Item, w: number, h: number) => {
    ctx.beginPath();
    if (it.kind === 'rect') {
      const r = Math.min(22, w / 8, h / 8);
      if ('roundRect' in ctx) (ctx as any).roundRect(-w / 2, -h / 2, w, h, r);
      else ctx.rect(-w / 2, -h / 2, w, h);
    } else if (it.kind === 'circle') {
      ctx.arc(0, 0, w / 2, 0, Math.PI * 2);
    } else if (it.kind === 'ellipse') {
      ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else if (it.kind === 'triangle') {
      ctx.moveTo(0, -h / 2); ctx.lineTo(-w / 2, h / 2); ctx.lineTo(w / 2, h / 2); ctx.closePath();
    } else if (it.kind === 'star') {
      for (let n = 0; n < 10; n++) {
        const r = n % 2 ? w * .22 : w * .5;
        const a = -Math.PI / 2 + n * Math.PI / 5;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        n ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
    }
  };

  /* ---------- paint canvas init when entering paint mode ---------- */
  useEffect(() => {
    if (tool !== 'paint' || !active || !paintable) return;
    const b = boundsOf(active);
    const c = paintCanvas.current;
    if (c.width !== Math.round(b.w) || c.height !== Math.round(b.h)) {
      c.width = Math.max(1, Math.round(b.w));
      c.height = Math.max(1, Math.round(b.h));
    }
    const ctx = paintCtx.current!;
    ctx.clearRect(0, 0, c.width, c.height);
    if (active.paint) {
      const img = new Image();
      img.onload = () => { ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height); setPaintRevision((v) => v + 1); };
      img.src = active.paint;
    }
  }, [tool, active?.id, paintable]); // eslint-disable-line

  /* ---------- save paint strokes to the item when exiting paint mode ---------- */
  const commitPaint = () => {
    if (!active || !paintable) return;
    const data = paintCanvas.current.toDataURL('image/png');
    const next = items.map((v) => v.id === active.id ? { ...v, paint: data } : v);
    commit(next);
    setTool('select');
    setDrawer(null);
  };
  const clearPaint = () => {
    if (!paintCtx.current || !active) return;
    const c = paintCanvas.current;
    paintCtx.current.clearRect(0, 0, c.width, c.height);
    setPaintRevision((v) => v + 1);
  };

  /* ---------- paint pointer routing ---------- */
  const paintAt = (p: { x: number; y: number }) => {
    if (!active || !paintCtx.current) return;
    const b = boundsOf(active);
    const cx = p.x - active.x + b.w / 2;
    const cy = p.y - active.y + b.h / 2;
    const ctx = paintCtx.current;
    ctx.save();
    ctx.globalCompositeOperation = brushMode === 'erase' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = brushColor;
    ctx.fillStyle = brushColor;
    ctx.lineWidth = brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (lastPaintPoint.current) {
      const lp = lastPaintPoint.current;
      const lx = lp.x - active.x + b.w / 2;
      const ly = lp.y - active.y + b.h / 2;
      ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(cx, cy); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(cx, cy, brushSize / 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    lastPaintPoint.current = p;
    setPaintRevision((v) => v + 1);
  };

  /* ---------- tools ---------- */
  const add = (kind: ShapeKind) => {
    const item: Item = {
      id: uid(), kind, x: canvasSize.w / 2, y: canvasSize.h / 2,
      w: kind === 'line' ? 170 : 150, h: kind === 'line' ? 0 : kind === 'text' ? 70 : 130,
      fill, stroke, strokeWidth,
      text: kind === 'text' ? text : undefined,
      fontFamily: font, fontSize, letterSpacing: spacing, weight: '700',
      points: kind === 'path' ? [{ x: canvasSize.w / 2 - 70, y: canvasSize.h / 2 }, { x: canvasSize.w / 2, y: canvasSize.h / 2 - 80 }, { x: canvasSize.w / 2 + 70, y: canvasSize.h / 2 }] : undefined,
      rotation: 0,
    };
    commit([...items, item]);
    setSelected(item.id); setSelectedIds([item.id]); setTool('select');
  };

  const startDraw = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool !== 'pen') return;
    const p = point(e);
    drawing.current = true;
    const item: Item = { id: uid(), kind: 'path', x: 0, y: 0, w: 0, h: 0, fill: 'none', stroke, strokeWidth, points: [p], rotation: 0 };
    commit([...items, item]);
    setSelected(item.id); setSelectedIds([item.id]);
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
  };
  const moveDraw = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawing.current || !selected) return;
    const p = point(e);
    setItems((a) => a.map((it) => (it.id === selected ? { ...it, points: [...(it.points || []), p] } : it)));
  };
  const endDraw = () => {
    drawing.current = false;
    if (!selected) return;
    setItems((a) => a.map((it) => {
      if (it.id !== selected || it.kind !== 'path') return it;
      if (!it.points || it.points.length < 2) return it; // guard: discard <2pt stroke
      const xs = it.points.map((p) => p.x), ys = it.points.map((p) => p.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      return { ...it, x: (minX + maxX) / 2, y: (minY + maxY) / 2, w: Math.max(20, maxX - minX), h: Math.max(20, maxY - minY), handles: bezierHandles(it.points) };
    }));
    if (historyStart.current) setHistory((h) => [...h.slice(-29), historyStart.current!]);
    historyStart.current = null;
  };

  /* ---------- selection / transform ---------- */
  const startDrag = (e: React.PointerEvent<SVGElement>, it: Item) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    if (it.locked) return;
    const ids = e.shiftKey
      ? (selectedIds.includes(it.id) ? selectedIds.filter((id) => id !== it.id) : [...selectedIds, it.id])
      : (selectedIds.includes(it.id) ? selectedIds : [it.id]);
    const movingIds = it.groupId ? Array.from(new Set([...ids, ...items.filter((v) => v.groupId === it.groupId).map((v) => v.id)])) : ids;
    setSelected(movingIds.length ? movingIds[movingIds.length - 1] : null);
    setSelectedIds(movingIds);
    if (!movingIds.length) return;
    const start = point(e as unknown as React.PointerEvent<SVGSVGElement>);
    const origins = items.filter((v) => movingIds.includes(v.id)).map((v) => ({ id: v.id, x: v.x, y: v.y }));
    historyStart.current = items;
    drag.current = {
      mode: 'move', id: it.id, startPointer: start,
      startItem: { ...it }, startBounds: boundsOf(it),
      startPositions: new Map(origins.map((o) => [o.id, { x: o.x, y: o.y }])),
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!drag.current) return;
      const p = point(ev);
      setItems((a) => a.map((v) => {
        const origin = drag.current!.startPositions.get(v.id);
        return origin ? { ...v, x: origin.x + p.x - start.x, y: origin.y + p.y - start.y } : v;
      }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (historyStart.current) { setHistory((h) => [...h.slice(-29), historyStart.current!]); setFuture([]); }
      drag.current = null; historyStart.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const hitHandle = (p: { x: number; y: number }, it: Item): { mode: 'resize' | 'rotate'; corner?: Corner } | null => {
    const b = boundsOf(it);
    const dx = p.x - it.x, dy = p.y - it.y;
    const r = -(it.rotation || 0) * Math.PI / 180;
    const lx = dx * Math.cos(r) - dy * Math.sin(r);
    const ly = dx * Math.sin(r) + dy * Math.cos(r);
    const tol = 10;
    const ry = -b.h / 2 - 30;
    if (Math.hypot(lx, ly - ry) <= tol + 4) return { mode: 'rotate' };
    const corners: [number, number, Corner][] = [
      [-b.w / 2, -b.h / 2, 'nw'], [b.w / 2, -b.h / 2, 'ne'],
      [b.w / 2, b.h / 2, 'se'], [-b.w / 2, b.h / 2, 'sw'],
    ];
    for (const [hx, hy, c] of corners) if (Math.abs(lx - hx) <= tol && Math.abs(ly - hy) <= tol) return { mode: 'resize', corner: c };
    if (Math.abs(lx) <= tol && Math.abs(ly - (-b.h / 2)) <= tol) return { mode: 'resize', corner: 'n' };
    if (Math.abs(lx) <= tol && Math.abs(ly - (b.h / 2)) <= tol) return { mode: 'resize', corner: 's' };
    if (Math.abs(lx - (b.w / 2)) <= tol && Math.abs(ly) <= tol) return { mode: 'resize', corner: 'e' };
    if (Math.abs(lx - (-b.w / 2)) <= tol && Math.abs(ly) <= tol) return { mode: 'resize', corner: 'w' };
    return null;
  };

  const beginTransform = (e: React.PointerEvent<SVGElement>, mode: 'resize' | 'rotate', corner?: Corner) => {
    if (!active) return;
    e.stopPropagation();
    const start = point(e as unknown as React.PointerEvent<SVGSVGElement>);
    historyStart.current = items;
    drag.current = {
      mode, id: active.id, corner, startPointer: start,
      startItem: { ...active }, startBounds: boundsOf(active),
      startPositions: new Map([[active.id, { x: active.x, y: active.y }]]),
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!drag.current || !active) return;
      const p = point(ev);
      const t = drag.current;
      if (t.mode === 'rotate') {
        const sa = Math.atan2(t.startPointer.y - t.startItem.y, t.startPointer.x - t.startItem.x);
        const ca = Math.atan2(p.y - t.startItem.y, p.x - t.startItem.x);
        const deg = (t.startItem.rotation || 0) + (ca - sa) * 180 / Math.PI;
        setItems((a) => a.map((l) => (l.id === t.id ? { ...l, rotation: deg } : l)));
      } else if (t.corner) {
        const r = (t.startItem.rotation || 0) * Math.PI / 180;
        const cos = Math.cos(r), sin = Math.sin(r);
        const rotate = (x: number, y: number) => ({ x: x * cos - y * sin, y: x * sin + y * cos });
        const bw = t.startBounds.w, bh = t.startBounds.h;
        const anchors: Record<Corner, [number, number]> = {
          nw: [bw / 2, bh / 2], n: [0, bh / 2], ne: [-bw / 2, bh / 2],
          e: [-bw / 2, 0], se: [-bw / 2, -bh / 2], s: [0, -bh / 2],
          sw: [bw / 2, -bh / 2], w: [bw / 2, 0],
        };
        const [alx, aly] = anchors[t.corner];
        const ra = rotate(alx, aly);
        const anchorWorld = { x: t.startItem.x + ra.x, y: t.startItem.y + ra.y };
        const vx = p.x - anchorWorld.x, vy = p.y - anchorWorld.y;
        const vlx = vx * Math.cos(-r) - vy * Math.sin(-r);
        const vly = vx * Math.sin(-r) + vy * Math.cos(-r);
        let newW = t.corner.includes('w') || t.corner.includes('e') ? Math.abs(vlx) : bw;
        let newH = t.corner.includes('n') || t.corner.includes('s') ? Math.abs(vly) : bh;
        if (ev.shiftKey && bw > 0 && bh > 0) {
          const ratio = bw / bh;
          if (newW / newH > ratio) newW = newH * ratio; else newH = newW / ratio;
        }
        newW = Math.max(20, newW); newH = Math.max(20, newH);
        if (t.startItem.kind === 'text') {
          const scale = newW / bw;
          setItems((a) => a.map((l) => (l.id === t.id ? { ...l, fontSize: Math.max(8, Math.round((t.startItem.fontSize || 48) * scale)) } : l)));
          return;
        }
        const signX = t.corner.includes('e') ? 1 : t.corner.includes('w') ? -1 : 0;
        const signY = t.corner.includes('s') ? 1 : t.corner.includes('n') ? -1 : 0;
        const off = rotate(signX * newW / 2, signY * newH / 2);
        const cx = anchorWorld.x + off.x, cy = anchorWorld.y + off.y;
        setItems((a) => a.map((l) => (l.id === t.id ? { ...l, x: cx, y: cy, w: newW, h: newH } : l)));
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (historyStart.current) { setHistory((h) => [...h.slice(-29), historyStart.current!]); setFuture([]); }
      drag.current = null; historyStart.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /* ---------- stage pointer down (routes to paint / draw / select) ---------- */
  const stagePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'paint' && paintable) {
      painting.current = true;
      lastPaintPoint.current = null;
      paintAt(point(e));
      (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
      return;
    }
    if (tool === 'pen') { startDraw(e); return; }
    if (tool === 'text') {
      if (e.target === stageRef.current) add('text');
      return;
    }
    // select tool: clicking empty canvas deselects
    if (e.target === stageRef.current) { setSelected(null); setSelectedIds([]); }
  };
  const stagePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'paint' && painting.current) { paintAt(point(e)); return; }
    if (tool === 'pen') { moveDraw(e); return; }
  };
  const stagePointerUp = () => {
    if (tool === 'paint') { painting.current = false; lastPaintPoint.current = null; return; }
    if (tool === 'pen') { endDraw(); return; }
  };

  /* ---------- node / handle drag for paths ---------- */
  const dragNode = (e: React.PointerEvent<SVGCircleElement>, it: Item, index: number) => {
    e.stopPropagation();
    setSelected(it.id);
    historyStart.current = items;
    const move = (ev: PointerEvent) => {
      const p = point(ev as unknown as React.PointerEvent<SVGSVGElement>);
      setItems((a) => a.map((v) => {
        if (v.id !== it.id || !v.points?.[index]) return v;
        const old = v.points[index], dx = p.x - old.x, dy = p.y - old.y;
        const handles = v.handles?.length === v.points.length ? [...v.handles] : bezierHandles(v.points);
        return { ...v, points: v.points.map((pt, n) => n === index ? p : pt), handles: handles.map((h, n) => n === index ? { in: { x: h.in.x + dx, y: h.in.y + dy }, out: { x: h.out.x + dx, y: h.out.y + dy } } : h) };
      }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (historyStart.current) { setHistory((h) => [...h.slice(-29), historyStart.current!]); setFuture([]); }
      historyStart.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const dragHandle = (e: React.PointerEvent<SVGCircleElement>, it: Item, index: number, side: 'in' | 'out') => {
    e.stopPropagation();
    setSelected(it.id);
    historyStart.current = items;
    const move = (ev: PointerEvent) => {
      const p = point(ev as unknown as React.PointerEvent<SVGSVGElement>);
      setItems((a) => a.map((v) => {
        if (v.id !== it.id || !v.points?.length) return v;
        const handles = v.handles?.length === v.points.length ? [...v.handles] : bezierHandles(v.points);
        return { ...v, handles: handles.map((h, n) => n === index ? { ...h, [side]: p } : h) };
      }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (historyStart.current) { setHistory((h) => [...h.slice(-29), historyStart.current!]); setFuture([]); }
      historyStart.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const handler = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const meta = ev.ctrlKey || ev.metaKey;
      if (meta && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
      if (meta && ev.key.toLowerCase() === 'd') { ev.preventDefault(); if (active) duplicateSelected(); return; }
      if (meta && ev.key.toLowerCase() === 'g') { ev.preventDefault(); ev.shiftKey ? ungroupSelected() : groupSelected(); return; }
      if (ev.key === 'Delete' || ev.key === 'Backspace') { if (selected) { ev.preventDefault(); commit(items.filter((i) => !selectedIds.includes(i.id))); setSelected(null); setSelectedIds([]); } return; }
      if (ev.key === 'Escape') { setSelected(null); setSelectedIds([]); setDrawer(null); setEditingTextId(null); return; }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key) && active) {
        ev.preventDefault();
        const step = ev.shiftKey ? 10 : 1;
        const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
        const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
        setItems((a) => a.map((l) => (l.id === active.id ? { ...l, x: l.x + dx, y: l.y + dy } : l)));
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }); // no deps - cheap rebind

  /* ---------- selection helpers ---------- */
  const duplicateSelected = () => {
    if (!active) return;
    const copy: Item = { ...active, id: uid(), x: active.x + 24, y: active.y + 24 };
    commit([...items, copy]);
    setSelected(copy.id); setSelectedIds([copy.id]);
  };
  const deleteSelected = () => {
    commit(items.filter((i) => !selectedIds.includes(i.id)));
    setSelected(null); setSelectedIds([]);
  };
  const groupSelected = () => {
    if (selectedIds.length < 2) return;
    const groupId = uid();
    commit(items.map((i) => (selectedIds.includes(i.id) ? { ...i, groupId } : i)));
  };
  const ungroupSelected = () => {
    const groups = new Set(items.filter((i) => selectedIds.includes(i.id)).map((i) => i.groupId).filter((v): v is string => !!v));
    commit(items.map((i) => (selectedIds.includes(i.id) || groups.has(i.groupId)) ? (({ groupId, ...rest }) => rest)(i) : i));
  };
  const alignSelected = (mode: 'left' | 'center' | 'right' | 'distribute-h' | 'top' | 'middle' | 'bottom' | 'distribute-v') => {
    if (selectedIds.length < 2) return;
    const chosen = items.filter((i) => selectedIds.includes(i.id));
    const boxes = chosen.map((i) => { const b = boundsOf(i); return { i, left: i.x - b.w / 2, right: i.x + b.w / 2, top: i.y - b.h / 2, bottom: i.y + b.h / 2 }; });
    const minL = Math.min(...boxes.map((b) => b.left)), maxR = Math.max(...boxes.map((b) => b.right));
    const minT = Math.min(...boxes.map((b) => b.top)), maxB = Math.max(...boxes.map((b) => b.bottom));
    commit(items.map((it) => {
      if (!selectedIds.includes(it.id)) return it;
      const b = boundsOf(it);
      if (mode === 'left') return { ...it, x: minL + b.w / 2 };
      if (mode === 'right') return { ...it, x: maxR - b.w / 2 };
      if (mode === 'center') return { ...it, x: (minL + maxR) / 2 };
      if (mode === 'top') return { ...it, y: minT + b.h / 2 };
      if (mode === 'bottom') return { ...it, y: maxB - b.h / 2 };
      if (mode === 'middle') return { ...it, y: (minT + maxB) / 2 };
      if (mode === 'distribute-h') {
        const sorted = [...boxes].sort((a, b) => a.i.x - b.i.x);
        const idx = sorted.findIndex((b) => b.i.id === it.id);
        if (idx <= 0 || idx === sorted.length - 1) return it;
        const target = minL + (maxR - minL) * idx / (sorted.length - 1);
        return { ...it, x: target - b.w / 2 + (b.w / 2) };
      }
      if (mode === 'distribute-v') {
        const sorted = [...boxes].sort((a, b) => a.i.y - b.i.y);
        const idx = sorted.findIndex((b) => b.i.id === it.id);
        if (idx <= 0 || idx === sorted.length - 1) return it;
        const target = minT + (maxB - minT) * idx / (sorted.length - 1);
        return { ...it, y: target };
      }
      return it;
    }));
  };

/* ---------- asset / font events ---------- */
  useEffect(() => {
    const onAsset = (event: Event) => {
      const detail = (event as CustomEvent<{ data: string; name: string; assetId?: string }>).detail;
      if (!detail?.data) return;
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(canvasSize.w / 2 / image.width, canvasSize.h / 2 / image.height, 1);
        const item: Item = { id: uid(), kind: 'image', x: canvasSize.w / 2, y: canvasSize.h / 2, w: image.width * scale, h: image.height * scale, fill: 'none', stroke: 'none', strokeWidth: 0, data: detail.data, assetId: detail.assetId, rotation: 0 };
        commit([...items, item]);
        setSelected(item.id); setSelectedIds([item.id]);
      };
      image.src = detail.data;
    };
    const onFont = (event: Event) => {
      const family = (event as CustomEvent<{ family: string }>).detail?.family;
      if (!family) return;
      setFont(family);
      if (active?.kind === 'text') update({ fontFamily: family });
    };
    window.addEventListener('picses:asset-picked', onAsset);
    window.addEventListener('picses:font-picked', onFont);
    return () => { window.removeEventListener('picses:asset-picked', onAsset); window.removeEventListener('picses:font-picked', onFont); };
  }, [items, active, canvasSize.h, canvasSize.w]); // eslint-disable-line

  /* ---------- export ---------- */
  const buildSvgString = () => {
    const inner = items.map((i) => {
      const common = `fill="${i.fill}" stroke="${i.stroke}" stroke-width="${i.strokeWidth}"`;
      const rot = i.rotation ? `transform="rotate(${i.rotation} ${i.x} ${i.y})"` : '';
      if (i.kind === 'rect') return `<g ${rot}><rect x="${i.x - i.w / 2}" y="${i.y - i.h / 2}" width="${i.w}" height="${i.h}" rx="${Math.min(22, i.w / 8)}" ${common}/>${i.paint ? `<image href="${i.paint}" x="${i.x - i.w / 2}" y="${i.y - i.h / 2}" width="${i.w}" height="${i.h}" preserveAspectRatio="none"/>` : ''}</g>`;
      if (i.kind === 'circle') return `<g ${rot}><circle cx="${i.x}" cy="${i.y}" r="${i.w / 2}" ${common}/>${i.paint ? `<image href="${i.paint}" x="${i.x - i.w / 2}" y="${i.y - i.h / 2}" width="${i.w}" height="${i.h}" preserveAspectRatio="none"/>` : ''}</g>`;
      if (i.kind === 'ellipse') return `<g ${rot}><ellipse cx="${i.x}" cy="${i.y}" rx="${i.w / 2}" ry="${i.h / 2}" ${common}/>${i.paint ? `<image href="${i.paint}" x="${i.x - i.w / 2}" y="${i.y - i.h / 2}" width="${i.w}" height="${i.h}" preserveAspectRatio="none"/>` : ''}</g>`;
      if (i.kind === 'triangle') return `<g ${rot}><polygon points="${i.x},${i.y - i.h / 2} ${i.x - i.w / 2},${i.y + i.h / 2} ${i.x + i.w / 2},${i.y + i.h / 2}" ${common}/>${i.paint ? `<image href="${i.paint}" x="${i.x - i.w / 2}" y="${i.y - i.h / 2}" width="${i.w}" height="${i.h}" preserveAspectRatio="none"/>` : ''}</g>`;
      if (i.kind === 'star') {
        const pts = Array.from({ length: 10 }, (_, n) => { const r = n % 2 ? i.w * .22 : i.w * .5, a = -Math.PI / 2 + n * Math.PI / 5; return `${i.x + Math.cos(a) * r},${i.y + Math.sin(a) * r}`; }).join(' ');
        return `<g ${rot}><polygon points="${pts}" ${common}/>${i.paint ? `<image href="${i.paint}" x="${i.x - i.w / 2}" y="${i.y - i.h / 2}" width="${i.w}" height="${i.h}" preserveAspectRatio="none"/>` : ''}</g>`;
      }
      if (i.kind === 'line') return `<line x1="${i.x - i.w / 2}" y1="${i.y}" x2="${i.x + i.w / 2}" y2="${i.y}" ${common}/>`;
      if (i.kind === 'path') return `<path d="${bezierPath(i)}" fill="none" stroke="${i.stroke}" stroke-width="${i.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`;
      if (i.kind === 'image' && i.data) return `<image href="${i.data}" x="${i.x - i.w / 2}" y="${i.y - i.h / 2}" width="${i.w}" height="${i.h}" preserveAspectRatio="xMidYMid meet"/>`;
      return `<text x="${i.x}" y="${i.y}" text-anchor="middle" font-family="${safe(i.fontFamily || 'Arial')}" font-size="${i.fontSize || 48}" font-weight="${i.weight || '700'}" letter-spacing="${i.letterSpacing || 0}" ${common}>${safe(i.text || '')}</text>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasSize.w * 2}" height="${canvasSize.h * 2}" viewBox="0 0 ${canvasSize.w} ${canvasSize.h}">${canvasBg !== 'transparent' ? `<rect width="${canvasSize.w}" height="${canvasSize.h}" fill="${canvasBg}"/>` : ''}${inner}</svg>`;
  };
  const exportSvg = () => downloadText(buildSvgString(), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'logo'}@2x.svg`, 'image/svg+xml');

  const renderForPng = (transparent: boolean, scale = 1): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = Math.round(canvasSize.w * scale); c.height = Math.round(canvasSize.h * scale);
    const ctx = c.getContext('2d')!;
    ctx.scale(scale, scale);
    if (!transparent) { ctx.fillStyle = canvasBg === 'transparent' ? '#ffffff' : canvasBg; ctx.fillRect(0, 0, canvasSize.w, canvasSize.h); }
    for (const it of items) {
      ctx.save();
      ctx.translate(it.x, it.y);
      if (it.rotation) ctx.rotate(it.rotation * Math.PI / 180);
      ctx.globalAlpha = it.opacity ?? 1;
      if (it.kind === 'text') {
        ctx.fillStyle = it.fill; ctx.font = `${it.weight || '700'} ${it.fontSize || 48}px "${it.fontFamily || 'Arial'}"`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(it.text || '', 0, 0);
      } else if (it.kind === 'image' && it.data) {
        // eslint-disable-next-line no-await-in-loop
      } else if (PAINTABLE.includes(it.kind)) {
        ctx.fillStyle = it.fill;
        ctx.strokeStyle = it.stroke;
        ctx.lineWidth = it.strokeWidth;
        drawShapePath(ctx, it, it.w, it.h);
        ctx.fill();
        if (it.strokeWidth) ctx.stroke();
        if (it.paint) {
          const img = new Image();
          img.src = it.paint;
          if (img.complete) { ctx.save(); ctx.clip(); ctx.drawImage(img, -it.w / 2, -it.h / 2, it.w, it.h); ctx.restore(); }
        }
      } else if (it.kind === 'line') {
        ctx.strokeStyle = it.stroke; ctx.lineWidth = it.strokeWidth;
        ctx.beginPath(); ctx.moveTo(-it.w / 2, 0); ctx.lineTo(it.w / 2, 0); ctx.stroke();
      } else if (it.kind === 'path' && it.points) {
        ctx.strokeStyle = it.stroke; ctx.lineWidth = it.strokeWidth; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const hs = it.handles?.length === it.points.length ? it.handles : bezierHandles(it.points);
        ctx.beginPath(); ctx.moveTo(it.points[0].x - it.x, it.points[0].y - it.y);
        for (let n = 1; n < it.points.length; n++) {
          const from = hs[n - 1].out, to = hs[n].in, pt = it.points[n];
          ctx.bezierCurveTo(from.x - it.x, from.y - it.y, to.x - it.x, to.y - it.y, pt.x - it.x, pt.y - it.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    return c;
  };
  const exportPng = async (transparent: boolean, scale: 1 | 2 = 1) => {
    const c = renderForPng(transparent, scale);
    downloadBlob(await canvasBlob(c), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'logo'}${scale === 2 ? '@2x' : ''}${transparent ? '-transparent' : ''}.png`);
  };

  /* ---------- save ---------- */
  const projectData = JSON.stringify({
    format: 'picses-editable-project', version: 2, sourceStudio: 'logo',
    name, tagline, objects: items, items,
    width: canvasSize.w, height: canvasSize.h, canvasBg,
  });
  const save = () => onSave(name, projectData);
  useAutoSaveProject(name, projectData, onSave);

  const exportProject = () => downloadText(JSON.stringify({ format: 'picses-editable-project', version: 2, sourceStudio: 'logo', name, tagline, objects: items, width: canvasSize.w, height: canvasSize.h, canvasBg }, null, 2), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'logo'}.picses.json`, 'application/json');

  /* ---------- render ---------- */
  const toggleLock = (id: string) => { setItems((a) => a.map((i) => (i.id === id ? { ...i, locked: !i.locked } : i))); };
  const reorderItem = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items]; [next[index], next[target]] = [next[target], next[index]];
    commit(next);
  };

  return <StudioFrame id="logo" title="Logo & Branding Studio" subtitle="Draw editable vector artwork, paint inside shapes, and export SVG or PNG." onBack={onBack} onSave={save} actions={<>
    <button className="button button-ghost button-small" onClick={exportProject}><Download size={15}/> Project</button>
    <button className="button button-ghost button-small" onClick={exportSvg}><Download size={15}/> SVG</button>
    <button className="button button-primary button-small" onClick={() => void exportPng(true)}><Download size={15}/> PNG</button>
  </>}>
    <div className="logo-workspace">
      {/* toolbar */}
      <div className="logo-toolbar">
        <button className={tool === 'select' ? 'active' : ''} onClick={() => setTool('select')} title="Select and move"><MousePointer2 size={16}/><small>Select</small></button>
        <button className={tool === 'pen' ? 'active' : ''} onClick={() => setTool('pen')} title="Freehand draw"><Pencil size={16}/><small>Draw</small></button>
        <button className={tool === 'text' ? 'active' : ''} onClick={() => { setTool('text'); add('text'); }} title="Add text"><Type size={16}/><small>Text</small></button>
        <button className={tool === 'paint' ? 'active' : ''} disabled={!paintable} onClick={() => setTool('paint')} title="Paint inside the selected shape"><Brush size={16}/><small>Paint</small></button>
        <span className="toolbar-separator"/>
        <button onClick={() => add('rect')} title="Rectangle"><Square size={16}/><small>Rect</small></button>
        <button onClick={() => add('circle')} title="Circle"><Circle size={16}/><small>Circle</small></button>
        <button onClick={() => add('triangle')} title="Triangle"><Triangle size={16}/><small>Triangle</small></button>
        <button onClick={() => add('ellipse')} title="Ellipse">◯<small>Ellipse</small></button>
        <button onClick={() => add('star')} title="Star">☆<small>Star</small></button>
        <button onClick={() => add('line')} title="Line"><Minus size={16}/><small>Line</small></button>
        <span className="toolbar-separator"/>
        <button disabled={!history.length} onClick={undo} title="Undo (Ctrl+Z)"><Undo2 size={16}/><small>Undo</small></button>
        <button disabled={!future.length} onClick={redo} title="Redo (Ctrl+Shift+Z)"><Redo2 size={16}/><small>Redo</small></button>
        <button onClick={() => setDrawer(drawer === 'canvas' ? null : 'canvas')} title="Canvas size"><Maximize size={16}/><small>Canvas</small></button>
      </div>

      {/* context bar */}
      {selectedIds.length > 0 && <div className="logo-context-bar">
        <strong>{selectedIds.length > 1 ? `${selectedIds.length} objects` : active?.kind}</strong>
        <span>Shift-select to multi-select</span>
        {selectedIds.length > 1 && <>
          <button onClick={groupSelected}>Group</button>
          <button onClick={ungroupSelected}>Ungroup</button>
          <button onClick={() => alignSelected('left')}>Left</button>
          <button onClick={() => alignSelected('center')}>Center</button>
          <button onClick={() => alignSelected('right')}>Right</button>
          <button onClick={() => alignSelected('top')}>Top</button>
          <button onClick={() => alignSelected('middle')}>Middle</button>
          <button onClick={() => alignSelected('bottom')}>Bottom</button>
          <button onClick={() => alignSelected('distribute-h')}>Dist H</button>
          <button onClick={() => alignSelected('distribute-v')}>Dist V</button>
        </>}
        <button onClick={duplicateSelected}><Copy size={14}/> Duplicate</button>
        <button onClick={deleteSelected}><Trash2 size={14}/> Delete</button>
      </div>}

      {/* paint brush bar */}
      {tool === 'paint' && paintable && <div className="logo-paint-bar">
        <span className="logo-paint-label">Paint mode — brushing inside <strong>{active?.kind}</strong></span>
        <label className="logo-paint-field"><span>Color</span><input type="color" value={brushColor} onChange={(e) => setBrushColor(e.target.value)} /></label>
        <label className="logo-paint-field"><span>Size</span><input type="range" min="2" max="80" value={brushSize} onChange={(e) => setBrushSize(+e.target.value)} /></label>
        <button className={brushMode === 'paint' ? 'active' : ''} onClick={() => setBrushMode('paint')}><Brush size={14}/> Brush</button>
        <button className={brushMode === 'erase' ? 'active' : ''} onClick={() => setBrushMode('erase')}><Eraser size={14}/> Erase</button>
        <button onClick={clearPaint}>Clear paint</button>
        <button onClick={() => setTool('select')}>Cancel</button>
        <button className="primary" onClick={commitPaint}>Apply paint</button>
      </div>}

      {/* canvas */}
      <div className="logo-canvas-panel">
        <div className="logo-canvas-head">
          <input value={name} onChange={(e) => { setName(e.target.value); setItems((a) => a.map((i) => (i.role === 'brand-name' ? { ...i, text: e.target.value } : i))); }} aria-label="Brand name" />
          <input value={tagline} onChange={(e) => { setTagline(e.target.value); setItems((a) => a.map((i) => (i.role === 'tagline' ? { ...i, text: e.target.value } : i))); }} aria-label="Tagline" placeholder="Tagline" />
          <span>{canvasSize.w} × {canvasSize.h}</span>
        </div>
        <div className="logo-svg-stage" style={{ background: canvasBg === 'transparent' ? undefined : canvasBg }}>
          <svg ref={stageRef} viewBox={`0 0 ${canvasSize.w} ${canvasSize.h}`} width={canvasSize.w} height={canvasSize.h}
            onPointerDown={stagePointerDown} onPointerMove={stagePointerMove} onPointerUp={stagePointerUp} onPointerCancel={stagePointerUp}>
            {items.map((it) => {
              const b = boundsOf(it);
              const isSelected = selectedIds.includes(it.id);
              const rx = it.rotation ? `rotate(${it.rotation} ${it.x} ${it.y})` : undefined;
              return <g key={it.id} transform={rx} style={{ cursor: it.locked ? 'not-allowed' : tool === 'select' ? 'move' : tool === 'pen' ? 'crosshair' : tool === 'paint' ? 'crosshair' : 'default' }} onPointerDown={(e) => startDrag(e, it)} onDoubleClick={() => { if (it.kind === 'text') setEditingTextId(it.id); }}>
                {it.kind === 'rect' && <><rect x={it.x - it.w / 2} y={it.y - it.h / 2} width={it.w} height={it.h} rx={Math.min(22, it.w / 8)} fill={it.fill} stroke={it.stroke} strokeWidth={it.strokeWidth}/>{it.paint && <image href={it.paint} x={it.x - it.w / 2} y={it.y - it.h / 2} width={it.w} height={it.h} preserveAspectRatio="none" pointerEvents="none"/>}</>}
                {it.kind === 'circle' && <><circle cx={it.x} cy={it.y} r={it.w / 2} fill={it.fill} stroke={it.stroke} strokeWidth={it.strokeWidth}/>{it.paint && <image href={it.paint} x={it.x - it.w / 2} y={it.y - it.h / 2} width={it.w} height={it.h} preserveAspectRatio="none" pointerEvents="none"/>}</>}
                {it.kind === 'ellipse' && <><ellipse cx={it.x} cy={it.y} rx={it.w / 2} ry={it.h / 2} fill={it.fill} stroke={it.stroke} strokeWidth={it.strokeWidth}/>{it.paint && <image href={it.paint} x={it.x - it.w / 2} y={it.y - it.h / 2} width={it.w} height={it.h} preserveAspectRatio="none" pointerEvents="none"/>}</>}
                {it.kind === 'triangle' && <><polygon points={`${it.x},${it.y - it.h / 2} ${it.x - it.w / 2},${it.y + it.h / 2} ${it.x + it.w / 2},${it.y + it.h / 2}`} fill={it.fill} stroke={it.stroke} strokeWidth={it.strokeWidth}/>{it.paint && <image href={it.paint} x={it.x - it.w / 2} y={it.y - it.h / 2} width={it.w} height={it.h} preserveAspectRatio="none" pointerEvents="none"/>}</>}
                {it.kind === 'star' && <><polygon points={Array.from({ length: 10 }, (_, n) => { const r = n % 2 ? it.w * .22 : it.w * .5, a = -Math.PI / 2 + n * Math.PI / 5; return `${it.x + Math.cos(a) * r},${it.y + Math.sin(a) * r}`; }).join(' ')} fill={it.fill} stroke={it.stroke} strokeWidth={it.strokeWidth}/>{it.paint && <image href={it.paint} x={it.x - it.w / 2} y={it.y - it.h / 2} width={it.w} height={it.h} preserveAspectRatio="none" pointerEvents="none"/>}</>}
                {it.kind === 'line' && <line x1={it.x - it.w / 2} y1={it.y} x2={it.x + it.w / 2} y2={it.y} stroke={it.stroke} strokeWidth={it.strokeWidth}/>}
                {it.kind === 'path' && <path d={bezierPath(it)} fill="none" stroke={it.stroke} strokeWidth={it.strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>}
                {it.kind === 'image' && <image href={it.data} x={it.x - it.w / 2} y={it.y - it.h / 2} width={it.w} height={it.h} preserveAspectRatio="xMidYMid meet"/>}
                {it.kind === 'text' && <text x={it.x} y={it.y} textAnchor="middle" fontFamily={it.fontFamily} fontSize={it.fontSize} fontWeight={it.weight} letterSpacing={it.letterSpacing} fill={it.fill}>{it.text}</text>}
                {isSelected && <>
                  <rect x={it.x - b.w / 2 - 8} y={it.y - b.h / 2 - 8} width={b.w + 16} height={b.h + 16} fill="none" stroke="#8b5cf6" strokeDasharray="5 4" pointerEvents="none"/>
                  {/* resize handles */}
                  {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as Corner[]).map((c) => {
                    const pos: Record<Corner, [number, number]> = {
                      nw: [it.x - b.w / 2, it.y - b.h / 2], n: [it.x, it.y - b.h / 2], ne: [it.x + b.w / 2, it.y - b.h / 2], e: [it.x + b.w / 2, it.y],
                      se: [it.x + b.w / 2, it.y + b.h / 2], s: [it.x, it.y + b.h / 2], sw: [it.x - b.w / 2, it.y + b.h / 2], w: [it.x - b.w / 2, it.y],
                    };
                    const [hx, hy] = pos[c];
                    return <rect key={c} x={hx - 5} y={hy - 5} width={10} height={10} fill="#fff" stroke="#8b5cf6" strokeWidth={2} onPointerDown={(e) => beginTransform(e, 'resize', c)} style={{ cursor: 'nwse-resize' }} />;
                  })}
                  {/* rotate handle */}
                  <line x1={it.x} y1={it.y - b.h / 2} x2={it.x} y2={it.y - b.h / 2 - 30} stroke="#8b5cf6" strokeWidth={2}/>
                  <circle cx={it.x} cy={it.y - b.h / 2 - 30} r={6} fill="#fff" stroke="#8b5cf6" strokeWidth={2} onPointerDown={(e) => beginTransform(e, 'rotate')} style={{ cursor: 'grab' }}/>
                  {/* path nodes */}
                  {it.kind === 'path' && (it.points || []).map((p, n) => {
                    const hs = it.handles?.length === it.points?.length ? it.handles : bezierHandles(it.points || []);
                    const h = hs[n];
                    return <g key={n}>
                      <line x1={p.x} y1={p.y} x2={h.in.x} y2={h.in.y} stroke="#8b5cf6" strokeWidth="1.5"/>
                      <line x1={p.x} y1={p.y} x2={h.out.x} y2={h.out.y} stroke="#8b5cf6" strokeWidth="1.5"/>
                      <circle cx={h.in.x} cy={h.in.y} r={4.5} fill="#8b5cf6" stroke="#fff" strokeWidth={1.5} onPointerDown={(e) => dragHandle(e, it, n, 'in')}/>
                      <circle cx={h.out.x} cy={h.out.y} r={4.5} fill="#8b5cf6" stroke="#fff" strokeWidth={1.5} onPointerDown={(e) => dragHandle(e, it, n, 'out')}/>
                      <circle cx={p.x} cy={p.y} r={6.5} fill="#fff" stroke="#8b5cf6" strokeWidth={2} onPointerDown={(e) => dragNode(e, it, n)}/>
                    </g>;
                  })}
                </>}
              </g>;
            })}
            {!items.length && <text x={canvasSize.w / 2} y={canvasSize.h / 2} textAnchor="middle" fill="#9294a5" fontSize="18">Choose a drawing tool to start</text>}
             {editingTextId && (() => {
              const it = items.find((i) => i.id === editingTextId);
              if (!it) return null;
              return <foreignObject x={it.x - it.w / 2} y={it.y - it.h / 2} width={it.w} height={it.h}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', background: '#0008' }}>
                  <input autoFocus value={it.text || ''} onChange={(e) => setItems((a) => a.map((v) => v.id === it.id ? { ...v, text: e.target.value } : v))} onBlur={() => setEditingTextId(null)} onKeyDown={(e) => { if (e.key === 'Enter') setEditingTextId(null); }} style={{ width: '90%', fontSize: 14, padding: 4 }}/>
                </div>
              </foreignObject>;
            })()}
          </svg>
        </div>
        <div className="logo-canvas-foot"><span>{items.length} objects</span><span>{tool === 'paint' ? 'Brushing inside shape' : tool === 'pen' ? 'Drag to draw' : 'Select or edit'}</span></div>
      </div>

      {/* properties (right side) */}
      <div className="logo-properties">
        <Panel title="Brand identity">
          <Field label="Brand name"><TextInput value={name} onChange={(e) => { setName(e.target.value); setItems((a) => a.map((i) => (i.role === 'brand-name' ? { ...i, text: e.target.value } : i))); }} /></Field>
          <Field label="Tagline"><TextInput value={tagline} onChange={(e) => { setTagline(e.target.value); setItems((a) => a.map((i) => (i.role === 'tagline' ? { ...i, text: e.target.value } : i))); }} /></Field>
          <UploadBox accept=".json,application/json" onFiles={() => {}} label="Import (drop a .picses.json)" hint="Coming from Image Studio — merge manually" />
        </Panel>
        {sharedColors.length > 0 && <Panel title="Shared palette">
          <div className="shared-color-row">{sharedColors.map((v, i) => <button key={`${v}-${i}`} title={v} style={{ background: v }} onClick={() => { setFill(v); update({ fill: v }); }} />)}</div>
        </Panel>}
        <Panel title="Appearance">
          <Field label="Fill"><TextInput type="color" value={fill} onChange={(e) => { setFill(e.target.value); update({ fill: e.target.value }); }} /></Field>
          <Field label="Stroke"><TextInput type="color" value={stroke} onChange={(e) => { setStroke(e.target.value); update({ stroke: e.target.value }); }} /></Field>
          <Field label={`Stroke width · ${strokeWidth}px`}><input className="range" type="range" min="0" max="32" value={strokeWidth} onChange={(e) => { setStrokeWidth(+e.target.value); update({ strokeWidth: +e.target.value }); }} /></Field>
        </Panel>
        {active && <Panel title="Selected">
          <Field label="Type"><TextInput value={active.kind} disabled /></Field>
          {active.kind === 'text' && <>
            <Field label="Text"><TextInput value={active.text || ''} onChange={(e) => update({ text: e.target.value }, { debounce: true })} /></Field>
            <Field label="Font"><Select value={active.fontFamily || font} onChange={(e) => update({ fontFamily: e.target.value })}>{!['Arial', 'Georgia', 'Verdana', 'Trebuchet MS', 'Times New Roman', 'Courier New'].includes(active.fontFamily || '') && <option>{active.fontFamily}</option>}<option>Arial</option><option>Georgia</option><option>Verdana</option><option>Trebuchet MS</option><option>Times New Roman</option><option>Courier New</option></Select></Field>
            <Field label={`Size · ${active.fontSize || 48}px`}><input className="range" type="range" min="10" max="160" value={active.fontSize || 48} onChange={(e) => update({ fontSize: +e.target.value }, { debounce: true })} /></Field>
            <Field label={`Spacing · ${active.letterSpacing || 0}px`}><input className="range" type="range" min="-5" max="24" step="0.5" value={active.letterSpacing || 0} onChange={(e) => update({ letterSpacing: +e.target.value }, { debounce: true })} /></Field>
            <Field label="Weight"><Select value={active.weight || '700'} onChange={(e) => update({ weight: e.target.value })}><option value="400">Regular</option><option value="500">Medium</option><option value="600">Semibold</option><option value="700">Bold</option><option value="800">Extra bold</option></Select></Field>
          </>}
          <Field label={`Rotation · ${Math.round(active.rotation || 0)}°`}><input className="range" type="range" min="-180" max="180" value={active.rotation || 0} onChange={(e) => update({ rotation: +e.target.value })} /></Field>
          <div className="button-row">
            <button className="button button-secondary button-small" onClick={() => toggleLock(active.id)}>{active.locked ? <Unlock size={14}/> : <Lock size={14}/>} {active.locked ? 'Unlock' : 'Lock'}</button>
            <button className="button button-secondary button-small" onClick={() => { if (paintable) { setTool('paint'); setDrawer('paint'); } }} disabled={!paintable}><Brush size={14}/> Paint</button>
          </div>
        </Panel>}
        <Panel title="Layers">
          <div className="layer-list">
            {items.map((i, n) => <div key={i.id} className={`layer-row ${selected === i.id ? 'active' : ''}`}>
              <button className="logo-layer-select" onClick={() => { setSelected(i.id); setSelectedIds([i.id]); }}><span className="layer-index">{n + 1}</span><span>{i.kind === 'text' ? i.text : i.kind}</span><span className="layer-kind">{i.kind}</span></button>
              <div className="logo-layer-actions">
                <button title={i.locked ? 'Unlock' : 'Lock'} onClick={() => toggleLock(i.id)} className={i.locked ? 'active' : ''}>{i.locked ? <Lock size={12}/> : <Unlock size={12}/>}</button>
                <button title="Move up" disabled={n >= items.length - 1} onClick={() => reorderItem(n, 1)}><ChevronUp size={12}/></button>
                <button title="Move down" disabled={n === 0} onClick={() => reorderItem(n, -1)}><ChevronDown size={12}/></button>
              </div>
            </div>)}
            {!items.length && <p className="empty-small">No objects yet.</p>}
          </div>
        </Panel>
      </div>

      {/* canvas drawer */}
      {drawer === 'canvas' && <div className="logo-canvas-drawer">
        <div className="logo-canvas-drawer-head"><strong>Canvas size & background</strong><button onClick={() => setDrawer(null)} aria-label="Close"><X size={16}/></button></div>
        <div className="logo-canvas-preset-row">{CANVAS_PRESETS.map((p) => <button key={p.label} className={canvasSize.w === p.w && canvasSize.h === p.h ? 'active' : ''} onClick={() => setCanvasSize({ w: p.w, h: p.h })}><span>{p.label}</span><small>{p.w} × {p.h}</small></button>)}</div>
        <div className="two-fields">
          <Field label="Width"><TextInput type="number" min="200" max="4096" value={canvasSize.w} onChange={(e) => setCanvasSize({ w: Math.max(200, Math.min(4096, +e.target.value || 800)), h: canvasSize.h })} /></Field>
          <Field label="Height"><TextInput type="number" min="200" max="4096" value={canvasSize.h} onChange={(e) => setCanvasSize({ w: canvasSize.w, h: Math.max(200, Math.min(4096, +e.target.value || 600)) })} /></Field>
        </div>
        <Field label="Canvas background"><div className="logo-canvas-bg-row"><input type="color" value={canvasBg === 'transparent' ? '#ffffff' : canvasBg} onChange={(e) => setCanvasBg(e.target.value)} /><button className={`button button-ghost button-small ${canvasBg === 'transparent' ? 'active' : ''}`} onClick={() => setCanvasBg('transparent')}>Transparent</button></div></Field>
      </div>}
    </div>
  </StudioFrame>;
}                                                                                                             }
