import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download, RotateCcw, MousePointer2, Pentagon, Check, Trash2, Copy,
  ZoomIn, Save, Star,
} from 'lucide-react';
import StudioFrame, { Panel, UploadBox } from '../components/StudioFrame';
import { Field, Select, TextInput } from '../components/Field';
import { blobToDataUrl, canvasBlob, db, downloadBlob, fileToImage, readFileAsDataURL } from '../lib/storage';

type Point = { x: number; y: number };
type Mode = 'rect' | 'polygon' | 'freehand' | 'perspective';
type SavedPreset = { id: string; name: string; ratio: string; width: number; height: number };

const ratios: Record<string, [number, number]> = {
  'Free': [0, 0],
  'Square 1:1': [1, 1],
  'Portrait 4:5': [4, 5],
  'Portrait 3:4': [3, 4],
  'Story 9:16': [9, 16],
  'Landscape 16:9': [16, 9],
  'Photo 4:3': [4, 3],
  'Photo 3:2': [3, 2],
  'Wide 2:1': [2, 1],
  'Banner 3:1': [3, 1],
};

const SOCIAL_PRESETS: { name: string; ratio: string; width: number; height: number }[] = [
  { name: 'Instagram Post', ratio: 'Square 1:1', width: 1080, height: 1080 },
  { name: 'Instagram Story', ratio: 'Story 9:16', width: 1080, height: 1920 },
  { name: 'Instagram Portrait', ratio: 'Portrait 4:5', width: 1080, height: 1350 },
  { name: 'Twitter/X Header', ratio: 'Banner 3:1', width: 1500, height: 500 },
  { name: 'YouTube Thumbnail', ratio: 'Landscape 16:9', width: 1280, height: 720 },
  { name: 'Facebook Cover', ratio: 'Wide 2:1', width: 851, height: 315 },
  { name: 'LinkedIn Banner', ratio: 'Banner 3:1', width: 1584, height: 396 },
  { name: 'A4 Print', ratio: 'Portrait 3:4', width: 2480, height: 3508 },
];

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export default function CropStudio({ onBack, onSave, initialData }: { onBack: () => void; onSave: (name: string, data: string) => void; initialData?: string }) {
  const restored = (() => { try { return initialData ? JSON.parse(initialData) : null; } catch { return null; } })();

  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState('');
  const [sourceAssetId, setSourceAssetId] = useState<string | undefined>(restored?.sourceAssetId);
  const [ratio, setRatio] = useState(restored?.ratio || 'Free');
  const [zoom, setZoom] = useState(restored?.zoom || 100);
  const [width, setWidth] = useState(restored?.width || 1080);
  const [height, setHeight] = useState(restored?.height || 1080);
  const [mode, setMode] = useState<Mode>(restored?.mode || 'rect');
  const [rect, setRect] = useState(restored?.rect || { x: 0, y: 0, w: 0, h: 0 });
  const [points, setPoints] = useState<Point[]>(restored?.points || []);
  const [pathClosed, setPathClosed] = useState<boolean>(restored?.pathClosed ?? false);
  const [drag, setDrag] = useState<{ kind: 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'point'; index?: number; start: Point; initial: typeof rect } | null>(null);
  const [rotation, setRotation] = useState<number>(restored?.rotation || 0);
  const [status, setStatus] = useState('');
  const [perspectivePreview, setPerspectivePreview] = useState('');
  const [savedPresets, setSavedPresets] = useState<SavedPreset[]>(() => { try { return JSON.parse(localStorage.getItem('picses-crop-presets') || '[]'); } catch { return []; } });
  const [newPresetName, setNewPresetName] = useState('');

  const drawing = useRef(false);
  const sourceUrl = useRef('');
  const svg = useRef<SVGSVGElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const lastPointTime = useRef(0);

  /* ---------- lifecycle ---------- */
  useEffect(() => () => { if (sourceUrl.current) URL.revokeObjectURL(sourceUrl.current); }, []);

  /* ---------- restore from initialData ---------- */
  useEffect(() => {
    if (!restored?.sourceData || restored?.sourceAssetId) return;
    const im = new Image();
    im.onload = () => {
      setImg(im);
      setSrc(restored.sourceData);
      setWidth(restored.width || im.width);
      setHeight(restored.height || im.height);
      if (restored.rect) setRect(restored.rect);
      else resetRect(im, restored.ratio || 'Free');
    };
    im.src = restored.sourceData;
  }, []); // eslint-disable-line

  /* ---------- save ---------- */
  const save = async () => {
    if (!img) { onSave('Crop project', JSON.stringify({ ratio, zoom, width, height, mode, rect, points, rotation })); return; }
    const sourceData = src.startsWith('data:') ? src : await new Promise<string>((resolve, reject) => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      try { resolve(c.toDataURL('image/png')); } catch (e) { reject(e); }
    });
    onSave('Crop project', JSON.stringify({ sourceData, sourceAssetId, ratio, zoom, width, height, mode, rect, points, pathClosed, rotation, sourceWidth: img.width, sourceHeight: img.height, version: 3 }));
  };

  /* ---------- rect reset that respects current ratio and zoom ---------- */
  const resetRect = (image: HTMLImageElement, ratioName = ratio) => {
    const r = ratios[ratioName];
    let w = image.width * .78, h = image.height * .78;
    if (r?.[0] && r?.[1]) {
      const a = r[0] / r[1];
      if (w / h > a) w = h * a; else h = w / a;
    }
    const next = { x: (image.width - w) / 2, y: (image.height - h) / 2, w, h };
    setRect(next);
    setWidth(Math.max(1, Math.round(w)));
    setHeight(Math.max(1, Math.round(h)));
    setPoints([]); setPathClosed(false);
    return next;
  };

  /* ---------- asset pick ---------- */
  useEffect(() => {
    const onAsset = (event: Event) => {
      const detail = (event as CustomEvent<{ data: string; name: string; assetId?: string }>).detail;
      if (!detail?.data) return;
      const im = new Image();
      im.onload = () => {
        if (sourceUrl.current) { URL.revokeObjectURL(sourceUrl.current); sourceUrl.current = ''; }
        setImg(im); setSrc(detail.data); setSourceAssetId(detail.assetId);
        if (detail.assetId === restored?.sourceAssetId && restored?.rect && restored?.sourceWidth === im.width && restored?.sourceHeight === im.height) {
          setRect(restored.rect); setWidth(restored.width || im.width); setHeight(restored.height || im.height);
        } else {
          resetRect(im);
        }
      };
      im.src = detail.data;
    };
    window.addEventListener('picses:asset-picked', onAsset);
    return () => window.removeEventListener('picses:asset-picked', onAsset);
  }, [ratio]); // eslint-disable-line

  /* ---------- restore from asset id ---------- */
  useEffect(() => {
    if (!sourceAssetId) return;
    let cancelled = false;
    void db.assets.get(sourceAssetId).then(async (asset) => {
      if (!asset || cancelled) return;
      const data = await blobToDataUrl(asset.blob);
      const im = new Image();
      im.onload = () => {
        if (cancelled) return;
        setImg(im); setSrc(data);
        if (sourceAssetId === restored?.sourceAssetId && restored?.rect && restored?.sourceWidth === im.width && restored?.sourceHeight === im.height) {
          setRect(restored.rect); setWidth(restored.width || im.width); setHeight(restored.height || im.height);
        } else {
          resetRect(im);
        }
      };
      im.src = data;
    });
    return () => { cancelled = true; };
  }, [sourceAssetId]); // eslint-disable-line

  /* ---------- load from file ---------- */
  const load = async (f: FileList) => {
    const file = f[0]; if (!file) return;
    setSourceAssetId(undefined);
    const im = await fileToImage(file);
    if (sourceUrl.current) URL.revokeObjectURL(sourceUrl.current);
    sourceUrl.current = URL.createObjectURL(file);
    setImg(im); setSrc(sourceUrl.current);
    setRotation(0);
    resetRect(im);
  };

  /* ---------- coordinate helpers ---------- */
  const pos = (e: React.PointerEvent<SVGSVGElement>): Point => {
    const p = svg.current!.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const m = svg.current!.getScreenCTM();
    const q = p.matrixTransform(m!.inverse());
    return { x: Math.max(0, Math.min(img!.width, q.x)), y: Math.max(0, Math.min(img!.height, q.y)) };
  };

  /* ---------- rect drag ---------- */
  const beginRect = (e: React.PointerEvent<SVGElement>, kind: 'move' | 'nw' | 'ne' | 'sw' | 'se') => {
    e.stopPropagation();
    const p = pos(e as React.PointerEvent<SVGSVGElement>);
    setDrag({ kind, start: p, initial: { ...rect } });
    (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (drawing.current) {
      const now = performance.now();
      if (now - lastPointTime.current < 16) return; // freehand sampling guard ~60fps
      lastPointTime.current = now;
      const p = pos(e);
      setPoints((a) => {
        const last = a[a.length - 1];
        if (!last || Math.hypot(last.x - p.x, last.y - p.y) > Math.max(3, img!.width / 240)) return [...a, p];
        return a;
      });
      return;
    }
    if (!drag) return;
    const p = pos(e);
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    if (drag.kind === 'point' && drag.index !== undefined) {
      setPoints((a) => a.map((v, i) => (i === drag.index ? p : v)));
      return;
    }
    const r = drag.initial;
    if (drag.kind === 'move') {
      setRect({ ...r, x: Math.max(0, Math.min(img!.width - r.w, r.x + dx)), y: Math.max(0, Math.min(img!.height - r.h, r.y + dy)) });
    } else {
      let x = r.x, y = r.y, w = r.w, h = r.h;
      const ar = ratios[ratio];
      if (ar?.[0] && ar?.[1]) {
        const aspect = ar[0] / ar[1];
        const anchorX = drag.kind.includes('w') ? r.x + r.w : r.x;
        const anchorY = drag.kind.includes('n') ? r.y + r.h : r.y;
        w = Math.max(20, Math.abs(p.x - anchorX));
        h = Math.max(20, Math.abs(p.y - anchorY));
        if (w / h > aspect) h = w / aspect; else w = h * aspect;
        x = drag.kind.includes('w') ? anchorX - w : anchorX;
        y = drag.kind.includes('n') ? anchorY - h : anchorY;
        const scale = Math.min(1,
          x < 0 ? (w + x) / w : 1,
          y < 0 ? (h + y) / h : 1,
          x + w > img!.width ? (img!.width - x) / w : 1,
          y + h > img!.height ? (img!.height - y) / h : 1,
        );
        w *= Math.max(0, scale); h *= Math.max(0, scale);
        x = drag.kind.includes('w') ? anchorX - w : anchorX;
        y = drag.kind.includes('n') ? anchorY - h : anchorY;
      } else {
        if (drag.kind.includes('w')) { x = Math.min(r.x + r.w - 20, r.x + dx); w = r.w - (x - r.x); }
        else w = Math.max(20, r.w + dx);
        if (drag.kind.includes('n')) { y = Math.min(r.y + r.h - 20, r.y + dy); h = r.h - (y - r.y); }
        else h = Math.max(20, r.h + dy);
      }
      setRect({ x: Math.max(0, x), y: Math.max(0, y), w: Math.min(w, img!.width - Math.max(0, x)), h: Math.min(h, img!.height - Math.max(0, y)) });
    }
  };

  /* ---------- polygon / freehand ---------- */
  const addPoint = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pathClosed) return;
    if (mode === 'polygon' && !drag) {
      const p = pos(e);
      setPoints((a) => [...a, p]);
    } else if (mode === 'freehand' && !drag) {
      drawing.current = true;
      lastPointTime.current = 0;
      const p = pos(e);
      setPoints([p]);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };
  const beginPoint = (e: React.PointerEvent<SVGCircleElement>, index: number) => {
    e.stopPropagation();
    const p = pos(e as unknown as React.PointerEvent<SVGSVGElement>);
    setDrag({ kind: 'point', index, start: p, initial: { ...rect } });
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const finishPath = () => {
    if (points.length < 3) { setStatus('Add at least 3 points to close the shape.'); return; }
    setPathClosed(true);
    setStatus('Path closed. Ready to export.');
  };
  const reopenPath = () => { setPathClosed(false); setStatus('Path reopened for editing.'); };

  /* ---------- rotation (arbitrary angle) ---------- */
  const rotateImage = async (degrees: number) => {
    if (!img) return;
    setRotation(degrees);
    const rad = (degrees * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
    const newW = Math.round(img.width * cos + img.height * sin);
    const newH = Math.round(img.width * sin + img.height * cos);
    const canvas = document.createElement('canvas');
    canvas.width = newW; canvas.height = newH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.translate(newW / 2, newH / 2);
    ctx.rotate(rad);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    const next = new Image();
    next.src = canvas.toDataURL('image/png');
    await new Promise<void>((resolve, reject) => { next.onload = () => resolve(); next.onerror = () => reject(new Error('Could not rotate')); });
    if (sourceUrl.current) { URL.revokeObjectURL(sourceUrl.current); sourceUrl.current = ''; }
    setImg(next); setSrc(next.src); setSourceAssetId(undefined);
    resetRect(next);
    setStatus(`Rotated ${degrees}°. Crop frame reset.`);
  };

  /* ---------- warp for perspective ---------- */
  const warpTriangle = (ctx: CanvasRenderingContext2D, image: HTMLImageElement, source: Point[], dest: Point[]) => {
    const [p0, p1, p2] = source, [q0, q1, q2] = dest;
    const det = p0.x * (p1.y - p2.y) + p1.x * (p2.y - p0.y) + p2.x * (p0.y - p1.y);
    if (Math.abs(det) < 0.0001) return;
    const solve = (v0: number, v1: number, v2: number) => ({
      a: (v0 * (p1.y - p2.y) + v1 * (p2.y - p0.y) + v2 * (p0.y - p1.y)) / det,
      c: (v0 * (p2.x - p1.x) + v1 * (p0.x - p2.x) + v2 * (p1.x - p0.x)) / det,
      e: (v0 * (p1.x * p2.y - p2.x * p1.y) + v1 * (p2.x * p0.y - p0.x * p2.y) + v2 * (p0.x * p1.y - p1.x * p0.y)) / det,
    });
    const u = solve(q0.x, q1.x, q2.x), v = solve(q0.y, q1.y, q2.y);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(q0.x, q0.y); ctx.lineTo(q1.x, q1.y); ctx.lineTo(q2.x, q2.y); ctx.closePath(); ctx.clip();
    ctx.setTransform(u.a, v.a, u.c, v.c, u.e, v.e);
    ctx.drawImage(image, 0, 0);
    ctx.restore();
  };

  /* ---------- output dimensions and box ---------- */
  const outBox = useMemo(() => {
    if (mode === 'perspective' && points.length === 4) return { x: 0, y: 0, w: img?.width || 1, h: img?.height || 1 };
    if ((mode === 'polygon' || mode === 'freehand') && points.length >= 3) {
      const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    }
    return rect;
  }, [mode, points, rect, img]);

  const outDims = useMemo(() => {
    const w = Math.max(1, Math.min(12000, Math.round(width || outBox.w)));
    const h = Math.max(1, Math.min(12000, Math.round(height || outBox.h)));
    return { w, h };
  }, [width, height, outBox]);

  /* ---------- polygon self-intersection check ---------- */
  const polygonsSelfIntersect = (pts: Point[]) => {
    if (pts.length < 4) return false;
    const segments = pts.map((p, i) => [p, pts[(i + 1) % pts.length]] as [Point, Point]);
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 2; j < segments.length; j++) {
        if (i === 0 && j === segments.length - 1) continue;
        const [{ x: ax, y: ay }, { x: bx, y: by }] = segments[i];
        const [{ x: cx, y: cy }, { x: dx, y: dy }] = segments[j];
        const cross = (ox: number, oy: number, ax_: number, ay_: number, bx_: number, by_: number) => (ax_ - ox) * (by_ - oy) - (ay_ - oy) * (bx_ - ox);
        const d1 = cross(ax, ay, bx, by, cx, cy);
        const d2 = cross(ax, ay, bx, by, dx, dy);
        const d3 = cross(cx, cy, dx, dy, ax, ay);
        const d4 = cross(cx, cy, dx, dy, bx, by);
        if ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) if ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0)) return true;
      }
    }
    return false;
  };

  /* ---------- live crop preview ---------- */
  useEffect(() => {
    if (!img || !previewRef.current) return;
    const c = previewRef.current;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const previewW = 240;
    const scale = Math.min(previewW / outBox.w, previewW / outBox.h);
    c.width = Math.max(1, Math.round(outBox.w * scale));
    c.height = Math.max(1, Math.round(outBox.h * scale));
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#f4f5f8';
    ctx.fillRect(0, 0, c.width, c.height);
    if (mode === 'perspective' && points.length === 4) {
      const dest = [{ x: 0, y: 0 }, { x: c.width, y: 0 }, { x: c.width, y: c.height }, { x: 0, y: c.height }];
      warpTriangle(ctx, img, [points[0], points[1], points[2]], [dest[0], dest[1], dest[2]]);
      warpTriangle(ctx, img, [points[0], points[2], points[3]], [dest[0], dest[2], dest[3]]);
    } else if ((mode === 'polygon' || mode === 'freehand') && points.length >= 3) {
      ctx.save();
      ctx.beginPath();
      points.forEach((p, i) => { const x = (p.x - outBox.x) * scale, y = (p.y - outBox.y) * scale; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.closePath(); ctx.clip();
      ctx.drawImage(img, -outBox.x * scale, -outBox.y * scale, img.width * scale, img.height * scale);
      ctx.restore();
    } else if (outBox.w > 0 && outBox.h > 0) {
      ctx.drawImage(img, outBox.x, outBox.y, outBox.w, outBox.h, 0, 0, c.width, c.height);
    }
  }, [img, outBox, mode, points]);

  /* ---------- perspective live preview (already covered by above, keep for compatibility) ---------- */
  useEffect(() => { setPerspectivePreview(''); }, [mode, points.length]);

  /* ---------- export ---------- */
  const exportCrop = async () => {
    if (!img) return;
    if ((mode === 'polygon' || mode === 'freehand') && !pathClosed) { setStatus('Finish the path before exporting (Close & Export).'); return; }
    if (mode === 'polygon' && points.length >= 4 && polygonsSelfIntersect(points)) { setStatus('Polygon self-intersects — adjust points before exporting.'); return; }
    const perspective = mode === 'perspective' && points.length === 4;
    const polygon = (mode === 'polygon' || mode === 'freehand') && points.length >= 3;
    const box = polygon ? outBox : rect;
    if (!perspective && (box.w < 1 || box.h < 1)) { setStatus('Crop area is empty.'); return; }
    const outW = outDims.w, outH = outDims.h;
    if (outW * outH > 80_000_000) { setStatus('This crop exceeds 80 megapixels. Reduce output dimensions.'); return; }
    const c = document.createElement('canvas');
    c.width = outW; c.height = outH;
    const ctx = c.getContext('2d')!;
    if (perspective) {
      const dest = [{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }];
      warpTriangle(ctx, img, [points[0], points[1], points[2]], [dest[0], dest[1], dest[2]]);
      warpTriangle(ctx, img, [points[0], points[2], points[3]], [dest[0], dest[2], dest[3]]);
    } else {
      if (polygon) {
        ctx.beginPath();
        points.forEach((p, i) => { const x = (p.x - box.x) / box.w * outW, y = (p.y - box.y) / box.h * outH; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
        ctx.closePath(); ctx.clip();
      }
      ctx.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, outW, outH);
    }
    downloadBlob(await canvasBlob(c), 'picses-custom-crop.png');
    setStatus('Crop exported.');
  };

  /* ---------- presets ---------- */
  const applySocialPreset = (p: typeof SOCIAL_PRESETS[number]) => {
    setRatio(p.ratio);
    setWidth(p.width);
    setHeight(p.height);
    if (img) {
      const r = ratios[p.ratio];
      if (r[0] && r[1]) {
        const a = r[0] / r[1];
        let w = rect.w, h = rect.h;
        if (w / h > a) w = h * a; else h = w / a;
        setRect({ ...rect, x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h });
      }
    }
    setStatus(`Applied ${p.name} preset.`);
  };
  const savePreset = () => {
    if (!newPresetName.trim()) return;
    const p: SavedPreset = { id: uid(), name: newPresetName.trim(), ratio, width, height };
    const next = [...savedPresets, p];
    setSavedPresets(next);
    try { localStorage.setItem('picses-crop-presets', JSON.stringify(next)); } catch {}
    setNewPresetName('');
    setStatus(`Saved preset "${p.name}".`);
  };
  const applySavedPreset = (p: SavedPreset) => {
    setRatio(p.ratio); setWidth(p.width); setHeight(p.height);
    setStatus(`Applied "${p.name}".`);
  };
  const deleteSavedPreset = (id: string) => {
    const next = savedPresets.filter((p) => p.id !== id);
    setSavedPresets(next);
    try { localStorage.setItem('picses-crop-presets', JSON.stringify(next)); } catch {}
  };

  /* ---------- copy dims ---------- */
  const copyDims = async () => {
    try { await navigator.clipboard.writeText(`${outDims.w} × ${outDims.h}`); setStatus('Dimensions copied to clipboard.'); } catch { setStatus('Clipboard unavailable.'); }
  };

  /* ---------- allow export button ---------- */
  const exportEnabled = useMemo(() => {
    if (!img) return false;
    if ((mode === 'polygon' || mode === 'freehand')) return pathClosed && points.length >= 3;
    if (mode === 'perspective') return points.length === 4;
    return rect.w > 0 && rect.h > 0;
  }, [img, mode, pathClosed, points.length, rect]);

  /* ---------- rendering ---------- */
  return <StudioFrame id="crop" title="Crop Studio" subtitle="Crop, polygon, freehand cutout, or perspective-correct — with live output preview." onBack={onBack} onSave={save} actions={<>
    <button className="button button-primary button-small" disabled={!exportEnabled} onClick={() => void exportCrop()}><Download size={15}/> Export crop</button>
  </>}>
    <div className="crop-workspace">
      {/* LEFT: canvas */}
      <div className="crop-canvas-column">
        <Panel title="Crop canvas" description="Drag the frame or use the polygon/freehand tools for irregular cuts.">
          <UploadBox onFiles={load} label="Choose image to crop" />
          {img && <>
            <div className="crop-editor-stage">
              <img src={src} alt="Crop source" style={{ transform: `scale(${zoom / 100})` }} />
              <svg ref={svg} viewBox={`0 0 ${img.width} ${img.height}`} style={{ transform: `scale(${zoom / 100})` }}
                onPointerMove={move}
                onPointerUp={() => { setDrag(null); drawing.current = false; }}
                onPointerCancel={() => { setDrag(null); drawing.current = false; }}
                onPointerDown={addPoint}
                onDoubleClick={() => { setMode('rect'); setPoints([]); setPathClosed(false); }}>
                {mode === 'rect' && <>
                  <defs><mask id="cropMask"><rect width={img.width} height={img.height} fill="white" /><rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill="black" /></mask></defs>
                  <rect width={img.width} height={img.height} fill="#000" opacity=".48" mask="url(#cropMask)" pointerEvents="none" />
                  <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill="none" stroke="#fff" strokeWidth={Math.max(2, img.width / 500)} onPointerDown={(e) => beginRect(e, 'move')} />
                  {[.25, .5, .75].map((v) => <line key={`v${v}`} x1={rect.x + rect.w * v} x2={rect.x + rect.w * v} y1={rect.y} y2={rect.y + rect.h} stroke="#ffffff99" strokeWidth={Math.max(1, img.width / 900)} pointerEvents="none" />)}
                  {[.25, .5, .75].map((v) => <line key={`h${v}`} x1={rect.x} x2={rect.x + rect.w} y1={rect.y + rect.h * v} y2={rect.y + rect.h * v} stroke="#ffffff99" strokeWidth={Math.max(1, img.width / 900)} pointerEvents="none" />)}
                  {/* visible handles + invisible enlarged hit regions for mobile */}
                  {([[rect.x, rect.y, 'nw'], [rect.x + rect.w, rect.y, 'ne'], [rect.x, rect.y + rect.h, 'sw'], [rect.x + rect.w, rect.y + rect.h, 'se']] as [number, number, 'nw' | 'ne' | 'sw' | 'se'][]).map(([x, y, k]) => (
                    <g key={k}>
                      <circle cx={x} cy={y} r={img.width * .012} fill="#fff" stroke="#7657dc" strokeWidth={Math.max(2, img.width / 500)} pointerEvents="none" />
                      <circle cx={x} cy={y} r={img.width * .03} fill="transparent" stroke="transparent" onPointerDown={(e) => beginRect(e, k)} style={{ cursor: 'crosshair' }} />
                    </g>
                  ))}
                </>}
                {(mode === 'polygon' || mode === 'freehand') && <>
                  {points.length >= 2 && <polygon points={points.map((p) => `${p.x},${p.y}`).join(' ')} fill={pathClosed ? '#8b5cf6' : 'none'} fillOpacity={pathClosed ? .25 : 0} stroke="#fff" strokeWidth={Math.max(2, img.width / 500)} strokeDasharray={pathClosed ? undefined : '8 5'} />}
                  {points.map((p, i) => (
                    <g key={i}>
                      <circle cx={p.x} cy={p.y} r={Math.max(4, img.width / 200)} fill="#fff" stroke="#7657dc" strokeWidth={Math.max(1.5, img.width / 700)} pointerEvents="none" />
                      <circle cx={p.x} cy={p.y} r={Math.max(10, img.width / 90)} fill="transparent" stroke="transparent" onPointerDown={(e) => beginPoint(e, i)} style={{ cursor: 'move' }} />
                    </g>
                  ))}
                </>}
                {mode === 'perspective' && <>
                  {points.length === 4 && <polygon points={points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#fff" strokeWidth={Math.max(2, img.width / 500)} strokeDasharray="8 5" />}
                  {points.map((p, i) => (
                    <g key={i}>
                      <circle cx={p.x} cy={p.y} r={Math.max(5, img.width / 160)} fill="#fff" stroke="#7657dc" strokeWidth={Math.max(2, img.width / 500)} pointerEvents="none" />
                      <circle cx={p.x} cy={p.y} r={Math.max(12, img.width / 70)} fill="transparent" stroke="transparent" onPointerDown={(e) => beginPoint(e, i)} style={{ cursor: 'move' }} />
                    </g>
                  ))}
                </>}
              </svg>
            </div>

            <div className="range-line">
              <ZoomIn size={14} />
              <span>Zoom</span>
              <input className="range" type="range" min="50" max="200" value={zoom} onChange={(e) => setZoom(+e.target.value)} />
              <strong>{zoom}%</strong>
            </div>

            <div className="crop-mode-bar">
              <button className={mode === 'rect' ? 'active' : ''} onClick={() => { setMode('rect'); setPoints([]); setPathClosed(false); }}><MousePointer2 size={15} /> Frame</button>
              <button className={mode === 'polygon' ? 'active' : ''} onClick={() => { setMode('polygon'); setPoints([]); setPathClosed(false); }}><Pentagon size={15} /> Polygon</button>
              <button className={mode === 'freehand' ? 'active' : ''} onClick={() => { setMode('freehand'); setPoints([]); setPathClosed(false); }}>Freehand</button>
              <button className={mode === 'perspective' ? 'active' : ''} onClick={() => { setMode('perspective'); setPoints([{ x: rect.x, y: rect.y }, { x: rect.x + rect.w, y: rect.y }, { x: rect.x + rect.w, y: rect.y + rect.h }, { x: rect.x, y: rect.y + rect.h }]); setPathClosed(false); }}>Perspective</button>
              {(mode === 'polygon' || mode === 'freehand') && !pathClosed && points.length >= 3 && <button className="primary" onClick={finishPath}><Check size={14} /> Close path</button>}
              {(mode === 'polygon' || mode === 'freehand') && pathClosed && <button onClick={reopenPath}>Reopen</button>}
              {(mode === 'polygon' || mode === 'freehand') && <>
                <button onClick={() => setPoints((p) => p.slice(0, -1))} disabled={!points.length || pathClosed}><RotateCcw size={14} /> Undo pt</button>
                <button onClick={() => { setPoints([]); setPathClosed(false); }}><Trash2 size={14} /> Clear</button>
              </>}
            </div>

            <div className="crop-rotate-row">
              <Field label={`Rotate · ${rotation}°`}>
                <div className="crop-rotate-inline">
                  <input className="range" type="range" min="-180" max="180" value={rotation} onChange={(e) => void rotateImage(+e.target.value)} />
                  <button className="button button-ghost button-small" onClick={() => void rotateImage(rotation - 90)}>−90°</button>
                  <button className="button button-ghost button-small" onClick={() => void rotateImage(rotation + 90)}>+90°</button>
                  <button className="button button-ghost button-small" onClick={() => void rotateImage(0)}>Reset</button>
                </div>
              </Field>
            </div>

            {status && <div className="crop-status" role="status">{status}</div>}
            <p className="helper-text">
              {mode === 'polygon' ? 'Tap around the subject to place points. Drag any point to refine. Close the path to export.' :
               mode === 'freehand' ? 'Draw with finger or mouse. Lift to finish, then Close path to export.' :
               mode === 'perspective' ? 'Drag four corner handles onto the photographed page or screen. Export flattens the quadrilateral.' :
               'Drag corner handles to resize. Drag inside to reposition. Aspect presets constrain the frame.'}
            </p>
          </>}
        </Panel>
      </div>

      {/* RIGHT: preview + settings */}
      <div className="crop-side-column">
        <Panel title="Live crop preview" description={img ? `${outDims.w} × ${outDims.h}px output` : 'Upload to preview'}>
          <div className="crop-preview-stage">
            {img ? <canvas ref={previewRef} /> : <div className="empty-state">Preview will appear here.</div>}
          </div>
          <button className="button button-ghost button-small full" onClick={() => void copyDims()} disabled={!img}><Copy size={13} /> Copy dimensions</button>
        </Panel>

        <Panel title="Presets">
          <div className="crop-social-grid">
            {SOCIAL_PRESETS.map((p) => (
              <button key={p.name} onClick={() => applySocialPreset(p)} className="crop-social-preset">
                <strong>{p.name}</strong><small>{p.width} × {p.height}</small>
              </button>
            ))}
          </div>
        </Panel>

        <Panel title="Custom">
          <Field label="Aspect ratio">
            <Select value={ratio} onChange={(e) => {
              const v = e.target.value;
              setRatio(v);
              if (img && (mode === 'rect')) {
                const r = ratios[v];
                if (r[0] && r[1]) {
                  const a = r[0] / r[1];
                  let w = rect.w, h = rect.h;
                  if (w / h > a) w = h * a; else h = w / a;
                  setRect({ ...rect, x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h });
                  setHeight(Math.round(width * r[1] / r[0]));
                }
              }
            }}>
              {Object.keys(ratios).map((k) => <option key={k}>{k}</option>)}
            </Select>
            {mode === 'perspective' && <small className="helper-text" style={{ margin: 0 }}>Aspect lock is not applicable in perspective mode.</small>}
          </Field>
          <div className="two-fields">
            <Field label="Output width"><TextInput type="number" min="1" value={width} onChange={(e) => setWidth(+e.target.value)} /></Field>
            <Field label="Output height"><TextInput type="number" min="1" value={height} onChange={(e) => setHeight(+e.target.value)} /></Field>
          </div>
          <button className="button button-secondary full" onClick={() => img && resetRect(img)} disabled={!img}><RotateCcw size={15} /> Reset crop frame</button>
        </Panel>

        <Panel title="Save preset">
          <Field label="Preset name"><TextInput value={newPresetName} onChange={(e) => setNewPresetName(e.target.value)} placeholder="e.g. My hero banner" /></Field>
          <button className="button button-primary button-small full" onClick={savePreset} disabled={!newPresetName.trim()}><Save size={13} /> Save this combination</button>
          {savedPresets.length > 0 && <div className="crop-saved-list">
            {savedPresets.map((p) => (
              <div key={p.id} className="crop-saved-row">
                <button onClick={() => applySavedPreset(p)}><Star size={12} /> {p.name}<small>{p.width} × {p.height}</small></button>
                <button className="mini-icon" title="Delete preset" onClick={() => deleteSavedPreset(p.id)}>×</button>
              </div>
            ))}
          </div>}
        </Panel>
       <Panel title="Selection">
          {img ? <>
            <div className="stat-line"><span>Original</span><strong>{img.width} × {img.height}px</strong></div>
            <div className="stat-line"><span>{mode === 'polygon' || mode === 'freehand' ? 'Points' : mode === 'perspective' ? 'Quad' : 'Crop'}</span><strong>{mode === 'polygon' || mode === 'freehand' ? `${points.length} pts${pathClosed ? ' · closed' : ' · open'}` : mode === 'perspective' ? `${points.length}/4 corners` : `${Math.round(rect.w)} × ${Math.round(rect.h)}`}</strong></div>
            <div className="stat-line"><span>Output</span><strong>{outDims.w} × {outDims.h}px</strong></div>
            {mode === 'rect' && <>
              <div className="two-fields">
                <Field label="X"><TextInput type="number" min="0" max={img.width - rect.w} value={Math.round(rect.x)} onChange={(e) => setRect({ ...rect, x: Math.max(0, Math.min(img.width - rect.w, +e.target.value || 0)) })} /></Field>
                <Field label="Y"><TextInput type="number" min="0" max={img.height - rect.h} value={Math.round(rect.y)} onChange={(e) => setRect({ ...rect, y: Math.max(0, Math.min(img.height - rect.h, +e.target.value || 0)) })} /></Field>
              </div>
              <div className="two-fields">
                <Field label="W"><TextInput type="number" min="20" max={img.width} value={Math.round(rect.w)} onChange={(e) => setRect({ ...rect, w: Math.max(20, Math.min(img.width - rect.x, +e.target.value || 20)) })} /></Field>
                <Field label="H"><TextInput type="number" min="20" max={img.height} value={Math.round(rect.h)} onChange={(e) => setRect({ ...rect, h: Math.max(20, Math.min(img.height - rect.y, +e.target.value || 20)) })} /></Field>
              </div>
            </>}
          </> : <p className="helper-text">Upload an image to begin.</p>}
        </Panel>
      </div>
    </div>
  </StudioFrame>;
  }
