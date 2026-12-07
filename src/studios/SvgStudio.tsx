import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  Download, FileCode2, Upload, MousePointer2, Square, Circle, Type, PenTool,
  Copy, Trash2, Layers3, Palette, Move, ChevronUp, ChevronDown, Lock, Unlock,
  SlidersHorizontal, Plus, RotateCw, X, ZoomIn,
} from 'lucide-react';
import StudioFrame from '../components/StudioFrame';
import { Field, TextInput } from '../components/Field';
import { blobToDataUrl, db, downloadBlob, downloadText } from '../lib/storage';
import { useAutoSaveProject } from '../lib/useAutoSaveProject';

/* ---------- constants ---------- */
const starter = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
  <defs><linearGradient id="g" x1="0" x2="1"><stop stop-color="#8b5cf6"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>
  <rect width="800" height="500" rx="48" fill="#171923"/>
  <circle cx="400" cy="220" r="120" fill="url(#g)"/>
  <text x="400" y="410" text-anchor="middle" font-size="52" font-family="Arial" fill="white">Picses SVG</text>
</svg>`;

const EDITABLE = 'rect,circle,ellipse,line,path,polygon,polyline,text,image,use';
const SHAPE_PRESETS: Record<string, string> = {
  arrow: 'M 40 20 L 160 20 L 160 5 L 200 40 L 160 75 L 160 60 L 40 60 Z',
  heart: 'M 100 40 C 100 20 70 10 50 30 C 30 10 0 20 0 40 C 0 70 50 100 50 100 C 50 100 100 70 100 40 Z',
  cross: 'M 70 0 L 130 0 L 130 70 L 200 70 L 200 130 L 130 130 L 130 200 L 70 200 L 70 130 L 0 130 L 0 70 L 70 70 Z',
  hexagon: 'M 100 0 L 187 50 L 187 150 L 100 200 L 13 150 L 13 50 Z',
  pentagon: 'M 100 0 L 195 69 L 159 181 L 41 181 L 5 69 Z',
  speech: 'M 10 20 L 190 20 Q 200 20 200 30 L 200 140 Q 200 150 190 150 L 90 150 L 60 190 L 70 150 L 10 150 Q 0 150 0 140 L 0 30 Q 0 20 10 20 Z',
  starburst: 'M 100 0 L 120 80 L 200 100 L 120 120 L 100 200 L 80 120 L 0 100 L 80 80 Z',
  chevron: 'M 0 0 L 140 0 L 200 100 L 140 200 L 0 200 L 60 100 Z',
  drop: 'M 100 0 C 100 50 200 100 200 140 C 200 180 155 200 100 200 C 45 200 0 180 0 140 C 0 100 100 50 100 0 Z',
};

const BLEND_MODES = ['normal','multiply','screen','overlay','darken','lighten','color-dodge','color-burn','hard-light','soft-light','difference','exclusion','hue','saturation','color','luminosity'];

/* ---------- helpers ---------- */
const parseSvg = (raw: string): XMLDocument | null => {
  const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
  const err = doc.querySelector('parsererror');
  if (err) return null;
  return doc.documentElement.tagName.toLowerCase() === 'svg' ? doc : null;
};

const sanitizeSvg = (raw: string): string => {
  try {
    const doc = parseSvg(raw); if (!doc) return '';
    doc.querySelectorAll('script,foreignObject,iframe,object,embed,audio,video').forEach((n) => n.remove());
    // keep <style> that only has safe content
    doc.querySelectorAll('style').forEach((s) => {
      const text = (s.textContent || '').toLowerCase();
      if (/expression\s*\(|javascript:|@import|url\s*\(\s*['"]?\s*(?:https?:|data:text)/.test(text)) s.remove();
    });
    doc.querySelectorAll('*').forEach((node) => {
      for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase(), value = attr.value.trim();
        if (name.startsWith('on')) node.removeAttribute(attr.name);
        else if ((name === 'href' || name === 'xlink:href') && value && !value.startsWith('#') && !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(value)) node.removeAttribute(attr.name);
        else if (name === 'style' && /expression\s*\(|javascript:|@import|url\s*\(\s*['"]?\s*(?:https?:|data:text)/i.test(value)) node.removeAttribute(attr.name);
        else if (/javascript:|vbscript:/i.test(value)) node.removeAttribute(attr.name);
      }
    });
    return new XMLSerializer().serializeToString(doc.documentElement);
  } catch { return ''; }
};

const editableMarkup = (raw: string): string => {
  const doc = parseSvg(sanitizeSvg(raw)); if (!doc) return '';
  Array.from(doc.querySelectorAll(EDITABLE)).forEach((node, i) => node.setAttribute('data-picses-node', String(i)));
  return new XMLSerializer().serializeToString(doc.documentElement);
};

const updateNode = (raw: string, index: number, update: (node: Element, doc: XMLDocument) => void): string => {
  const doc = parseSvg(raw); if (!doc) return raw;
  const node = Array.from(doc.querySelectorAll(EDITABLE))[index]; if (!node) return raw;
  update(node, doc);
  doc.querySelectorAll('[data-picses-node]').forEach((el) => el.removeAttribute('data-picses-node'));
  return new XMLSerializer().serializeToString(doc.documentElement);
};

const selectedNode = (raw: string, index: number): Element | null => {
  const doc = parseSvg(raw);
  return doc ? Array.from(doc.querySelectorAll(EDITABLE))[index] || null : null;
};

const getTransform = (node: Element): { tx: number; ty: number; rot: number; sx: number; sy: number } => {
  const t = node.getAttribute('transform') || '';
  let tx = 0, ty = 0, rot = 0, sx = 1, sy = 1;
  const mt = t.match(/translate\(\s*([-\d.eE]+)[\s,]+([-\d.eE]+)/);
  if (mt) { tx = +mt[1]; ty = +mt[2]; }
  const mr = t.match(/rotate\(\s*([-\d.eE]+)/);
  if (mr) rot = +mr[1];
  const ms = t.match(/scale\(\s*([-\d.eE]+)(?:[\s,]+([-\d.eE]+))?/);
  if (ms) { sx = +ms[1]; sy = ms[2] !== undefined ? +ms[2] : sx; }
  return { tx, ty, rot, sx, sy };
};
const buildTransform = (t: { tx: number; ty: number; rot: number; sx: number; sy: number }, cx = 0, cy = 0): string => {
  const parts: string[] = [];
  if (t.tx || t.ty) parts.push(`translate(${t.tx} ${t.ty})`);
  if (t.rot) parts.push(`rotate(${t.rot} ${cx} ${cy})`);
  if (t.sx !== 1 || t.sy !== 1) parts.push(`scale(${t.sx} ${t.sy})`);
  return parts.join(' ');
};

type Corner = 'nw' | 'ne' | 'se' | 'sw';
type Transform = {
  mode: 'move' | 'resize' | 'rotate';
  index: number;
  corner?: Corner;
  startPointer: { x: number; y: number };
  startBBox: { x: number; y: number; w: number; h: number };
  startTransform: { tx: number; ty: number; rot: number; sx: number; sy: number };
  startCode: string;
};

type FilterState = { brightness?: number; contrast?: number; saturate?: number; blur?: number; grayscale?: number };
const buildFilter = (f?: FilterState): string => {
  if (!f) return '';
  const p: string[] = [];
  if (f.brightness !== undefined && f.brightness !== 1) p.push(`brightness(${f.brightness})`);
  if (f.contrast !== undefined && f.contrast !== 1) p.push(`contrast(${f.contrast})`);
  if (f.saturate !== undefined && f.saturate !== 1) p.push(`saturate(${f.saturate})`);
  if (f.blur !== undefined && f.blur > 0) p.push(`blur(${f.blur}px)`);
  if (f.grayscale !== undefined && f.grayscale > 0) p.push(`grayscale(${f.grayscale})`);
  return p.join(' ');
};

export default function SvgStudio({ onBack, onSave, initialData }: { onBack: () => void; onSave: (name: string, data: string) => void; initialData?: string }) {
  const parsed = useMemo(() => { try { return initialData ? JSON.parse(initialData) : null; } catch { return null; } }, [initialData]);

  const [code, setCode] = useState(parsed?.code || starter);
  const [filename, setFilename] = useState(parsed?.filename || 'my-artwork.svg');
  const [bg, setBg] = useState(parsed?.bg || 'transparent');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'visual' | 'source'>('visual');
  const [selected, setSelected] = useState<number | null>(null);
  const [selectedNodes, setSelectedNodes] = useState<Record<number, number[]>>({}); // index -> point indices
  const [showLayers, setShowLayers] = useState(false);
  const [drawer, setDrawer] = useState<'fill' | 'stroke' | 'size' | 'filter' | 'blend' | 'gradient' | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [future, setFuture] = useState<string[]>([]);
  const [lockedIndices, setLockedIndices] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  const canvasRef = useRef<HTMLDivElement>(null);
  const transform = useRef<Transform | null>(null);

  const safe = useMemo(() => sanitizeSvg(code), [code]);
  const visual = useMemo(() => editableMarkup(safe), [safe]);
  const visualValid = useMemo(() => { const d = parseSvg(safe); return !!d; }, [safe]);
  const elements = useMemo(() => { const d = parseSvg(safe); return d ? Array.from(d.querySelectorAll(EDITABLE)) : []; }, [safe]);
  const active = selected === null ? null : selectedNode(code, selected);

  useEffect(() => {
    if (!safe) { setError('The SVG source could not be parsed.'); return; }
    const doc = new DOMParser().parseFromString(code, 'image/svg+xml');
    const err = doc.querySelector('parsererror');
    setError(err ? (err.textContent || 'Parse error').split('\n')[0] : '');
  }, [code, safe]);

  /* ---------- history ---------- */
  const commit = useCallback((next: string) => {
    setHistory((h) => [...h.slice(-39), code]);
    setFuture([]);
    setCode(next);
  }, [code]);
  const undo = () => { if (!history.length) return; setFuture((f) => [...f.slice(-39), code]); setCode(history[history.length - 1]); setHistory((h) => h.slice(0, -1)); };
  const redo = () => { if (!future.length) return; setHistory((h) => [...h.slice(-39), code]); setCode(future[future.length - 1]); setFuture((f) => f.slice(0, -1)); };

  /* ---------- save ---------- */
  const projectData = JSON.stringify({ code: safe || code, filename, bg });
  const save = () => onSave(filename.replace(/\.svg$/i, '') || 'SVG project', projectData);
  useAutoSaveProject(filename.replace(/\.svg$/i, '') || 'SVG project', projectData, onSave);

  /* ---------- asset / font events ---------- */
  useEffect(() => {
    const onAsset = (event: Event) => {
      const detail = (event as CustomEvent<{ data: string; name: string; type: string; assetId?: string }>).detail;
      if (!detail?.data) return;
      if (/svg/i.test(detail.type + ' ' + detail.name)) {
        void fetch(detail.data).then((r) => r.text()).then((raw) => {
          const clean = sanitizeSvg(raw);
          if (clean) { commit(clean); setFilename(detail.name || 'library-artwork.svg'); setSelected(null); setMessage('SVG opened in the visual editor.'); }
        });
      } else {
        const doc = parseSvg(code); if (!doc) return;
        const root = doc.documentElement;
        const image = doc.createElementNS('http://www.w3.org/2000/svg', 'image');
        image.setAttribute('href', detail.data);
        image.setAttribute('x', '200'); image.setAttribute('y', '120');
        image.setAttribute('width', '400'); image.setAttribute('height', '260');
        image.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        if (detail.assetId) image.setAttribute('data-picses-asset-id', detail.assetId);
        root.appendChild(image);
        commit(new XMLSerializer().serializeToString(root));
        setSelected(Array.from(root.querySelectorAll(EDITABLE)).length - 1);
        setMessage('Image inserted into the SVG.');
      }
    };
    const onFont = (event: Event) => {
      const family = (event as CustomEvent<{ family: string }>).detail?.family;
      if (!family) return;
      const doc = parseSvg(code); if (!doc) return;
      const node = doc.querySelector('[data-picses-node] text') || doc.querySelector('text');
      if (node) { node.setAttribute('font-family', family); commit(new XMLSerializer().serializeToString(doc)); setMessage(`${family} applied to SVG text.`); }
    };
    window.addEventListener('picses:asset-picked', onAsset);
    window.addEventListener('picses:font-picked', onFont);
    return () => { window.removeEventListener('picses:asset-picked', onAsset); window.removeEventListener('picses:font-picked', onFont); };
  }, [code, commit]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const doc = parseSvg(code); if (!doc) return;
      let changed = false;
      for (const node of Array.from(doc.querySelectorAll('image[data-picses-asset-id]'))) {
        const id = node.getAttribute('data-picses-asset-id'); if (!id) continue;
        const asset = await db.assets.get(id);
        if (asset && !cancelled) { node.setAttribute('href', await blobToDataUrl(asset.blob)); changed = true; }
      }
      if (changed && !cancelled) setCode(new XMLSerializer().serializeToString(doc.documentElement));
    })();
    return () => { cancelled = true; };
  }, []); // eslint-disable-line

  /* ---------- open file ---------- */
  const open = async (files: FileList) => {
    const file = files[0]; if (!file) return;
    setFilename(file.name);
    commit(await file.text());
    setSelected(null);
    setMessage('SVG source loaded.');
  };

  /* ---------- shape helpers ---------- */
  const addShape = (kind: 'rect' | 'circle' | 'text' | 'polyline' | 'preset', presetName?: string) => {
    const doc = parseSvg(code); if (!doc) { setMessage('Correct the SVG source before adding objects.'); return; }
    const root = doc.documentElement; const ns = 'http://www.w3.org/2000/svg';
    const node = doc.createElementNS(ns, kind === 'preset' ? 'path' : kind);
    if (kind === 'rect') { node.setAttribute('x', '300'); node.setAttribute('y', '170'); node.setAttribute('width', '180'); node.setAttribute('height', '120'); node.setAttribute('rx', '12'); node.setAttribute('fill', '#8b5cf6'); }
    if (kind === 'circle') { node.setAttribute('cx', '400'); node.setAttribute('cy', '250'); node.setAttribute('r', '75'); node.setAttribute('fill', '#22d3ee'); }
    if (kind === 'text') { node.setAttribute('x', '400'); node.setAttribute('y', '280'); node.setAttribute('text-anchor', 'middle'); node.setAttribute('font-size', '42'); node.setAttribute('font-family', 'Arial'); node.setAttribute('fill', '#ffffff'); node.textContent = 'Your text'; }
    if (kind === 'polyline') { node.setAttribute('points', '320,300 400,190 480,300'); node.setAttribute('fill', 'none'); node.setAttribute('stroke', '#8b5cf6'); node.setAttribute('stroke-width', '12'); node.setAttribute('stroke-linecap', 'round'); node.setAttribute('stroke-linejoin', 'round'); }
    if (kind === 'preset' && presetName) {
      node.setAttribute('d', SHAPE_PRESETS[presetName] || SHAPE_PRESETS.arrow);
      node.setAttribute('fill', '#8b5cf6');
      node.setAttribute('stroke', 'none');
    }
    root.appendChild(node);
    commit(new XMLSerializer().serializeToString(root));
    setSelected(elements.length);
    setDrawer('fill');
  };

  /* ---------- pointer + transform ---------- */
  const svgPoint = (clientX: number, clientY: number) => {
    const svg = canvasRef.current?.querySelector('svg'); if (!svg) return null;
    const m = svg.getScreenCTM(); if (!m) return null;
    const p = svg.createSVGPoint(); p.x = clientX; p.y = clientY;
    return p.matrixTransform(m.inverse());
  };

  const bboxOf = (index: number): { x: number; y: number; w: number; h: number } | null => {
    const svg = canvasRef.current?.querySelector('svg'); if (!svg) return null;
    const node = svg.querySelector(`[data-picses-node="${index}"]`) as SVGGraphicsElement | null;
    if (!node) return null;
    try {
      const b = node.getBBox();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    } catch { return null; }
  };

  const pointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    const hit = target.closest?.('[data-picses-node]');
    if (!hit) { setSelected(null); return; }
    const index = Number(hit.getAttribute('data-picses-node'));
    if (Number.isNaN(index) || lockedIndices.has(index)) return;
    setSelected(index);
    const start = svgPoint(event.clientX, event.clientY); if (!start) return;
    const bbox = bboxOf(index); if (!bbox) return;
    const tr = getTransform(hit);
    transform.current = { mode: 'move', index, startPointer: { x: start.x, y: start.y }, startBBox: bbox, startTransform: tr, startCode: code };
    (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
  };

  const pointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const t = transform.current; if (!t) return;
    const p = svgPoint(event.clientX, event.clientY); if (!p) return;
    const dx = p.x - t.startPointer.x, dy = p.y - t.startPointer.y;
    if (t.mode === 'move') {
      const next = { ...t.startTransform, tx: t.startTransform.tx + dx, ty: t.startTransform.ty + dy };
      setCode(updateNode(t.startCode, t.index, (node) => {
        const t2 = buildTransform(next, t.startBBox.x + t.startBBox.w / 2, t.startBBox.y + t.startBBox.h / 2);
        if (t2) node.setAttribute('transform', t2); else node.removeAttribute('transform');
      }));
    } else if (t.mode === 'rotate') {
      const cx = t.startBBox.x + t.startBBox.w / 2, cy = t.startBBox.y + t.startBBox.h / 2;
      const startAngle = Math.atan2(t.startPointer.y - cy, t.startPointer.x - cx);
      const currAngle = Math.atan2(p.y - cy, p.x - cx);
      const deg = t.startTransform.rot + (currAngle - startAngle) * 180 / Math.PI;
      const next = { ...t.startTransform, rot: deg };
      setCode(updateNode(t.startCode, t.index, (node) => {
        const t2 = buildTransform(next, cx, cy);
        if (t2) node.setAttribute('transform', t2); else node.removeAttribute('transform');
      }));
    } else if (t.mode === 'resize' && t.corner) {
      // resize via transform scale (keeps path coordinates intact — cleanest for SVG elements)
      const cx = t.startBBox.x + t.startBBox.w / 2, cy = t.startBBox.y + t.startBBox.h / 2;
      const vx = p.x - cx, vy = p.y - cy;
      const startVX = t.startPointer.x - cx, startVY = t.startPointer.y - cy;
      const sxScale = Math.abs(startVX) > 1 ? Math.abs(vx / startVX) : 1;
      const syScale = Math.abs(startVY) > 1 ? Math.abs(vy / startVY) : 1;
      const lockAspect = event.shiftKey || t.corner === 'nw' || t.corner === 'ne' || t.corner === 'se' || t.corner === 'sw';
      const s = lockAspect ? Math.max(0.05, Math.min(20, Math.max(sxScale, syScale))) : 1;
      const next = { ...t.startTransform, sx: t.startTransform.sx * (lockAspect ? s : Math.max(0.05, Math.min(20, sxScale))), sy: t.startTransform.sy * (lockAspect ? s : Math.max(0.05, Math.min(20, syScale))) };
      setCode(updateNode(t.startCode, t.index, (node) => {
        const t2 = buildTransform(next, cx, cy);
        if (t2) node.setAttribute('transform', t2); else node.removeAttribute('transform');
      }));
    }
  };

  const pointerUp = () => {
    if (transform.current) {
      setHistory((h) => [...h.slice(-39), transform.current!.startCode]);
      setFuture([]);
      transform.current = null;
    }
  };

  /* ---------- attributes ---------- */
  const setAttr = (name: string, value: string) => {
    if (selected === null) return;
    commit(updateNode(code, selected, (node) => {
      if (value === '') node.removeAttribute(name); else node.setAttribute(name, value);
    }));
  };
  const getAttr = (name: string, fallback = ''): string => active?.getAttribute(name) || fallback;
  const setFilter = (key: keyof FilterState, value: number) => {
    if (selected === null) return;
    const current = getAttr('style');
    const m = current.match(/filter\s*:\s*([^;]+)/);
    const currentFilter = m ? m[1] : '';
    // rebuild from scratch using the passed key only — this is intentionally simple (one filter panel per element)
    const f: FilterState = {};
    if (key === 'brightness') f.brightness = value;
    if (key === 'contrast') f.contrast = value;
    if (key === 'saturate') f.saturate = value;
    if (key === 'blur') f.blur = value;
    if (key === 'grayscale') f.grayscale = value;
    const built = buildFilter({ ...parseFilter(currentFilter), [key]: value });
    const next = current.replace(/filter\s*:\s*[^;]+;?/, '').trim();
    const combined = (next ? next + ';' : '') + (built ? `filter:${built}` : '');
    setAttr('style', combined.replace(/;;+/g, ';').replace(/;$/, ''));
  };
  const parseFilter = (s: string): FilterState => {
    const out: FilterState = {};
    const m = (k: string) => { const r = s.match(new RegExp(`${k}\\(([-\\d.]+)`)); return r ? +r[1] : undefined; };
    const b = m('brightness'); if (b !== undefined) out.brightness = b;
    const c = m('contrast'); if (c !== undefined) out.contrast = c;
    const sa = m('saturate'); if (sa !== undefined) out.saturate = sa;
    const bl = m('blur'); if (bl !== undefined) out.blur = bl;
    const gr = m('grayscale'); if (gr !== undefined) out.grayscale = gr;
    return out;
  };
  const setBlend = (mode: string) => {
    if (selected === null) return;
    const current = getAttr('style').replace(/mix-blend-mode\s*:\s*[^;]+;?/, '').trim();
    const combined = (current ? current + ';' : '') + (mode !== 'normal' ? `mix-blend-mode:${mode}` : '');
    setAttr('style', combined.replace(/;;+/g, ';').replace(/;$/, ''));
  };
  const applyGradient = () => {
    if (selected === null) return;
    const doc = parseSvg(code); if (!doc) return;
    const id = `grad-${Date.now()}`;
    const defs = doc.querySelector('defs') || (() => { const d = doc.createElementNS('http://www.w3.org/2000/svg', 'defs'); doc.documentElement.insertBefore(d, doc.documentElement.firstChild); return d; })();
    const grad = doc.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
    grad.setAttribute('id', id);
    grad.setAttribute('x1', '0'); grad.setAttribute('y1', '0'); grad.setAttribute('x2', '1'); grad.setAttribute('y2', '1');
    const s1 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s1.setAttribute('stop-color', '#8b5cf6'); s1.setAttribute('offset', '0');
    const s2 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s2.setAttribute('stop-color', '#22d3ee'); s2.setAttribute('offset', '1');
    grad.appendChild(s1); grad.appendChild(s2); defs.appendChild(grad);
    const node = Array.from(doc.querySelectorAll(EDITABLE))[selected];
    if (node) node.setAttribute('fill', `url(#${id})`);
    commit(new XMLSerializer().serializeToString(doc));
  };

  /* ---------- element ops ---------- */
  const duplicate = () => { if (selected === null) return; commit(updateNode(code, selected, (node) => { const clone = node.cloneNode(true); node.parentNode?.insertBefore(clone, node.nextSibling); })); setMessage('Element duplicated.'); };
  const remove = () => { if (selected === null) return; commit(updateNode(code, selected, (node) => node.remove())); setSelected(null); setMessage('Element removed.'); };
  const reorder = (dir: -1 | 1) => {
    if (selected === null) return;
    commit(updateNode(code, selected, (node) => {
      const sibling = dir < 0 ? node.previousElementSibling : node.nextElementSibling;
      if (sibling) dir < 0 ? node.parentNode?.insertBefore(node, sibling) : node.parentNode?.insertBefore(sibling, node);
    }));
    setSelected(dir < 0 ? Math.max(0, selected - 1) : Math.min(elements.length - 1, selected + 1));
  };
  const toggleLock = (index: number) => setLockedIndices((s) => { const next = new Set(s); next.has(index) ? next.delete(index) : next.add(index); return next; });

  /* ---------- polygon node editing ---------- */
  const currentPoints = (): { x: number; y: number }[] | null => {
    if (selected === null || !active) return null;
    const tag = active.tagName.toLowerCase();
    if (tag === 'polygon' || tag === 'polyline') {
      const pts = (active.getAttribute('points') || '').trim().split(/\s+/).map((pair) => { const [x, y] = pair.split(',').map(Number); return { x, y }; });
      return pts.filter((p) => !Number.isNaN(p.x) && !Number.isNaN(p.y));
    }
    return null;
  };
  const updatePoint = (idx: number, x: number, y: number) => {
    const pts = currentPoints(); if (!pts || selected === null) return;
    pts[idx] = { x, y };
    setAttr('points', pts.map((p) => `${p.x},${p.y}`).join(' '));
  };
  const dragPolyPoint = (e: React.PointerEvent<SVGCircleElement>, idx: number) => {
    e.stopPropagation();
    if (selected === null) return;
    const startCode = code;
    const move = (ev: PointerEvent) => {
      const p = svgPoint(ev.clientX, ev.clientY); if (!p) return;
      const pts = currentPoints() || [];
      pts[idx] = { x: Math.round(p.x), y: Math.round(p.y) };
      setCode(updateNode(startCode, selected, (node) => node.setAttribute('points', pts.map((q) => `${q.x},${q.y}`).join(' '))));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setHistory((h) => [...h.slice(-39), startCode]); setFuture([]); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const handler = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const meta = ev.ctrlKey || ev.metaKey;
      if (meta && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
      if (meta && ev.key.toLowerCase() === 'd') { ev.preventDefault(); duplicate(); return; }
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && selected !== null) { ev.preventDefault(); remove(); return; }
      if (ev.key === 'Escape') { setSelected(null); setDrawer(null); return; }
      if (selected !== null && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) {
        ev.preventDefault();
        const step = ev.shiftKey ? 10 : 1;
        const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
        const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
        const node = Array.from(document.querySelectorAll(`[data-picses-node="${selected}"]`))[0] as Element | null;
        if (!node) return;
        const tr = getTransform(node);
        const next = { ...tr, tx: tr.tx + dx, ty: tr.ty + dy };
        const b = bboxOf(selected);
        commit(updateNode(code, selected, (n) => {
          const t2 = buildTransform(next, (b?.x || 0) + (b?.w || 0) / 2, (b?.y || 0) + (b?.h || 0) / 2);
          if (t2) n.setAttribute('transform', t2); else n.removeAttribute('transform');
        }));
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }); // eslint-disable-line

  /* ---------- export ---------- */
  const convert = async (type: 'image/png' | 'image/jpeg' | 'image/webp') => {
    setBusy(true);
    try {
      const blob = new Blob([safe], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('The SVG could not be rendered.')); img.src = url; });
        const dim = safe.match(/viewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)/i);
        const width = Number(safe.match(/\bwidth=["']([\d.]+)/i)?.[1] || dim?.[1] || 800);
        const height = Number(safe.match(/\bheight=["']([\d.]+)/i)?.[1] || dim?.[2] || 500);
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(4096, Math.max(1, width));
        canvas.height = Math.min(4096, Math.max(1, height));
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas is unavailable.');
        if (type === 'image/jpeg') { ctx.fillStyle = bg === 'transparent' ? '#ffffff' : bg; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        // empty-render guard
        const sample = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let hasInk = false;
        for (let i = 3; i < sample.length; i += 4) { if (sample[i] > 0) { hasInk = true; break; } }
        if (!hasInk) { setMessage('Nothing to export — the visible SVG has no drawn pixels.'); return; }
        const output = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error('Export failed')), type, 0.92));
        downloadBlob(output, filename.replace(/\.svg$/i, '') + '.' + type.split('/')[1].replace('jpeg', 'jpg'));
        setMessage(`Exported ${type.split('/')[1].toUpperCase()}.`);
      } finally { URL.revokeObjectURL(url); }
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Unable to convert SVG'); }
    finally { setBusy(false); }
  };

  /* ---------- render ---------- */
  const activeTag = active?.tagName.toLowerCase() || '';
  const geometryFields = activeTag === 'circle' ? ['cx', 'cy', 'r']
    : activeTag === 'ellipse' ? ['cx', 'cy', 'rx', 'ry']
    : activeTag === 'line' ? ['x1', 'y1', 'x2', 'y2']
    : ['rect'].includes(activeTag) ? ['x', 'y', 'width', 'height']
    : [];

  const polyPoints = currentPoints();
  const activeBBox = selected !== null ? bboxOf(selected) : null;

  return <StudioFrame id="svg" title="SVG Studio" subtitle="Select, transform, filter and edit SVG objects visually, or work directly in source." onBack={onBack} onSave={save} actions={<>
    <label className="button button-ghost button-small svg-upload-action"><Upload size={14}/> Open SVG<input type="file" accept=".svg,image/svg+xml" onChange={(e) => e.target.files && open(e.target.files)} /></label>
    <button className="button button-ghost button-small" disabled={!history.length} onClick={undo} title="Undo (Ctrl+Z)">Undo</button>
    <button className="button button-primary button-small" disabled={!visualValid} onClick={() => downloadText(safe, filename, 'image/svg+xml')}><Download size={14}/> Export SVG</button>
  </>}>
    <div className="svg-creative-workspace">
      <div className="svg-workbench-bar">
        <div className="svg-file-meta"><span className="svg-file-icon"><FileCode2 size={16}/></span><div><strong>{filename}</strong><small>{visualValid ? `${elements.length} editable object${elements.length === 1 ? '' : 's'}` : 'Check SVG markup'}</small></div></div>
        <div className="svg-workbench-tools">
          <span className={`svg-validity ${visualValid ? 'is-valid' : 'is-invalid'}`}><span/>{visualValid ? 'Valid SVG' : (error || 'Invalid markup')}</span>
          <div className="svg-mode-switch">
            <button className={mode === 'visual' ? 'active' : ''} onClick={() => setMode('visual')}>Visual</button>
            <button className={mode === 'source' ? 'active' : ''} onClick={() => setMode('source')}>Source</button>
          </div>
        </div>
      </div>

      {mode === 'visual' ? <>
        <div className="svg-visual-canvas-wrap">
          <div className="svg-visual-canvas" ref={canvasRef} style={{ background: bg === 'transparent' ? 'repeating-conic-gradient(#e7e9ef 0% 25%,#fff 0% 50%) 50% / 20px 20px' : bg }}
            onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}
            dangerouslySetInnerHTML={{ __html: visual || '<div class="svg-invalid-state">Unable to render this SVG.</div>' }} />
        </div>

        <div className="svg-main-toolbar">
          <button onClick={() => setSelected(null)} className={selected === null ? 'active' : ''}><MousePointer2 size={18}/><span>Select</span></button>
          <button onClick={() => addShape('rect')}><Square size={18}/><span>Rect</span></button>
          <button onClick={() => addShape('circle')}><Circle size={18}/><span>Circle</span></button>
          <button onClick={() => addShape('text')}><Type size={18}/><span>Text</span></button>
          <button onClick={() => addShape('polyline')}><PenTool size={18}/><span>Path</span></button>
          <button onClick={() => setShowLayers((v) => !v)} className={showLayers ? 'active' : ''}><Layers3 size={18}/><span>Layers</span></button>
          <button onClick={() => setMode('source')}><FileCode2 size={18}/><span>Source</span></button>
        </div>

        {/* shape presets */}
        <div className="svg-shape-presets">
          <span className="svg-preset-label">Add preset</span>
          {Object.keys(SHAPE_PRESETS).map((name) => <button key={name} onClick={() => addShape('preset', name)} title={name}>{name}</button>)}
        </div>

        {/* transform handles — rendered as overlays when a selection exists */}
        {selected !== null && activeBBox && !lockedIndices.has(selected) && (
          <div className="svg-transform-overlay">
            <div className="svg-transform-box" style={{ left: `calc(50% + ${activeBBox.x + activeBBox.w / 2}px)`, top: `${activeBBox.y + activeBBox.h / 2}px`, width: `${activeBBox.w}px`, height: `${activeBBox.h}px` }} />
            <div className="svg-transform-hint">Drag · Shift-resize · Arrow nudge</div>
          </div>
        )}

        {active && (
          <div className="svg-context-panel">
            <div className="svg-context-heading"><strong>{active.tagName.toLowerCase()} selected</strong><span>Transform from the canvas or use arrows</span></div>
            <div className="svg-context-controls">
              <label>Fill<input type="color" value={/^#[0-9a-f]{6}$/i.test(getAttr('fill', '#8b5cf6')) ? getAttr('fill', '#8b5cf6') : '#8b5cf6'} onChange={(e) => setAttr('fill', e.target.value)} /></label>
              <label>Stroke<input type="color" value={/^#[0-9a-f]{6}$/i.test(getAttr('stroke', '#171923')) ? getAttr('stroke', '#171923') : '#171923'} onChange={(e) => setAttr('stroke', e.target.value)} /></label>
              <label>W<input type="number" min="0" max="100" value={getAttr('stroke-width', '0')} onChange={(e) => setAttr('stroke-width', e.target.value)} /></label>
              {activeTag === 'text' && <>
                <label className="svg-text-edit">Text<input type="text" value={active.textContent || ''} onChange={(e) => { if (selected !== null) commit(updateNode(code, selected, (n) => { n.textContent = e.target.value; })); }} /></label>
                <label>Size<input type="number" min="1" max="300" value={getAttr('font-size', '32')} onChange={(e) => setAttr('font-size', e.target.value)} /></label>
              </>}
              <button onClick={() => setDrawer(drawer === 'size' ? null : 'size')}><Move size={15}/> Geometry</button>
              <button onClick={() => setDrawer(drawer === 'filter' ? null : 'filter')}><SlidersHorizontal size={15}/> Filters</button>
              <button onClick={() => setDrawer(drawer === 'blend' ? null : 'blend')}><SlidersHorizontal size={15}/> Blend</button>
              <button onClick={() => setDrawer(drawer === 'gradient' ? null : 'gradient')}><Palette size={15}/> Gradient</button>
              <button onClick={() => reorder(-1)} title="Move earlier"><ChevronUp size={15}/></button>
              <button onClick={() => reorder(1)} title="Move later"><ChevronDown size={15}/></button>
              <button onClick={duplicate}><Copy size={15}/> Duplicate</button>
              <button className="danger" onClick={remove}><Trash2 size={15}/> Delete</button>
            </div>
          </div>
        )}
          {drawer === 'size' && active && (
          <div className="svg-size-drawer">
            <strong>Object geometry</strong>
            {geometryFields.length > 0 && <div className="two-fields">{geometryFields.map((name) => <Field key={name} label={name}><TextInput type="number" value={getAttr(name, '')} onChange={(e) => setAttr(name, e.target.value)} /></Field>)}</div>}
            {activeTag === 'path' && <Field label="Path data (d)"><TextInput value={getAttr('d', '')} onChange={(e) => setAttr('d', e.target.value)} /></Field>}
            {(activeTag === 'polygon' || activeTag === 'polyline') && <Field label="Points"><TextInput value={getAttr('points', '')} onChange={(e) => setAttr('points', e.target.value)} /></Field>}
            {geometryFields.length === 0 && activeTag !== 'path' && activeTag !== 'polygon' && activeTag !== 'polyline' && <p className="helper-text">This element has no direct geometry attributes. Use transform (drag on the canvas) to move, resize or rotate it.</p>}
            <p className="helper-text">Drag a point to move it. Points editable directly for path, polygon and polyline.</p>
          </div>
        )}

        {drawer === 'filter' && active && (
          <div className="svg-size-drawer">
            <strong>Filters</strong>
            {([['brightness', 0.2, 2, 0.05, 1], ['contrast', 0.2, 2, 0.05, 1], ['saturate', 0, 3, 0.05, 1], ['blur', 0, 20, 0.5, 0], ['grayscale', 0, 1, 0.05, 0]] as const).map(([key, min, max, step, def]) => {
              const parsed = parseFilter(getAttr('style'));
              const v = (parsed[key as keyof FilterState] ?? def) as number;
              return <div className="picses-value-control" key={key}>
                <label>{key[0].toUpperCase() + key.slice(1)}</label>
                <strong>{v.toFixed(2)}</strong>
                <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => setFilter(key as keyof FilterState, +e.target.value)} />
              </div>;
            })}
            <button className="button button-ghost button-small" onClick={() => { setAttr('style', getAttr('style').replace(/filter\s*:\s*[^;]+;?/, '').replace(/;;+/g, ';').replace(/;$/, '')); }}>Reset filters</button>
          </div>
        )}

        {drawer === 'blend' && active && (
          <div className="svg-size-drawer">
            <strong>Blend mode</strong>
            <div className="segmented-options">{BLEND_MODES.map((m) => <button key={m} className={getAttr('style').includes(`mix-blend-mode:${m}`) ? 'active' : ''} onClick={() => setBlend(m)}>{m}</button>)}</div>
          </div>
        )}

        {drawer === 'gradient' && active && (
          <div className="svg-size-drawer">
            <strong>Apply gradient</strong>
            <p className="helper-text">Creates a linear gradient definition and applies it as this element's fill.</p>
            <button className="button button-secondary button-small full" onClick={applyGradient}><Plus size={13}/> Apply linear gradient</button>
          </div>
        )}

        {selected !== null && polyPoints && polyPoints.length > 0 && (
          <div className="svg-poly-editor">
            <div className="svg-context-heading"><strong>Points</strong><span>Drag to move · {polyPoints.length} total</span></div>
            {polyPoints.map((p, i) => (
              <div key={i} className="svg-poly-row">
                <span className="svg-poly-idx">{i + 1}</span>
                <input className="input input-compact" type="number" value={p.x} onChange={(e) => updatePoint(i, +e.target.value, p.y)} />
                <input className="input input-compact" type="number" value={p.y} onChange={(e) => updatePoint(i, p.x, +e.target.value)} />
              </div>
            ))}
          </div>
        )}

        {showLayers && <div className="svg-layer-list">
          <div className="svg-context-heading"><strong>Vector objects</strong><span>Topmost last</span></div>
          {elements.map((node, index) => <div key={`${index}-${node.tagName}`} className={`svg-layer-row ${selected === index ? 'selected' : ''}`}>
            <button className="svg-layer-select" onClick={() => setSelected(index)}>
              <span>{index + 1}</span>
              <strong>{node.tagName.toLowerCase()}</strong>
              <small>{node.getAttribute('id') || node.getAttribute('aria-label') || ''}</small>
            </button>
            <div className="svg-layer-actions">
              <button title={lockedIndices.has(index) ? 'Unlock' : 'Lock'} onClick={() => toggleLock(index)} className={lockedIndices.has(index) ? 'active' : ''}>{lockedIndices.has(index) ? <Lock size={12}/> : <Unlock size={12}/>}</button>
              <button title="Move earlier" disabled={index === 0} onClick={() => { setSelected(index); reorder(-1); }}><ChevronUp size={12}/></button>
              <button title="Move later" disabled={index === elements.length - 1} onClick={() => { setSelected(index); reorder(1); }}><ChevronDown size={12}/></button>
            </div>
          </div>)}
        </div>}
      </> : (
        <div className="svg-source-workspace">
          <div className="svg-source-head"><strong>SVG source editor</strong><span>{code.split('\n').length} lines · {code.length.toLocaleString()} characters</span></div>
          <textarea className="code-editor svg-code-editor" spellCheck={false} value={code} onChange={(e) => { setCode(e.target.value); setSelected(null); }} aria-label="SVG source code" />
          <div className="svg-source-foot"><span>Changes update the visual workspace when you switch back.</span><button className="button button-secondary button-small" onClick={() => setMode('visual')}>Back to visual editor</button></div>
        </div>
      )}

      <div className="svg-export-strip">
        <div><strong>Export artwork</strong><small>Preserves the sanitized SVG source for vector output.</small></div>
        <div className="svg-export-buttons">
          <button className="button button-secondary button-small" disabled={!visualValid || busy} onClick={() => void convert('image/png')}>PNG</button>
          <button className="button button-secondary button-small" disabled={!visualValid || busy} onClick={() => void convert('image/webp')}>WebP</button>
          <button className="button button-secondary button-small" disabled={!visualValid || busy} onClick={() => void convert('image/jpeg')}>JPG</button>
        </div>
      </div>
      {message && <p className="svg-message">{message}</p>}
    </div>
  </StudioFrame>;
                }
