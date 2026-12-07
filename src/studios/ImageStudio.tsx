import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, Bold, Check, ChevronDown, ChevronUp,
  Circle, Copy, Download, ImagePlus, Layers3, Lock, Maximize, Minus, Move, Pencil,
  Plus, RotateCw, Square, Trash2, Type, Undo2, Redo2, X, ZoomIn, ZoomOut, Triangle,
  Palette, SlidersHorizontal, Replace, FlipHorizontal, Eye, EyeOff, Unlock, DownloadCloud,
} from 'lucide-react';
import StudioFrame, { Panel, UploadBox } from '../components/StudioFrame';
import { Field, TextInput } from '../components/Field';
import { blobToDataUrl, canvasBlob, db, downloadBlob, downloadText, fileToImage, readFileAsDataURL } from '../lib/storage';
import { useAutoSaveProject } from '../lib/useAutoSaveProject';

/* ---------- types ---------- */
type Kind = 'text' | 'rect' | 'circle' | 'ellipse' | 'line' | 'triangle' | 'star' | 'path' | 'image' | 'preset';
type Corner = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type FilterState = { brightness?: number; contrast?: number; saturate?: number; blur?: number; grayscale?: number };
type GradientStop = { color: string; position: number };
type Layer = {
  id: number; kind: Kind; value: string;
  x: number; y: number; w: number; h: number;
  color: string; stroke: string; strokeWidth: number;
  size: number; fontFamily: string; letterSpacing: number;
  weight?: string; opacity: number; lineHeight?: number; textAlign?: CanvasTextAlign;
  rotation?: number; visible?: boolean; locked?: boolean; flipX?: boolean; flipY?: boolean;
  points?: { x: number; y: number }[]; data?: string; assetId?: string;
  blendMode?: GlobalCompositeOperation;
  filter?: FilterState;
  fillType?: 'solid' | 'gradient';
  gradient?: { type: 'linear' | 'radial'; stops: GradientStop[] };
  radius?: number;
  preset?: string;
};
type Drawer = 'font' | 'size' | 'weight' | 'lineHeight' | 'color' | 'opacity' | 'stroke' | 'shape' | 'layers' | 'canvas' | 'filter' | null;
type Transform = {
  mode: 'move' | 'resize' | 'rotate';
  id: number;
  corner?: Corner;
  startPointer: { x: number; y: number };
  startLayer: Layer;
  startBounds: { w: number; h: number };
  startPositions: Map<number, { x: number; y: number }>;
};

/* ---------- constants ---------- */
const FONTS = ['Arial','Inter','Roboto','Poppins','Montserrat','Georgia','Playfair Display','Verdana','Trebuchet MS','Times New Roman','Courier New'];
const BLEND_MODES: GlobalCompositeOperation[] = ['source-over','multiply','screen','overlay','darken','lighten','color-dodge','color-burn','hard-light','soft-light','difference','exclusion','hue','saturation','color','luminosity'];
const CANVAS_PRESETS = [
  { label: 'Square · 1:1',   w: 1080, h: 1080 },
  { label: 'Portrait · 4:5', w: 1080, h: 1350 },
  { label: 'Story · 9:16',   w: 1080, h: 1920 },
  { label: 'Landscape 16:9', w: 1920, h: 1080 },
  { label: 'Twitter Header', w: 1500, h: 500 },
  { label: 'A4 Print',       w: 2480, h: 3508 },
  { label: 'HD · 1280×720',  w: 1280, h: 720 },
  { label: 'Default',        w: 1000, h: 720 },
];
const SHAPE_PRESETS = ['arrow','heart','cross','hexagon','pentagon','speech','badge','chevron','drop'] as const;
type ShapePreset = typeof SHAPE_PRESETS[number];

/* ---------- shape renderers ---------- */
const PRESET_PATHS: Record<ShapePreset, (ctx: CanvasRenderingContext2D, w: number, h: number) => void> = {
  arrow: (ctx, w, h) => { const hw=w/2,hh=h/2,sh=h*.3; ctx.moveTo(-hw,-sh/2); ctx.lineTo(hw*.3,-sh/2); ctx.lineTo(hw*.3,-hh); ctx.lineTo(hw,0); ctx.lineTo(hw*.3,hh); ctx.lineTo(hw*.3,sh/2); ctx.lineTo(-hw,sh/2); ctx.closePath(); },
  heart: (ctx, w, h) => { const hw=w/2,hh=h/2; ctx.moveTo(0,hh); ctx.bezierCurveTo(-hw*1.2,hh*.3,-hw,-hh,0,-hh*.4); ctx.bezierCurveTo(hw,-hh,hw*1.2,hh*.3,0,hh); ctx.closePath(); },
  cross: (ctx, w, h) => { const hw=w/2,hh=h/2,t=Math.min(w,h)*.25; ctx.moveTo(-t,-hh); ctx.lineTo(t,-hh); ctx.lineTo(t,-t); ctx.lineTo(hw,-t); ctx.lineTo(hw,t); ctx.lineTo(t,t); ctx.lineTo(t,hh); ctx.lineTo(-t,hh); ctx.lineTo(-t,t); ctx.lineTo(-hw,t); ctx.lineTo(-hw,-t); ctx.lineTo(-t,-t); ctx.closePath(); },
  hexagon: (ctx, w, h) => { const hw=w/2,hh=h/2; for(let i=0;i<6;i++){const a=-Math.PI/2+i*Math.PI/3,x=Math.cos(a)*hw,y=Math.sin(a)*hh; i?ctx.lineTo(x,y):ctx.moveTo(x,y);} ctx.closePath(); },
  pentagon: (ctx, w, h) => { const hw=w/2,hh=h/2; for(let i=0;i<5;i++){const a=-Math.PI/2+i*2*Math.PI/5,x=Math.cos(a)*hw,y=Math.sin(a)*hh; i?ctx.lineTo(x,y):ctx.moveTo(x,y);} ctx.closePath(); },
  speech: (ctx, w, h) => { const hw=w/2,hh=h/2,r=Math.min(w,h)*.15; ctx.roundRect(-hw,-hh,w,h*.75,r); ctx.moveTo(-hw*.1,hh*.25); ctx.lineTo(-hw*.3,hh); ctx.lineTo(hw*.1,hh*.25); },
  badge: (ctx, w, h) => { const hw=w/2,hh=h/2; for(let i=0;i<24;i++){const a=-Math.PI/2+i*Math.PI/12,r=i%2===0?1:.82,x=Math.cos(a)*hw*r,y=Math.sin(a)*hh*r; i?ctx.lineTo(x,y):ctx.moveTo(x,y);} ctx.closePath(); },
  chevron: (ctx, w, h) => { const hw=w/2,hh=h/2,sh=h*.25; ctx.moveTo(-hw,-hh); ctx.lineTo(hw,0); ctx.lineTo(-hw,hh); ctx.lineTo(-hw,sh); ctx.lineTo(hw*.4,0); ctx.lineTo(-hw,-sh); ctx.closePath(); },
  drop: (ctx, w, h) => { const hw=w/2,hh=h/2; ctx.moveTo(0,-hh); ctx.bezierCurveTo(hw,-hh*.2,hw,hh*.7,0,hh); ctx.bezierCurveTo(-hw,hh*.7,-hw,-hh*.2,0,-hh); ctx.closePath(); },
};

/* ---------- helpers ---------- */
const parseProject = (raw?: string) => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } };
const buildFilter = (f?: FilterState) => {
  if (!f) return 'none';
  const p: string[] = [];
  if (f.brightness !== undefined && f.brightness !== 1) p.push(`brightness(${f.brightness})`);
  if (f.contrast !== undefined && f.contrast !== 1) p.push(`contrast(${f.contrast})`);
  if (f.saturate !== undefined && f.saturate !== 1) p.push(`saturate(${f.saturate})`);
  if (f.blur !== undefined && f.blur > 0) p.push(`blur(${f.blur}px)`);
  if (f.grayscale !== undefined && f.grayscale > 0) p.push(`grayscale(${f.grayscale})`);
  return p.length ? p.join(' ') : 'none';
};
const makeLayer = (kind: Kind, preset = 'arrow'): Layer => ({
  id: Date.now() + Math.floor(Math.random() * 1000),
  kind,
  value: kind === 'text' ? 'Your text' : kind === 'preset' ? preset[0].toUpperCase() + preset.slice(1) : '',
  x: 500, y: 360,
  w: kind === 'line' ? 220 : kind === 'text' ? 300 : 180,
  h: kind === 'text' ? 70 : kind === 'circle' ? 180 : 140,
  color: kind === 'path' ? 'transparent' : '#ffffff',
  stroke: '#ffffff',
  strokeWidth: kind === 'path' ? 5 : 0,
  size: 44, fontFamily: 'Arial', letterSpacing: 0, opacity: 1, lineHeight: 1.2,
  textAlign: 'center', visible: true,
  radius: kind === 'rect' ? 0 : undefined,
  preset: kind === 'preset' ? preset : undefined,
});

export default function ImageStudio({ onBack, onSave, initialData }: { onBack: () => void; onSave: (name: string, data: string) => void; initialData?: string }) {
  const parsed = useMemo(() => parseProject(initialData), [initialData]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bgRef = useRef<HTMLInputElement>(null);
  const transform = useRef<Transform | null>(null);
  const drawing = useRef(false);
  const historyStart = useRef<Layer[] | null>(null);
  const imageCache = useRef<Map<number, HTMLImageElement>>(new Map());
  const textCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  if (!textCtxRef.current) textCtxRef.current = document.createElement('canvas').getContext('2d');

  const [canvasSize, setCanvasSize] = useState({ w: parsed?.width || 1000, h: parsed?.height || 720 });
  const [layers, setLayers] = useState<Layer[]>(() => {
    if (!Array.isArray(parsed?.layers)) return [];
    return parsed.layers.map((l: Partial<Layer>) => ({
      ...makeLayer(l.kind || 'text'),
      ...l,
      id: l.id ?? Date.now() + Math.random(),
      visible: l.visible ?? true,
    }));
  });
  const [selected, setSelected] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [tool, setTool] = useState<'select' | 'draw'>('select');
  const [bg, setBg] = useState(parsed?.bg || '#27243a');
  const [name, setName] = useState(parsed?.name || 'Untitled design');
  const [history, setHistory] = useState<Layer[][]>([]);
  const [future, setFuture] = useState<Layer[][]>([]);
  const [baseData, setBaseData] = useState<string | undefined>(parsed?.baseData);
  const [base, setBase] = useState<HTMLImageElement | null>(null);
  const [defaultFont, setDefaultFont] = useState('Arial');
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [sharedColors, setSharedColors] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('picses-shared-palette') || '[]'); } catch { return []; } });
  const [imageRevision, setImageRevision] = useState(0);
  const [showLayers, setShowLayers] = useState(false);
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [containerW, setContainerW] = useState(1000);
  const [exportOpen, setExportOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const active = layers.find((l) => l.id === selected) || null;

  /* ---------- selection helpers ---------- */
  const selectLayer = (id: number) => { setSelected(id); setSelectedIds([id]); };

  /* ---------- history ---------- */
  const commit = useCallback((next: Layer[]) => {
    setHistory((h) => [...h.slice(-39), layers]);
    setFuture([]);
    setLayers(next);
  }, [layers]);
  const undo = () => {
    if (!history.length) return;
    setFuture((f) => [...f.slice(-39), layers]);
    setLayers(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
  };
  const redo = () => {
    if (!future.length) return;
    setHistory((h) => [...h.slice(-39), layers]);
    setLayers(future[future.length - 1]);
    setFuture((f) => f.slice(0, -1));
  };
  const patch = (id: number, changes: Partial<Layer>) => setLayers((cur) => cur.map((l) => (l.id === id ? { ...l, ...changes } : l)));
  const update = (changes: Partial<Layer>) => { if (selected !== null) patch(selected, changes); };
  const rememberDrag = () => { historyStart.current = layers; };

  /* ---------- text metrics ---------- */
  const textMetrics = useMemo(() => {
    const ctx = textCtxRef.current;
    const out = new Map<number, { w: number; h: number }>();
    if (!ctx) return out;
    for (const l of layers) {
      if (l.kind !== 'text') continue;
      ctx.font = `${l.weight || '700'} ${l.size}px "${l.fontFamily || 'Arial'}"`;
      if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${l.letterSpacing || 0}px`;
      const lines = l.value.split('\n');
      let maxW = 0;
      for (const line of lines) maxW = Math.max(maxW, ctx.measureText(line || ' ').width);
      out.set(l.id, { w: Math.max(maxW, 8), h: lines.length * l.size * (l.lineHeight || 1.2) });
    }
    return out;
  }, [layers]);

  const boundsOf = useCallback((l: Layer): { w: number; h: number } => {
    if (l.kind === 'text') return textMetrics.get(l.id) || { w: l.w, h: l.h };
    return { w: l.w, h: l.h };
  }, [textMetrics]);

  /* ---------- zoom ---------- */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setContainerW(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const effectiveZoom = zoomMode === 'fit' ? Math.min(1, containerW / canvasSize.w) : zoomMode;

  /* ---------- base + image loading ---------- */
  useEffect(() => {
    if (!baseData) { setBase(null); return; }
    const img = new Image();
    img.onload = () => setBase(img);
    img.src = baseData;
  }, [baseData]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(layers.map(async (layer) => {
      if (!layer.assetId) return layer;
      const asset = await db.assets.get(layer.assetId);
      return asset ? { ...layer, data: await blobToDataUrl(asset.blob) } : layer;
    })).then((next) => {
      if (!cancelled && next.some((v, i) => v.data !== layers[i]?.data)) setLayers(next);
    });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line

  useEffect(() => {
    layers.filter((l) => l.kind === 'image' && l.data).forEach((l) => {
      if (!imageCache.current.has(l.id)) {
        const im = new Image();
        im.onload = () => setImageRevision((v) => v + 1);
        im.src = l.data!;
        imageCache.current.set(l.id, im);
      }
    });
  }, [layers]);

  /* ---------- palette ---------- */
  useEffect(() => {
    const onPalette = (event: Event) => setSharedColors((event as CustomEvent<{ colors: string[] }>).detail?.colors || []);
    window.addEventListener('picses:palette-updated', onPalette);
    return () => window.removeEventListener('picses:palette-updated', onPalette);
  }, []);

  /* ---------- draw ---------- */
  const resolveFill = (ctx: CanvasRenderingContext2D, l: Layer): string | CanvasGradient => {
    if (l.fillType === 'gradient' && l.gradient && l.gradient.stops.length >= 2) {
      const stops = [...l.gradient.stops].sort((a, b) => a.position - b.position);
      const g = l.gradient.type === 'radial'
        ? ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(l.w, l.h) / 2)
        : ctx.createLinearGradient(-l.w / 2, 0, l.w / 2, 0);
      stops.forEach((s) => g.addColorStop(Math.max(0, Math.min(1, s.position / 100)), s.color));
      return g;
    }
    return l.color;
  };

  const drawLayer = useCallback((ctx: CanvasRenderingContext2D, l: Layer) => {
    if (l.visible === false) return;
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate((l.rotation || 0) * Math.PI / 180);
    ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
    ctx.globalAlpha = l.opacity ?? 1;
    if (l.blendMode) ctx.globalCompositeOperation = l.blendMode;
    if (l.kind === 'image') ctx.filter = buildFilter(l.filter);
    ctx.fillStyle = l.color;
    ctx.strokeStyle = l.stroke;
    ctx.lineWidth = l.strokeWidth;

    if (l.kind === 'text') {
      ctx.font = `${l.weight || '700'} ${l.size}px "${l.fontFamily || 'Arial'}"`;
      ctx.textAlign = l.textAlign || 'center';
      ctx.textBaseline = 'middle';
      if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${l.letterSpacing || 0}px`;
      const lines = l.value.split('\n');
      const lh = l.size * (l.lineHeight || 1.2);
      lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * lh));
    } else if (l.kind === 'rect') {
      ctx.fillStyle = resolveFill(ctx, l);
      if (l.radius && l.radius > 0 && 'roundRect' in ctx) {
        ctx.beginPath();
        ctx.roundRect(-l.w / 2, -l.h / 2, l.w, l.h, l.radius);
        ctx.fill();
        if (l.strokeWidth) ctx.stroke();
      } else {
        ctx.fillRect(-l.w / 2, -l.h / 2, l.w, l.h);
        if (l.strokeWidth) ctx.strokeRect(-l.w / 2, -l.h / 2, l.w, l.h);
      }
    } else if (l.kind === 'circle' || l.kind === 'ellipse') {
      ctx.fillStyle = resolveFill(ctx, l);
      ctx.beginPath();
      ctx.ellipse(0, 0, l.w / 2, l.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      if (l.strokeWidth) ctx.stroke();
    } else if (l.kind === 'line') {
      ctx.beginPath();
      ctx.moveTo(-l.w / 2, 0);
      ctx.lineTo(l.w / 2, 0);
      ctx.stroke();
    } else if (l.kind === 'triangle') {
      ctx.fillStyle = resolveFill(ctx, l);
      ctx.beginPath();
      ctx.moveTo(0, -l.h / 2);
      ctx.lineTo(-l.w / 2, l.h / 2);
      ctx.lineTo(l.w / 2, l.h / 2);
      ctx.closePath();
      ctx.fill();
      if (l.strokeWidth) ctx.stroke();
    } else if (l.kind === 'star') {
      ctx.fillStyle = resolveFill(ctx, l);
      ctx.beginPath();
      for (let n = 0; n < 10; n++) {
        const r = n % 2 ? l.w * .22 : l.w * .5;
        const a = -Math.PI / 2 + n * Math.PI / 5;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        n ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      if (l.strokeWidth) ctx.stroke();
    } else if (l.kind === 'path') {
      ctx.beginPath();
      (l.points || []).forEach((p, i) => i ? ctx.lineTo(p.x - l.x, p.y - l.y) : ctx.moveTo(p.x - l.x, p.y - l.y));
      ctx.stroke();
    } else if (l.kind === 'image' && l.data) {
      const im = imageCache.current.get(l.id);
      if (im?.complete && im.naturalWidth) ctx.drawImage(im, -l.w / 2, -l.h / 2, l.w, l.h);
    } else if (l.kind === 'preset' && l.preset && PRESET_PATHS[l.preset as ShapePreset]) {
      ctx.beginPath();
      PRESET_PATHS[l.preset as ShapePreset](ctx, l.w, l.h);
      ctx.fillStyle = resolveFill(ctx, l);
      ctx.fill();
      if (l.strokeWidth) ctx.stroke();
    }

    ctx.restore();
  }, []);

  const drawScene = useCallback((ctx: CanvasRenderingContext2D, opts: { drawSelection?: boolean } = {}) => {
    ctx.clearRect(0, 0, canvasSize.w, canvasSize.h);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvasSize.w, canvasSize.h);
    if (base) {
      const scale = Math.min(canvasSize.w / base.width, canvasSize.h / base.height);
      const w = base.width * scale, h = base.height * scale;
      ctx.drawImage(base, (canvasSize.w - w) / 2, (canvasSize.h - h) / 2, w, h);
    }
    for (const l of layers) drawLayer(ctx, l);

    if (opts.drawSelection && active && active.visible !== false) {
      const b = boundsOf(active);
      ctx.save();
      ctx.translate(active.x, active.y);
      ctx.rotate((active.rotation || 0) * Math.PI / 180);
      ctx.strokeStyle = '#9b83ff';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(-b.w / 2 - 7, -b.h / 2 - 7, b.w + 14, b.h + 14);
      ctx.setLineDash([]);
      // handles
      const half = 5;
      const handles: [number, number][] = [
        [-b.w / 2, -b.h / 2], [0, -b.h / 2], [b.w / 2, -b.h / 2],
        [b.w / 2, 0], [b.w / 2, b.h / 2], [0, b.h / 2],
        [-b.w / 2, b.h / 2], [-b.w / 2, 0],
      ];
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#9b83ff';
      for (const [hx, hy] of handles) {
        ctx.fillRect(hx - half, hy - half, half * 2, half * 2);
        ctx.strokeRect(hx - half, hy - half, half * 2, half * 2);
      }
      // rotate handle
      const ry = -b.h / 2 - 30;
      ctx.beginPath();
      ctx.moveTo(0, -b.h / 2);
      ctx.lineTo(0, ry);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, ry, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }, [active, bg, base, boundsOf, canvasSize.h, canvasSize.w, drawLayer, layers]);

  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    c.width = canvasSize.w;
    c.height = canvasSize.h;
    drawScene(ctx, { drawSelection: true });
  }, [canvasSize.h, canvasSize.w, drawScene, imageRevision]);

  /* ---------- pointer helpers ---------- */
  const coords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!, r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height };
  };
  const hitHandle = (p: { x: number; y: number }, layer: Layer): { mode: 'resize' | 'rotate'; corner?: Corner } | null => {
    const b = boundsOf(layer);
    const dx = p.x - layer.x, dy = p.y - layer.y;
    const r = -(layer.rotation || 0) * Math.PI / 180;
    const lx = dx * Math.cos(r) - dy * Math.sin(r);
    const ly = dx * Math.sin(r) + dy * Math.cos(r);
    const tol = 9;
    const ry = -b.h / 2 - 30;
    if (Math.hypot(lx, ly - ry) <= tol + 3) return { mode: 'rotate' };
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

  const pointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = coords(e);
    if (tool === 'draw') {
      rememberDrag();
      drawing.current = true;
      const item: Layer = { ...makeLayer('path'), x: p.x, y: p.y, w: 1, h: 1, points: [p] };
      setLayers((a) => [...a, item]);
      setSelected(item.id);
      setSelectedIds([item.id]);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (active) {
      const hit = hitHandle(p, active);
      if (hit) {
        rememberDrag();
        transform.current = {
          mode: hit.mode,
          id: active.id,
          corner: hit.corner,
          startPointer: p,
          startLayer: { ...active },
          startBounds: boundsOf(active),
          startPositions: new Map([[active.id, { x: active.x, y: active.y }]]),
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
    const found = [...layers].reverse().find((l) => {
      if (l.visible === false || l.locked) return false;
      const b = boundsOf(l);
      return p.x >= l.x - b.w / 2 - 4 && p.x <= l.x + b.w / 2 + 4 && p.y >= l.y - b.h / 2 - 4 && p.y <= l.y + b.h / 2 + 4;
    });
    if (found) {
      let next: number[];
      if (e.shiftKey) {
        next = selectedIds.includes(found.id) ? selectedIds.filter((id) => id !== found.id) : [...selectedIds, found.id];
        if (!next.length) next = [found.id];
      } else {
        next = [found.id];
      }
      setSelectedIds(next);
      setSelected(next.includes(found.id) ? found.id : next[0]);
      rememberDrag();
      const startPositions = new Map<number, { x: number; y: number }>();
      layers.forEach((l) => { if (next.includes(l.id)) startPositions.set(l.id, { x: l.x, y: l.y }); });
      transform.current = {
        mode: 'move',
        id: found.id,
        startPointer: p,
        startLayer: { ...found },
        startBounds: boundsOf(found),
        startPositions,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    } else {
      setSelected(null);
      setSelectedIds([]);
      setDrawer(null);
    }
  };

  const pointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = coords(e);
    if (drawing.current && selected !== null) {
      setLayers((a) => a.map((l) => (l.id === selected ? { ...l, points: [...(l.points || []), p], w: Math.max(1, Math.abs(p.x - l.x)), h: Math.max(1, Math.abs(p.y - l.y)) } : l)));
      return;
    }
    const t = transform.current;
    if (!t) return;
    if (t.mode === 'move') {
      const dx = p.x - t.startPointer.x, dy = p.y - t.startPointer.y;
      setLayers((a) => a.map((l) => {
        const start = t.startPositions.get(l.id);
        if (!start) return l;
        const b = boundsOf(l);
        const nx = Math.max(-b.w * 0.5, Math.min(canvasSize.w + b.w * 0.5, start.x + dx));
        const ny = Math.max(-b.h * 0.5, Math.min(canvasSize.h + b.h * 0.5, start.y + dy));
        return { ...l, x: nx, y: ny };
      }));
    } else if (t.mode === 'rotate') {
      const startAngle = Math.atan2(t.startPointer.y - t.startLayer.y, t.startPointer.x - t.startLayer.x);
      const current = Math.atan2(p.y - t.startLayer.y, p.x - t.startLayer.x);
      const deg = (t.startLayer.rotation || 0) + (current - startAngle) * 180 / Math.PI;
      setLayers((a) => a.map((l) => (l.id === t.id ? { ...l, rotation: deg } : l)));
    } else if (t.mode === 'resize') {
      const r = (t.startLayer.rotation || 0) * Math.PI / 180;
      const cos = Math.cos(r), sin = Math.sin(r);
      const rotate = (x: number, y: number) => ({ x: x * cos - y * sin, y: x * sin + y * cos });
      const bw = t.startBounds.w, bh = t.startBounds.h;
      const corner = t.corner!;
      const anchors: Record<Corner, [number, number]> = {
        nw: [bw / 2, bh / 2], n: [0, bh / 2], ne: [-bw / 2, bh / 2],
        e: [-bw / 2, 0], se: [-bw / 2, -bh / 2], s: [0, -bh / 2],
        sw: [bw / 2, -bh / 2], w: [bw / 2, 0],
      };
      const [alx, aly] = anchors[corner];
      const rotatedAnchor = rotate(alx, aly);
      const anchorWorld = { x: t.startLayer.x + rotatedAnchor.x, y: t.startLayer.y + rotatedAnchor.y };
      const vx = p.x - anchorWorld.x, vy = p.y - anchorWorld.y;
      const vlx = vx * Math.cos(-r) - vy * Math.sin(-r);
      const vly = vx * Math.sin(-r) + vy * Math.cos(-r);
      let newW = corner.includes('w') || corner.includes('e') ? Math.abs(vlx) : bw;
      let newH = corner.includes('n') || corner.includes('s') ? Math.abs(vly) : bh;
      if (e.shiftKey && bw > 0 && bh > 0) {
        const ratio = bw / bh;
        if (newW / newH > ratio) newW = newH * ratio; else newH = newW / ratio;
      }
      newW = Math.max(20, newW);
      newH = Math.max(20, newH);
      if (t.startLayer.kind === 'text') {
        const scale = newW / bw;
        setLayers((a) => a.map((l) => (l.id === t.id ? { ...l, size: Math.max(8, Math.round(t.startLayer.size * scale)) } : l)));
        return;
      }
      const signX = corner.includes('e') ? 1 : corner.includes('w') ? -1 : 0;
      const signY = corner.includes('s') ? 1 : corner.includes('n') ? -1 : 0;
      const centerOffset = rotate(signX * newW / 2, signY * newH / 2);
      const cx = anchorWorld.x + centerOffset.x, cy = anchorWorld.y + centerOffset.y;
      setLayers((a) => a.map((l) => (l.id === t.id ? { ...l, x: cx, y: cy, w: newW, h: newH } : l)));
    }
  };

  const pointerUp = () => {
    if (drawing.current && selected !== null) {
      setLayers((a) => a.map((l) => {
        if (l.id !== selected || l.kind !== 'path' || !l.points?.length) return l;
        const xs = l.points.map((p) => p.x), ys = l.points.map((p) => p.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        return { ...l, x: (minX + maxX) / 2, y: (minY + maxY) / 2, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
      }));
    }
    if ((drawing.current || transform.current) && historyStart.current) {
      setHistory((h) => [...h.slice(-39), historyStart.current!]);
      setFuture([]);
    }
    drawing.current = false;
    transform.current = null;
    historyStart.current = null;
  };

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const handler = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const meta = ev.ctrlKey || ev.metaKey;
      if (meta && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
      if (meta && ev.key.toLowerCase() === 'd') { ev.preventDefault(); if (active) duplicateSelected(); return; }
      if (ev.key === 'Delete' || ev.key === 'Backspace') { if (selected !== null) { ev.preventDefault(); removeSelected(); } return; }
      if (ev.key === 'Escape') { setSelected(null); setSelectedIds([]); setDrawer(null); return; }
      if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(ev.key) && active) {
        ev.preventDefault();
        const step = ev.shiftKey ? 10 : 1;
        const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
        const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
        patch(active.id, { x: active.x + dx, y: active.y + dy });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }); // no deps — re-bound cheaply

  /* ---------- layer ops ---------- */
  const add = (kind: Kind, preset?: ShapePreset) => {
    const item = { ...makeLayer(kind, preset), x: canvasSize.w / 2, y: canvasSize.h / 2, fontFamily: defaultFont };
    commit([...layers, item]);
    setSelected(item.id);
    setSelectedIds([item.id]);
    setTool('select');
    if (kind === 'text') setDrawer('font');
    else if (kind === 'rect') setDrawer('color');
    else setDrawer(null);
  };
  const removeSelected = () => {
    if (selected === null) return;
    commit(layers.filter((l) => !selectedIds.includes(l.id)));
    setSelected(null);
    setSelectedIds([]);
    setDrawer(null);
  };
  const duplicateSelected = () => {
    if (!active) return;
    const copy: Layer = { ...active, id: Date.now(), x: active.x + 28, y: active.y + 28, value: active.kind === 'text' ? active.value : `${active.value} copy` };
    commit([...layers, copy]);
    setSelected(copy.id);
    setSelectedIds([copy.id]);
  };
  const reorderLayer = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= layers.length) return;
    const next = [...layers];
    [next[index], next[target]] = [next[target], next[index]];
    commit(next);
  };
  const alignSelected = (mode: 'left' | 'center-h' | 'right' | 'top' | 'middle-v' | 'bottom' | 'distribute-h' | 'distribute-v') => {
    if (selectedIds.length < 2) return;
    const targets = layers.filter((l) => selectedIds.includes(l.id));
    const boxes = targets.map((l) => { const b = boundsOf(l); return { l, left: l.x - b.w / 2, right: l.x + b.w / 2, top: l.y - b.h / 2, bottom: l.y + b.h / 2 }; });
    const minLeft = Math.min(...boxes.map((b) => b.left)), maxRight = Math.max(...boxes.map((b) => b.right));
    const minTop = Math.min(...boxes.map((b) => b.top)), maxBottom = Math.max(...boxes.map((b) => b.bottom));
    const updates = new Map<number, { x?: number; y?: number }>();
    if (mode === 'left') boxes.forEach((b) => updates.set(b.l.id, { x: b.l.x + (minLeft - b.left) }));
    if (mode === 'right') boxes.forEach((b) => updates.set(b.l.id, { x: b.l.x + (maxRight - b.right) }));
    if (mode === 'center-h') { const cx = (minLeft + maxRight) / 2; boxes.forEach((b) => updates.set(b.l.id, { x: b.l.x + (cx - b.l.x) })); }
    if (mode === 'top') boxes.forEach((b) => updates.set(b.l.id, { y: b.l.y + (minTop - b.top) }));
    if (mode === 'bottom') boxes.forEach((b) => updates.set(b.l.id, { y: b.l.y + (maxBottom - b.bottom) }));
    if (mode === 'middle-v') { const cy = (minTop + maxBottom) / 2; boxes.forEach((b) => updates.set(b.l.id, { y: b.l.y + (cy - b.l.y) })); }
    if (mode === 'distribute-h' || mode === 'distribute-v') {
      const axis = mode === 'distribute-h' ? 'x' : 'y';
      const sorted = [...boxes].sort((a, b) => (a.l[axis]) - (b.l[axis]));
      const first = sorted[0].l[axis], last = sorted[sorted.length - 1].l[axis];
      const span = last - first;
      sorted.forEach((b, i) => { if (i === 0 || i === sorted.length - 1) return; const target = first + span * i / (sorted.length - 1); updates.set(b.l.id, { [axis]: b.l[axis] + (target - b.l[axis]) } as any); });
    }
    commit(layers.map((l) => { const u = updates.get(l.id); return u ? { ...l, ...u } : l; }));
  };

  /* ---------- file ops ---------- */
  const load = async (files: FileList) => {
    const file = files[0]; if (!file) return;
    if (file.name.toLowerCase().endsWith('.json') || file.type === 'application/json') {
      try {
        const project = JSON.parse(await file.text());
        const source = Array.isArray(project.objects) ? project.objects : Array.isArray(project.layers) ? project.layers : [];
        const imported: Layer[] = source.filter((v: any) => ['text','rect','circle','ellipse','line','triangle','star','path','image','preset'].includes(v.kind)).map((v: any) => ({ ...makeLayer(v.kind, v.preset), ...v, id: Date.now() + Math.floor(Math.random() * 100000), visible: v.visible ?? true }));
        if (project.baseData) setBaseData(project.baseData);
        if (project.bg) setBg(project.bg);
        if (project.width) setCanvasSize({ w: project.width, h: project.height || 720 });
        if (!imported.length) throw new Error('No editable objects were found.');
        commit([...layers, ...imported]);
        selectLayer(imported[0].id);
        setName(project.name || file.name.replace(/\.json$/i, ''));
        return;
      } catch (error) { alert(error instanceof Error ? error.message : 'Could not import project'); return; }
    }
    const data = await readFileAsDataURL(file), im = await fileToImage(file);
    const scale = Math.min(700 / im.width, 500 / im.height, 1);
    const item: Layer = { ...makeLayer('image'), value: file.name, x: canvasSize.w / 2, y: canvasSize.h / 2, w: im.width * scale, h: im.height * scale, stroke: 'transparent', data };
    commit([...layers, item]);
    selectLayer(item.id);
  };
  const loadBackground = async (files: FileList) => { const file = files[0]; if (file) setBaseData(await readFileAsDataURL(file)); };

  useEffect(() => {
    const onAsset = (event: Event) => {
      const detail = (event as CustomEvent<{ data: string; name: string; assetId?: string }>).detail;
      if (!detail?.data) return;
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(700 / image.width, 500 / image.height, 1);
        const item: Layer = { ...makeLayer('image'), value: detail.name || 'Library image', x: canvasSize.w / 2, y: canvasSize.h / 2, w: image.width * scale, h: image.height * scale, stroke: 'transparent', data: detail.data, assetId: detail.assetId };
        commit([...layers, item]);
        selectLayer(item.id);
      };
      image.src = detail.data;
    };
    const onFont = (event: Event) => {
      const family = (event as CustomEvent<{ family: string }>).detail?.family;
      if (!family) return;
      setDefaultFont(family);
      if (selected !== null) patch(selected, { fontFamily: family });
      setDrawer('font');
    };
    window.addEventListener('picses:asset-picked', onAsset);
    window.addEventListener('picses:font-picked', onFont);
    return () => { window.removeEventListener('picses:asset-picked', onAsset); window.removeEventListener('picses:font-picked', onFont); };
  }, [layers, selected, canvasSize.h, canvasSize.w]); // eslint-disable-line

  /* ---------- save + export ---------- */
  const projectData = JSON.stringify({ format: 'picses-editable-project', version: 2, sourceStudio: 'image', name, bg, baseData, objects: layers, layers, width: canvasSize.w, height: canvasSize.h });
  const save = () => onSave(name, projectData);
  useAutoSaveProject(name, projectData, onSave);
  const exportProject = () => downloadText(JSON.stringify({ format: 'picses-editable-project', version: 2, sourceStudio: 'image', name, bg, baseData, objects: layers, width: canvasSize.w, height: canvasSize.h }, null, 2), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'design'}.picses.json`, 'application/json');

  const renderForExport = (transparent: boolean, scale = 1): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = Math.round(canvasSize.w * scale);
    c.height = Math.round(canvasSize.h * scale);
    const ctx = c.getContext('2d')!;
    ctx.scale(scale, scale);
    if (!transparent) { ctx.fillStyle = bg; ctx.fillRect(0, 0, canvasSize.w, canvasSize.h); }
    if (base) {
      const s = Math.min(canvasSize.w / base.width, canvasSize.h / base.height);
      const w = base.width * s, h = base.height * s;
      ctx.drawImage(base, (canvasSize.w - w) / 2, (canvasSize.h - h) / 2, w, h);
    }
    for (const l of layers) drawLayer(ctx, l);
    return c;
  };
  const exportAs = async (mime: string, transparent = false, scale = 1) => {
    const c = renderForExport(transparent, scale);
    const ext = mime.split('/')[1].replace('jpeg', 'jpg');
    downloadBlob(await canvasBlob(c, mime, mime === 'image/png' ? undefined : 0.92), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'design'}${scale === 2 ? '@2x' : ''}.${ext}`);
    setExportOpen(false);
  };
  const exportSelection = async () => {
    if (!selectedIds.length) return;
    const subset = layers.filter((l) => selectedIds.includes(l.id));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const l of subset) {
      const b = boundsOf(l);
      minX = Math.min(minX, l.x - b.w / 2); minY = Math.min(minY, l.y - b.h / 2);
      maxX = Math.max(maxX, l.x + b.w / 2); maxY = Math.max(maxY, l.y + b.h / 2);
    }
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(maxX - minX)); c.height = Math.max(1, Math.round(maxY - minY));
    const ctx = c.getContext('2d')!;
    ctx.translate(-minX, -minY);
    for (const l of subset) drawLayer(ctx, l);
    downloadBlob(await canvasBlob(c), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'selection'}-selection.png`);
    setExportOpen(false);
  };
  const copyToClipboard = async () => {
    try {
      const c = renderForExport(false, 1);
      const blob = await canvasBlob(c);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    } catch { alert('Clipboard copy is not available in this browser.'); }
    setExportOpen(false);
  };
  /* ---------- canvas ops ---------- */
  const applyCanvasSize = (w: number, h: number) => {
    setCanvasSize({ w: Math.max(100, Math.min(4096, Math.round(w))), h: Math.max(100, Math.min(4096, Math.round(h))) });
  };
  const centerAllLayers = () => commit(layers.map((l) => ({ ...l, x: canvasSize.w / 2, y: canvasSize.h / 2 })));

  /* ---------- drawer helper ---------- */
  const openDrawer = (key: Drawer) => setDrawer((cur) => (cur === key ? null : key));

  /* ---------- tools ---------- */
  const mainTools = [
    { id: 'image', label: 'Image', icon: <ImagePlus size={19}/>, run: () => fileRef.current?.click() },
    { id: 'shape', label: 'Shape', icon: <Square size={19}/>, run: () => openDrawer('shape') },
    { id: 'text', label: 'Text', icon: <Type size={19}/>, run: () => add('text') },
    { id: 'draw', label: 'Draw', icon: <Pencil size={19}/>, run: () => { setTool('draw'); setSelected(null); setSelectedIds([]); setDrawer(null); } },
    { id: 'canvas', label: 'Canvas', icon: <Maximize size={19}/>, run: () => openDrawer('canvas') },
    { id: 'layers', label: 'Layers', icon: <Layers3 size={19}/>, run: () => setShowLayers((v) => !v) },
    { id: 'color', label: 'Background', icon: <Palette size={19}/>, run: () => bgRef.current?.click() },
  ];
  const contextualTools = active
    ? active.kind === 'text'
      ? [
          { label: 'Edit', icon: <Type size={19}/>, run: () => openDrawer('font') },
          { label: 'Size', icon: <ZoomIn size={19}/>, run: () => openDrawer('size') },
          { label: 'Weight', icon: <Bold size={19}/>, run: () => openDrawer('weight') },
          { label: 'Spacing', icon: <SlidersHorizontal size={19}/>, run: () => openDrawer('lineHeight') },
          { label: 'Color', icon: <Palette size={19}/>, run: () => openDrawer('color') },
          { label: 'Align', icon: <AlignCenter size={19}/>, run: () => update({ textAlign: active.textAlign === 'center' ? 'left' : active.textAlign === 'left' ? 'right' : 'center' }) },
          { label: 'Duplicate', icon: <Copy size={19}/>, run: duplicateSelected },
          { label: 'Delete', icon: <Trash2 size={19}/>, run: removeSelected },
        ]
      : active.kind === 'image'
      ? [
          { label: 'Replace', icon: <Replace size={19}/>, run: () => fileRef.current?.click() },
          { label: 'Filters', icon: <SlidersHorizontal size={19}/>, run: () => openDrawer('filter') },
          { label: 'Appearance', icon: <Eye size={19}/>, run: () => openDrawer('opacity') },
          { label: 'Rotate', icon: <RotateCw size={19}/>, run: () => update({ rotation: ((active.rotation || 0) + 90) % 360 }) },
          { label: 'Flip H', icon: <FlipHorizontal size={19}/>, run: () => update({ flipX: !active.flipX }) },
          { label: 'Duplicate', icon: <Copy size={19}/>, run: duplicateSelected },
          { label: 'Delete', icon: <Trash2 size={19}/>, run: removeSelected },
        ]
      : [
          { label: 'Fill', icon: <Palette size={19}/>, run: () => openDrawer('color') },
          { label: 'Stroke', icon: <SlidersHorizontal size={19}/>, run: () => openDrawer('stroke') },
          { label: 'Size', icon: <ZoomIn size={19}/>, run: () => openDrawer('size') },
          { label: 'Rotate', icon: <RotateCw size={19}/>, run: () => update({ rotation: ((active.rotation || 0) + 15) % 360 }) },
          { label: 'Appearance', icon: <Eye size={19}/>, run: () => openDrawer('opacity') },
          { label: 'Duplicate', icon: <Copy size={19}/>, run: duplicateSelected },
          { label: 'Delete', icon: <Trash2 size={19}/>, run: removeSelected },
        ]
    : [];

  return <StudioFrame id="image" title="Image Studio" subtitle="A layered canvas with focused tools that adapt to what you select." onBack={onBack} onSave={save} actions={<>
    <button className="button button-ghost button-small" onClick={exportProject}><Download size={15}/> Editable project</button>
    <button className="button button-primary button-small" onClick={() => setExportOpen((v) => !v)}><DownloadCloud size={15}/> Export</button>
  </>}>
    <div className="picses-image-workspace">
      {/* top line */}
      <div className="picses-image-topline">
        <div>
          <input aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)} />
          <span>{canvasSize.w} × {canvasSize.h} px</span>
        </div>
        <div className="picses-image-top-actions">
          <button title="Undo (Ctrl+Z)" disabled={!history.length} onClick={undo}><Undo2 size={17}/></button>
          <button title="Redo (Ctrl+Shift+Z)" disabled={!future.length} onClick={redo}><Redo2 size={17}/></button>
          <button title="Zoom" onClick={() => openDrawer('canvas')}><ZoomIn size={17}/></button>
          <button title="Layers" onClick={() => setShowLayers((v) => !v)}><Layers3 size={17}/></button>
        </div>
      </div>

      {/* zoom control */}
      <div className="picses-zoom-control" style={{ alignSelf: 'flex-end' }}>
        <button className={zoomMode === 'fit' ? 'active' : ''} onClick={() => setZoomMode('fit')}>Fit</button>
        <button className={zoomMode === 0.5 ? 'active' : ''} onClick={() => setZoomMode(0.5)}>50%</button>
        <button className={zoomMode === 1 ? 'active' : ''} onClick={() => setZoomMode(1)}>100%</button>
        <button className={zoomMode === 2 ? 'active' : ''} onClick={() => setZoomMode(2)}>200%</button>
      </div>

      {/* canvas */}
      <div className="picses-image-canvas-shell">
        <div ref={containerRef} className="picses-image-canvas-wrap">
          <canvas ref={canvasRef} width={canvasSize.w} height={canvasSize.h}
            style={{ width: canvasSize.w * effectiveZoom, height: canvasSize.h * effectiveZoom }}
            onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} />
        </div>
      </div>

      {/* multi-select align bar */}
      {selectedIds.length >= 2 && <div className="picses-align-bar">
        <span>{selectedIds.length} selected</span>
        <button onClick={() => alignSelected('left')}>Left</button>
        <button onClick={() => alignSelected('center-h')}>Center H</button>
        <button onClick={() => alignSelected('right')}>Right</button>
        <button onClick={() => alignSelected('top')}>Top</button>
        <button onClick={() => alignSelected('middle-v')}>Middle V</button>
        <button onClick={() => alignSelected('bottom')}>Bottom</button>
        <button onClick={() => alignSelected('distribute-h')}>Dist H</button>
        <button onClick={() => alignSelected('distribute-v')}>Dist V</button>
      </div>}

      {/* contextual */}
      {active && <div className="picses-context-toolbar-wrap">
        <div className="picses-toolbar-caption"><span>{active.kind.toUpperCase()} SELECTED</span><span>Context tools</span></div>
        <div className="picses-context-toolbar">{contextualTools.map((item, i) => <button key={`${item.label}-${i}`} onClick={item.run} className={item.label === 'Delete' ? 'danger' : ''}>{item.icon}<span>{item.label}</span></button>)}</div>
      </div>}

      {/* main */}
      <div className="picses-main-toolbar-wrap">
        <div className="picses-toolbar-caption"><span>CREATE & MANAGE</span><span>Main tools</span></div>
        <div className="picses-main-toolbar">{mainTools.map((item) => <button key={item.id} onClick={item.run} className={item.id === 'draw' && tool === 'draw' ? 'active' : ''}>{item.icon}<span>{item.label}</span></button>)}</div>
      </div>

      {tool === 'draw' && <div className="picses-draw-hint"><Pencil size={14}/> Draw mode — drag on the canvas. <button onClick={() => setTool('select')}>Done</button></div>}

      {/* export panel */}
      {exportOpen && <div className="picses-tool-drawer">
        <div className="picses-drawer-head">
          <div><small>EXPORT</small><strong>Export options</strong></div>
          <button onClick={() => setExportOpen(false)} aria-label="Close"><X size={18}/></button>
        </div>
        <div className="picses-drawer-content" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
          <button className="button button-secondary button-small" onClick={() => void exportAs('image/png', false)}>PNG · with background</button>
          <button className="button button-secondary button-small" onClick={() => void exportAs('image/png', true)}>PNG · transparent</button>
          <button className="button button-secondary button-small" onClick={() => void exportAs('image/jpeg', false)}>JPG · 92%</button>
          <button className="button button-secondary button-small" onClick={() => void exportAs('image/webp', true)}>WebP · transparent</button>
          <button className="button button-secondary button-small" onClick={() => void exportAs('image/png', false, 2)}>PNG @2x</button>
          <button className="button button-secondary button-small" disabled={!selectedIds.length} onClick={() => void exportSelection()}>Selection only</button>
          <button className="button button-secondary button-small" style={{ gridColumn: '1 / -1' }} onClick={() => void copyToClipboard()}>Copy PNG to clipboard</button>
        </div>
      </div>}

      {/* main drawer */}
      {drawer && <div className="picses-tool-drawer">
        <div className="picses-drawer-head">
          <div><small>EDITING {active?.kind?.toUpperCase() || 'CANVAS'}</small><strong>{
            drawer === 'font' ? 'Text & fonts' :
            drawer === 'size' ? 'Size & dimensions' :
            drawer === 'weight' ? 'Font weight' :
            drawer === 'lineHeight' ? 'Line height' :
            drawer === 'color' ? 'Color' :
            drawer === 'opacity' ? 'Appearance' :
            drawer === 'stroke' ? 'Stroke' :
            drawer === 'shape' ? 'Add a shape' :
            drawer === 'canvas' ? 'Canvas size' :
            drawer === 'filter' ? 'Image filters' :
            'Layers'
          }</strong></div>
          <button onClick={() => setDrawer(null)} aria-label="Close panel"><X size={18}/></button>
        </div>

        {drawer === 'font' && active?.kind === 'text' && <div className="picses-drawer-content">
          <label className="picses-control-label">Text content</label>
          <textarea value={active.value} onChange={(e) => update({ value: e.target.value })} rows={2} />
          <label className="picses-control-label">Font family</label>
          <div className="picses-font-grid">{FONTS.map((f) => <button key={f} className={active.fontFamily === f ? 'selected' : ''} style={{ fontFamily: f }} onClick={() => update({ fontFamily: f })}>{f}{active.fontFamily === f && <Check size={14}/>}</button>)}</div>
          <div className="picses-inline-controls">
            <button onClick={() => update({ textAlign: 'left' })}><AlignLeft size={16}/> Left</button>
            <button onClick={() => update({ textAlign: 'center' })}><AlignCenter size={16}/> Center</button>
            <button onClick={() => update({ textAlign: 'right' })}><AlignRight size={16}/> Right</button>
          </div>
        </div>}

        {drawer === 'size' && active && <div className="picses-drawer-content">
          {active.kind !== 'text' && <>
            <div className="picses-value-control"><label>Width</label><strong>{Math.round(active.w)} px</strong><input type="range" min="20" max={canvasSize.w} value={Math.min(canvasSize.w, Math.max(20, active.w))} onChange={(e) => update({ w: +e.target.value })} /></div>
            <div className="picses-value-control"><label>Height</label><strong>{Math.round(active.h)} px</strong><input type="range" min="20" max={canvasSize.h} value={Math.min(canvasSize.h, Math.max(20, active.h))} onChange={(e) => update({ h: +e.target.value })} /></div>
          </>}
          {active.kind === 'text' && <div className="picses-value-control"><label>Font size</label><strong>{active.size} px</strong><input type="range" min="8" max="220" value={active.size} onChange={(e) => update({ size: +e.target.value })} /></div>}
          {active.kind === 'rect' && <div className="picses-value-control"><label>Corner radius</label><strong>{active.radius || 0} px</strong><input type="range" min="0" max={Math.min(active.w, active.h) / 2} value={active.radius || 0} onChange={(e) => update({ radius: +e.target.value })} /></div>}
          <div className="picses-drawer-grid">
            <label>X position<input type="number" value={Math.round(active.x)} onChange={(e) => update({ x: +e.target.value })} /></label>
            <label>Y position<input type="number" value={Math.round(active.y)} onChange={(e) => update({ y: +e.target.value })} /></label>
          </div>
        </div>}

        {drawer === 'weight' && active?.kind === 'text' && <div className="picses-drawer-content picses-weight-options">{['300','400','500','600','700','800','900'].map((w) => <button key={w} className={active.weight === w ? 'selected' : ''} style={{ fontWeight: Number(w) }} onClick={() => update({ weight: w })}>{w}</button>)}</div>}

        {drawer === 'lineHeight' && active?.kind === 'text' && <div className="picses-drawer-content">
          <div className="picses-value-control"><label>Line height</label><strong>{(active.lineHeight || 1.2).toFixed(1)}×</strong><input type="range" min="0.8" max="2.5" step="0.1" value={active.lineHeight || 1.2} onChange={(e) => update({ lineHeight: +e.target.value })} /></div>
          <div className="picses-value-control"><label>Letter spacing</label><strong>{active.letterSpacing} px</strong><input type="range" min="-5" max="20" value={active.letterSpacing} onChange={(e) => update({ letterSpacing: +e.target.value })} /></div>
        </div>}

        {drawer === 'color' && <div className="picses-drawer-content">
          <div className="picses-color-picker">
            <input type="color" value={active?.color || bg} onChange={(e) => active ? update({ color: e.target.value }) : setBg(e.target.value)} />
            <div><strong>{active ? 'Object color' : 'Canvas background'}</strong><span>{active?.color || bg}</span></div>
          </div>
          {active && <div className="segmented-options">
            <button className={!active.fillType || active.fillType === 'solid' ? 'active' : ''} onClick={() => update({ fillType: 'solid' })}>Solid</button>
            <button className={active.fillType === 'gradient' ? 'active' : ''} onClick={() => update({ fillType: 'gradient', gradient: active.gradient || { type: 'linear', stops: [{ color: active.color, position: 0 }, { color: '#000000', position: 100 }] } })}>Gradient</button>
          </div>}
          {active?.fillType === 'gradient' && active.gradient && <>
            <div className="segmented-options">
              <button className={active.gradient.type === 'linear' ? 'active' : ''} onClick={() => update({ gradient: { ...active.gradient!, type: 'linear' } })}>Linear</button>
              <button className={active.gradient.type === 'radial' ? 'active' : ''} onClick={() => update({ gradient: { ...active.gradient!, type: 'radial' } })}>Radial</button>
            </div>
            {active.gradient.stops.map((stop, i) => <div className="picses-drawer-grid" key={i}>
              <label>Stop {i + 1}<input type="color" value={stop.color} onChange={(e) => update({ gradient: { ...active.gradient!, stops: active.gradient!.stops.map((s, j) => j === i ? { ...s, color: e.target.value } : s) } })} /></label>
              <label>Position<input type="range" min="0" max="100" value={stop.position} onChange={(e) => update({ gradient: { ...active.gradient!, stops: active.gradient!.stops.map((s, j) => j === i ? { ...s, position: +e.target.value } : s) } })} /></label>
            </div>)}
            {active.gradient.stops.length < 4 && <button className="button button-ghost button-small" onClick={() => update({ gradient: { ...active.gradient!, stops: [...active.gradient!.stops, { color: active.color, position: 50 }] } })}>+ Add stop</button>}
          </>}
          <div className="picses-swatch-grid">{['#FFFFFF','#111827','#9B83FF','#FF6B8A','#FFB454','#50C9A7','#4B91F1','#F4D35E', ...sharedColors].map((v, i) => <button key={`${v}-${i}`} style={{ background: v }} title={v} onClick={() => active ? update({ color: v }) : setBg(v)} />)}</div>
        </div>}

        {drawer === 'opacity' && active && <div className="picses-drawer-content">
          <div className="picses-value-control"><label>Opacity</label><strong>{Math.round((active.opacity ?? 1) * 100)}%</strong><input type="range" min="0.05" max="1" step="0.05" value={active.opacity ?? 1} onChange={(e) => update({ opacity: +e.target.value })} /></div>
          <div className="picses-value-control"><label>Rotation</label><strong>{Math.round(active.rotation || 0)}°</strong><input type="range" min="-180" max="180" value={active.rotation || 0} onChange={(e) => update({ rotation: +e.target.value })} /></div>
          <label className="picses-control-label">Blend mode</label>
          <select className="input" value={active.blendMode || 'source-over'} onChange={(e) => update({ blendMode: e.target.value as GlobalCompositeOperation })}>{BLEND_MODES.map((b) => <option key={b} value={b}>{b.replace('-', ' ')}</option>)}</select>
          <div className="picses-inline-controls">
            <button onClick={() => update({ visible: active.visible === false })}>{active.visible === false ? <Eye size={16}/> : <EyeOff size={16}/>} {active.visible === false ? 'Show' : 'Hide'}</button>
            <button onClick={duplicateSelected}><Copy size={16}/> Duplicate</button>
            <button onClick={removeSelected}><Trash2 size={16}/> Delete</button>
          </div>
        </div>}

        {drawer === 'stroke' && active && <div className="picses-drawer-content">
          <div className="picses-color-picker"><input type="color" value={active.stroke === 'transparent' ? '#ffffff' : active.stroke} onChange={(e) => update({ stroke: e.target.value })} /><div><strong>Stroke color</strong><span>{active.stroke}</span></div></div>
          <div className="picses-value-control"><label>Stroke width</label><strong>{active.strokeWidth} px</strong><input type="range" min="0" max="40" value={active.strokeWidth} onChange={(e) => update({ strokeWidth: +e.target.value })} /></div>
        </div>}

        {drawer === 'filter' && active?.kind === 'image' && <div className="picses-drawer-content">
          <label className="picses-control-label">Adjustments</label>
          <div className="picses-filter-stack">
            {([['brightness', 0.2, 2, 0.05, 1], ['contrast', 0.2, 2, 0.05, 1], ['saturate', 0, 3, 0.05, 1], ['blur', 0, 20, 0.5, 0], ['grayscale', 0, 1, 0.05, 0]] as const).map(([key, min, max, step, def]) => {
              const v = (active.filter?.[key] ?? def) as number;
              return <div className="picses-value-control" key={key}>
                <label>{key[0].toUpperCase() + key.slice(1)}</label>
                <strong>{v.toFixed(2)}</strong>
                <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => update({ filter: { ...(active.filter || {}), [key]: +e.target.value } })} />
              </div>;
            })}
          </div>
          <button className="button button-ghost button-small" onClick={() => update({ filter: undefined })}>Reset filters</button>
        </div>}

        {drawer === 'shape' && <div className="picses-drawer-content">
          <label className="picses-control-label">Basic shapes</label>
          <div className="picses-shape-picker">
            {[{ k: 'rect', n: 'Rectangle', i: <Square/> }, { k: 'circle', n: 'Circle', i: <Circle/> }, { k: 'ellipse', n: 'Ellipse', i: <Circle/> }, { k: 'triangle', n: 'Triangle', i: <Triangle/> }, { k: 'line', n: 'Line', i: <Minus/> }, { k: 'star', n: 'Star', i: <Plus/> }].map((s) => <button key={s.k} onClick={() => { add(s.k as Kind); setDrawer(null); }}>{s.i}<span>{s.n}</span></button>)}
          </div>
          <label className="picses-control-label">Preset shapes</label>
          <div className="picses-shape-picker">
            {SHAPE_PRESETS.map((p) => <button key={p} onClick={() => { add('preset', p); setDrawer(null); }}><span style={{ textTransform: 'capitalize', fontSize: 10 }}>{p}</span></button>)}
          </div>
        </div>}

        {drawer === 'canvas' && <div className="picses-drawer-content">
          <label className="picses-control-label">Presets</label>
          <div className="picses-canvas-preset-grid">{CANVAS_PRESETS.map((p) => <button key={p.label} onClick={() => applyCanvasSize(p.w, p.h)}>{p.label}<small>{p.w} × {p.h}</small></button>)}</div>
          <div className="picses-drawer-grid">
            <label>Width<input type="number" min="100" max="4096" value={canvasSize.w} onChange={(e) => applyCanvasSize(+e.target.value, canvasSize.h)} /></label>
            <label>Height<input type="number" min="100" max="4096" value={canvasSize.h} onChange={(e) => applyCanvasSize(canvasSize.w, +e.target.value)} /></label>
          </div>
          <button className="button button-secondary button-small" onClick={centerAllLayers}>Center all layers</button>
        </div>}

        <div className="picses-drawer-footer"><span>Changes apply directly to the canvas</span><button onClick={() => setDrawer(null)}>Done</button></div>
      </div>}

      {/* layers panel */}
      {showLayers && <div className="picses-layer-drawer">
        <div className="picses-drawer-head"><strong>Layers</strong><button onClick={() => setShowLayers(false)} aria-label="Close"><X size={18}/></button></div>
        {layers.map((l, i) => <div className={`picses-layer-item ${selected === l.id ? 'selected' : ''}`} key={l.id}>
          <button className="picses-layer-select" onClick={() => selectLayer(l.id)}><span>{i + 1}</span><strong>{l.value || l.kind}</strong><small>{l.kind}</small></button>
          <div className="picses-layer-controls">
            <button title={l.visible === false ? 'Show' : 'Hide'} onClick={() => patch(l.id, { visible: l.visible === false })}>{l.visible === false ? <EyeOff size={14}/> : <Eye size={14}/>}</button>
            <button title={l.locked ? 'Unlock' : 'Lock'} onClick={() => patch(l.id, { locked: !l.locked })} className={l.locked ? 'active' : ''}>{l.locked ? <Lock size={14}/> : <Unlock size={14}/>}</button>
            <button title="Move up" disabled={i >= layers.length - 1} onClick={() => reorderLayer(i, 1)}><ChevronUp size={14}/></button>
            <button title="Move down" disabled={i === 0} onClick={() => reorderLayer(i, -1)}><ChevronDown size={14}/></button>
          </div>
        </div>)}
        {!layers.length && <p className="picses-drawer-note" style={{ padding: 14 }}>Add an image, shape or text to start building your composition.</p>}
      </div>}

      <input ref={fileRef} type="file" accept="image/*,.json,application/json" hidden onChange={(e) => { if (e.target.files) void load(e.target.files); e.currentTarget.value = ''; }} />
      <input ref={bgRef} type="file" accept="image/*" hidden onChange={(e) => { if (e.target.files) void loadBackground(e.target.files); e.currentTarget.value = ''; }} />
    </div>
  </StudioFrame>;
          }
