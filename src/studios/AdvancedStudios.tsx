import { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Download, FileImage, Plus, Trash2, Play, Pause, ChevronUp, ChevronDown,
  Copy, RotateCcw, Brush, Eraser, Pipette, Eye, ZoomIn, ZoomOut, X,
  Maximize2, StickyNote, ArrowLeftRight, SplitSquareHorizontal,
} from 'lucide-react';
import StudioFrame, { Panel, UploadBox } from '../components/StudioFrame';
import { Field, TextInput, Select } from '../components/Field';
import { blobToDataUrl, canvasBlob, db, downloadBlob, fileToImage, readFileAsDataURL } from '../lib/storage';

/* =====================================================================
   SPRITE STUDIO
   ===================================================================== */

type Frame = {
  id: string;
  file: File;
  url: string;
  name: string;
  duration: number;
  assetId?: string;
  note?: string;
};
type OnionMode = 'none' | 'prev' | 'next' | 'both';
type LoopMode = 'loop' | 'once';
type ZoomMode = 'fit' | 0.5 | 1 | 2;
type TimelineZoom = 0.25 | 0.5 | 1;

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const FPS_PRESETS = [6, 12, 24, 30, 60];
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|heic|heif|avif)$/i;
const isImageFile = (file: File) => file.type.startsWith('image/') || (!file.type && IMAGE_EXT.test(file.name));

export function SpriteStudio({ onBack, onSave, initialData }: { onBack: () => void; onSave: (name: string, data: string) => void; initialData?: string }) {
  const restored = (() => { try { return initialData ? JSON.parse(initialData) : null; } catch { return null; } })();

  const [frames, setFrames] = useState<Frame[]>([]);
  const [history, setHistory] = useState<Frame[][]>([]);
  const [future, setFuture] = useState<Frame[][]>([]);
  const [columns, setColumns] = useState<number>(restored?.columns || 4);
  const [fps, setFps] = useState<number>(restored?.fps || 8);
  const [selected, setSelected] = useState<number>(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const [onionMode, setOnionMode] = useState<OnionMode>(restored?.onionMode || 'none');
  const [onionDepth, setOnionDepth] = useState<number>(restored?.onionDepth || 1);
  const [loopMode, setLoopMode] = useState<LoopMode>(restored?.loopMode || 'loop');
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit');
  const [timelineZoom, setTimelineZoom] = useState<TimelineZoom>(1);
  const [sheetPreview, setSheetPreview] = useState('');
  const [sheetModal, setSheetModal] = useState(false);
  const [dragFrameIdx, setDragFrameIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [containerW, setContainerW] = useState(600);

  const frameUrls = useRef<string[]>([]);
  const sheetUrl = useRef('');
  const containerRef = useRef<HTMLDivElement>(null);

  const current = frames[selected];

  const clearSheetPreview = () => {
    if (sheetUrl.current) { URL.revokeObjectURL(sheetUrl.current); sheetUrl.current = ''; }
    setSheetPreview('');
  };

  const commit = (next: Frame[]) => { setHistory((h) => [...h.slice(-39), frames]); setFuture([]); setFrames(next); };
  const undo = () => { if (!history.length) return; setFuture((f) => [...f.slice(-39), frames]); setFrames(history[history.length - 1]); setHistory((h) => h.slice(0, -1)); };
  const redo = () => { if (!future.length) return; setHistory((h) => [...h.slice(-39), frames]); setFrames(future[future.length - 1]); setFuture((f) => f.slice(0, -1)); };

  const totalMs = useMemo(() => frames.reduce((s, f) => s + f.duration, 0), [frames]);

  useEffect(() => {
    if (!Array.isArray(restored?.frames)) return;
    let cancelled = false;
    void Promise.all(restored.frames.map(async (item: any) => {
      const linked = item.assetId ? await db.assets.get(item.assetId) : undefined;
      const blob = linked?.blob || await (await fetch(item.data)).blob();
      const file = new File([blob], linked?.name || item.name || 'frame.png', { type: blob.type || 'image/png' });
      const url = URL.createObjectURL(file);
      frameUrls.current.push(url);
      return { id: item.id || uid(), file, url, name: linked?.name || item.name || file.name, duration: item.duration || 125, assetId: item.assetId, note: item.note };
    })).then((rows) => { if (!cancelled) setFrames(rows); else rows.forEach((row) => URL.revokeObjectURL(row.url)); });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line

  useEffect(() => {
    if (frames.length === 0) { if (selected !== 0) setSelected(0); return; }
    if (selected >= frames.length) setSelected(frames.length - 1);
  }, [frames.length, selected]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setContainerW(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!playing || !frames.length) return;
    const dur = frames[selected]?.duration || Math.round(1000 / fps);
    const timer = window.setTimeout(() => {
      const last = selected === frames.length - 1;
      if (loopMode === 'once' && last) { setPlaying(false); return; }
      setSelected((i) => (i + 1) % frames.length);
    }, dur);
    return () => window.clearTimeout(timer);
  }, [playing, selected, frames, fps, loopMode]);

  useEffect(() => () => {
    frameUrls.current.forEach((url) => URL.revokeObjectURL(url));
    if (sheetUrl.current) URL.revokeObjectURL(sheetUrl.current);
  }, []);

  const save = async () => {
    const savedFrames = await Promise.all(frames.map(async (frame) => ({
      id: frame.id, name: frame.name, duration: frame.duration, assetId: frame.assetId, note: frame.note,
      data: await readFileAsDataURL(frame.file),
    })));
    onSave('Sprite animation', JSON.stringify({ frames: savedFrames, columns, fps, onionMode, onionDepth, loopMode, version: 2 }));
  };

  const add = (list: FileList) => {
    const incoming = Array.from(list).filter(isImageFile);
    const mapped = incoming.map((file) => {
      const url = URL.createObjectURL(file);
      frameUrls.current.push(url);
      return { id: uid(), file, url, name: file.name, duration: Math.round(1000 / fps) };
    });
    commit([...frames, ...mapped]);
    clearSheetPreview();
  };

  useEffect(() => {
    const onAsset = (event: Event) => {
      const detail = (event as CustomEvent<{ data: string; name: string; type: string; assetId?: string }>).detail;
      if (!detail?.data) return;
      void (async () => {
        const blob = await (await fetch(detail.data)).blob();
        const file = new File([blob], detail.name || 'library-frame.png', { type: blob.type || detail.type || 'image/png' });
        const url = URL.createObjectURL(file);
        frameUrls.current.push(url);
        commit([...frames, { id: uid(), file, url, name: file.name, duration: Math.round(1000 / fps), assetId: detail.assetId }]);
        clearSheetPreview();
      })();
    };
    window.addEventListener('picses:asset-picked', onAsset);
    return () => window.removeEventListener('picses:asset-picked', onAsset);
  }, [frames, fps]); // eslint-disable-line

  const remove = (id: string) => {
    const at = frames.findIndex((f) => f.id === id);
    if (at < 0) return;
    URL.revokeObjectURL(frames[at].url);
    const next = frames.filter((f) => f.id !== id);
    commit(next);
    setSelectedIds((ids) => ids.filter((x) => x !== id));
    setSelected(Math.max(0, Math.min(selected, next.length - 1)));
    clearSheetPreview();
  };
  const removeSelected = () => {
    if (!selectedIds.length) return;
    const ids = new Set(selectedIds);
    frames.forEach((f) => { if (ids.has(f.id)) URL.revokeObjectURL(f.url); });
    const next = frames.filter((f) => !ids.has(f.id));
    commit(next);
    setSelectedIds([]);
    setSelected(Math.max(0, Math.min(selected, next.length - 1)));
    clearSheetPreview();
  };
  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= frames.length) return;
    const next = [...frames];
    [next[index], next[target]] = [next[target], next[index]];
    commit(next);
    setSelected(target);
    clearSheetPreview();
  };
  const moveSelected = (direction: -1 | 1) => {
    if (!selectedIds.length) return;
    const ids = new Set(selectedIds);
    const indices = frames.map((f, i) => ids.has(f.id) ? i : -1).filter((i) => i >= 0);
    const target = [...frames];
    if (direction < 0) {
      for (const i of indices) { if (i === 0 || ids.has(frames[i - 1].id)) continue; [target[i - 1], target[i]] = [target[i], target[i - 1]]; }
    } else {
      for (let k = indices.length - 1; k >= 0; k--) {
        const i = indices[k];
        if (i === frames.length - 1 || ids.has(frames[i + 1].id)) continue;
        [target[i + 1], target[i]] = [target[i], target[i + 1]];
      }
    }
    commit(target);
  };
  const duplicate = (index: number) => {
    const source = frames[index]; if (!source) return;
    const url = URL.createObjectURL(source.file);
    frameUrls.current.push(url);
    const copy: Frame = { ...source, id: uid(), url, name: `${source.name} copy`, note: source.note };
    const next = [...frames.slice(0, index + 1), copy, ...frames.slice(index + 1)];
    commit(next);
    setSelected(index + 1);
    clearSheetPreview();
  };
  const duplicateN = (index: number, count: number) => {
    const source = frames[index]; if (!source || count < 1) return;
    const copies: Frame[] = [];
    for (let i = 0; i < count; i++) {
      const url = URL.createObjectURL(source.file);
      frameUrls.current.push(url);
      copies.push({ ...source, id: uid(), url, name: `${source.name} hold ${i + 1}` });
    }
    const next = [...frames.slice(0, index + 1), ...copies, ...frames.slice(index + 1)];
    commit(next);
    setSelected(index + 1);
    clearSheetPreview();
  };
  const reorderDrag = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= frames.length || to >= frames.length) return;
    const next = [...frames];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    commit(next);
    setSelected(to);
    clearSheetPreview();
  };

  const setAllDurations = (ms: number) => {
    const clamped = Math.max(16, Math.min(10000, Math.round(ms)));
    commit(frames.map((f) => ({ ...f, duration: clamped })));
  };
  const multiplyDurations = (factor: number) => commit(frames.map((f) => ({ ...f, duration: Math.max(16, Math.min(10000, Math.round(f.duration * factor))) })));

  const changeFps = (value: number) => {
    const clamped = Math.max(1, Math.min(60, value));
    if (Math.abs(clamped - fps) > 0.01) {
      const shouldRebalance = confirm(`Change FPS to ${clamped} and rebalance all frame durations to ${Math.round(1000 / clamped)}ms each?`);
      setFps(clamped);
      if (shouldRebalance) setAllDurations(1000 / clamped);
    }
  };

  const effectiveZoom = useMemo(() => {
    if (!current) return 1;
    const baseW = Math.min(600, containerW - 24);
    const baseH = 420;
    if (zoomMode === 'fit') return Math.min(baseW / Math.max(1, baseW), baseH / Math.max(1, baseH), 1);
    return zoomMode;
  }, [current, containerW, zoomMode]);

  const generate = async () => {
    if (!frames.length) return;
    const images = await Promise.all(frames.map((frame) => fileToImage(frame.file)));
    const cellWidth = Math.max(...images.map((image) => image.width));
    const cellHeight = Math.max(...images.map((image) => image.height));
    const rows = Math.ceil(images.length / columns);
    if (cellWidth * columns * cellHeight * rows > 80_000_000) { alert('This sprite sheet would exceed the safe 80-megapixel canvas limit. Reduce frame size or column count.'); return; }
    const canvas = document.createElement('canvas'); canvas.width = cellWidth * columns; canvas.height = cellHeight * rows;
    const context = canvas.getContext('2d'); if (!context) return;
    images.forEach((image, index) => {
      const scale = Math.min(cellWidth / image.width, cellHeight / image.height);
      const width = image.width * scale, height = image.height * scale;
      context.drawImage(image, (index % columns) * cellWidth + (cellWidth - width) / 2, Math.floor(index / columns) * cellHeight + (cellHeight - height) / 2, width, height);
    });
    const blob = await canvasBlob(canvas);
    clearSheetPreview(); const url = URL.createObjectURL(blob); sheetUrl.current = url; setSheetPreview(url);
    const zip = new JSZip(); zip.file('sprite.png', blob);
    const totalDuration = frames.reduce((sum, frame) => sum + frame.duration, 0);
    let elapsed = 0;
    const cssFrames = frames.map((frame, index) => {
      const start = (elapsed / totalDuration) * 100; elapsed += frame.duration; const end = (elapsed / totalDuration) * 100;
      const position = `${-(index % columns) * cellWidth}px ${-Math.floor(index / columns) * cellHeight}px`;
      return `${start.toFixed(3)}%, ${end.toFixed(3)}% { background-position: ${position}; }`;
    }).join('\n');
    const iteration = loopMode === 'once' ? '1' : 'infinite';
    zip.file('animation.css', `.sprite { width:${cellWidth}px; height:${cellHeight}px; background-image:url(sprite.png); animation: play ${totalDuration}ms steps(1) ${iteration}; }\n@keyframes play { ${cssFrames} }`);
    zip.file('frames.json', JSON.stringify({ frameWidth: cellWidth, frameHeight: cellHeight, columns, rows, frameCount: frames.length, fps, loopMode, frames: frames.map((frame, index) => ({ index, file: frame.name, durationMs: frame.duration, note: frame.note })) }, null, 2));
    downloadBlob(await zip.generateAsync({ type: 'blob' }), 'picses-sprite-package.zip');
  };

  useEffect(() => {
    const handler = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const meta = ev.ctrlKey || ev.metaKey;
      if (meta && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); setSelected((i) => Math.max(0, i - 1)); }
      if (ev.key === 'ArrowRight') { ev.preventDefault(); setSelected((i) => Math.min(frames.length - 1, i + 1)); }
      if (ev.key === ' ') { ev.preventDefault(); setPlaying((p) => !p); }
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && selectedIds.length) { ev.preventDefault(); removeSelected(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }); // eslint-disable-line

  const toggleFrameSelection = (id: string, shift: boolean) => {
    if (shift) setSelectedIds((ids) => ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
    else setSelectedIds([id]);
  };

  const onionFrames = useMemo(() => {
    if (onionMode === 'none' || !frames.length) return { prev: [] as { url: string; opacity: number }[], next: [] as { url: string; opacity: number }[] };
    const prev: { url: string; opacity: number }[] = [];
    const next: { url: string; opacity: number }[] = [];
    if (onionMode === 'prev' || onionMode === 'both') {
      for (let d = 1; d <= onionDepth; d++) {
        const idx = (selected - d + frames.length) % frames.length;
        if (idx === selected) break;
        prev.push({ url: frames[idx].url, opacity: 0.30 / d });
      }
    }
    if (onionMode === 'next' || onionMode === 'both') {
      for (let d = 1; d <= onionDepth; d++) {
        const idx = (selected + d) % frames.length;
        if (idx === selected) break;
        next.push({ url: frames[idx].url, opacity: 0.25 / d });
      }
    }
    return { prev, next };
  }, [onionMode, onionDepth, selected, frames]);

  const thumbSize = Math.round(126 * timelineZoom);

  return <StudioFrame id="sprite" title="Sprite & Animation Studio" subtitle="Arrange frames, scrub playback, tune per-frame timing, and generate a sprite package." onBack={onBack} onSave={save} actions={<>
    <button className="button button-ghost button-small" disabled={!history.length} onClick={undo} title="Undo (Ctrl+Z)"><RotateCcw size={14}/> Undo</button>
    <button className="button button-primary button-small" disabled={!frames.length} onClick={generate}><Download size={15}/> Generate sprite package</button>
  </>}>
    <div className="sprite-workspace">
      <div className="sprite-preview-panel">
        <div className="sprite-preview-head">
          <div><span className="eyebrow">ANIMATION PREVIEW</span><strong>{current?.name || 'Add frames to begin'}</strong></div>
          <div className="sprite-playback">
            <button className="button button-secondary button-small" disabled={!frames.length} onClick={() => setSelected((i) => Math.max(0, i - 1))} aria-label="Previous frame">‹</button>
            <button className="button button-primary button-small" disabled={!frames.length} onClick={() => setPlaying((v) => !v)}>{playing ? <Pause size={15}/> : <Play size={15}/>} {playing ? 'Pause' : 'Play'}</button>
            <button className="button button-secondary button-small" disabled={!frames.length} onClick={() => setSelected((i) => (i + 1) % frames.length)} aria-label="Next frame">›</button>
          </div>
        </div>

        <div className="sprite-preview-toolbar">
          <div className="sprite-zoom-group">
            <button className={zoomMode === 'fit' ? 'active' : ''} onClick={() => setZoomMode('fit')} title="Fit"><Maximize2 size={14}/></button>
            <button className={zoomMode === 0.5 ? 'active' : ''} onClick={() => setZoomMode(0.5)}><ZoomOut size={14}/></button>
            <button className={zoomMode === 1 ? 'active' : ''} onClick={() => setZoomMode(1)}>100%</button>
            <button className={zoomMode === 2 ? 'active' : ''} onClick={() => setZoomMode(2)}><ZoomIn size={14}/></button>
          </div>
          <div className="sprite-onion-group">
            <span className="sprite-group-label">Onion</span>
            <select className="input input-compact" value={onionMode} onChange={(e) => setOnionMode(e.target.value as OnionMode)}>
              <option value="none">Off</option><option value="prev">Prev</option><option value="next">Next</option><option value="both">Both</option>
            </select>
            {onionMode !== 'none' && <select className="input input-compact" value={onionDepth} onChange={(e) => setOnionDepth(+e.target.value)}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} deep</option>)}
            </select>}
          </div>
        </div>

          <div ref={containerRef} className="sprite-preview-stage">
          {current ? <>
            {onionFrames.prev.map((f, i) => <img key={`p${i}`} className="sprite-onion previous" src={f.url} alt="" style={{ opacity: f.opacity, transform: `translateX(${-(i + 1) * 9}px)` }} draggable={false} />)}
            {onionFrames.next.map((f, i) => <img key={`n${i}`} className="sprite-onion next" src={f.url} alt="" style={{ opacity: f.opacity, transform: `translateX(${(i + 1) * 9}px)` }} draggable={false} />)}
            <img className="sprite-current-frame" src={current.url} alt={`Frame ${selected + 1}`} draggable={false} style={{ maxWidth: `${effectiveZoom * 100}%`, maxHeight: `${420 * effectiveZoom}px` }} />
          </> : <div className="empty-state"><FileImage size={28}/><strong>Your animation will appear here</strong><span>Upload a sequence of frames to preview motion.</span></div>}
        </div>

        {frames.length > 1 && <div className="sprite-scrubber">
          <span className="sprite-scrubber-label">Scrub</span>
          <input type="range" className="range" min="0" max={frames.length - 1} step="1" value={selected} onChange={(e) => { setSelected(+e.target.value); setPlaying(false); }} />
          <span className="sprite-scrubber-value">{selected + 1} / {frames.length} · {current?.duration || 0}ms</span>
        </div>}

        <div className="sprite-preview-foot">
          <span>Frame {frames.length ? selected + 1 : 0} of {frames.length}</span>
          <span>{current ? `${current.duration} ms` : '—'}</span>
        </div>

        {frames.length > 0 && <div className="sprite-summary">
          <strong>{frames.length} frames</strong><span>·</span>
          <strong>{(totalMs / 1000).toFixed(2)}s total</strong><span>·</span>
          <strong>{fps}fps</strong><span>·</span>
          <strong>{loopMode === 'loop' ? 'Loops' : 'Plays once'}</strong>
        </div>}
      </div>

      <div className="sprite-settings-row">
        <div className="sprite-settings-card">
          <Field label="Playback rate (FPS)">
            <TextInput type="number" min="1" max="60" value={fps} onChange={(e) => changeFps(+e.target.value || 1)} />
            <div className="sprite-fps-picks">{FPS_PRESETS.map((f) => <button key={f} className={fps === f ? 'active' : ''} onClick={() => changeFps(f)}>{f}</button>)}</div>
          </Field>
        </div>
        <div className="sprite-settings-card">
          <Field label="Sprite sheet columns"><TextInput type="number" min="1" max="16" value={columns} onChange={(e) => { setColumns(Math.max(1, Math.min(16, +e.target.value || 1))); clearSheetPreview(); }} /></Field>
          <Field label="Loop behaviour">
            <select className="input input-compact" value={loopMode} onChange={(e) => setLoopMode(e.target.value as LoopMode)}>
              <option value="loop">Loop forever</option><option value="once">Play once</option>
            </select>
          </Field>
        </div>
        <div className="sprite-settings-card">
          <Field label="Bulk timing">
            <div className="sprite-bulk-buttons">
              <button className="button button-ghost button-small" onClick={() => setAllDurations(Math.round(1000 / fps))}>Match FPS</button>
              <button className="button button-ghost button-small" onClick={() => multiplyDurations(2)}>×2</button>
              <button className="button button-ghost button-small" onClick={() => multiplyDurations(0.5)}>×0.5</button>
              <button className="button button-ghost button-small" onClick={() => { const v = prompt('Set all frame durations to (ms):', String(Math.round(1000 / fps))); if (v !== null) setAllDurations(+v); }}>Set all…</button>
            </div>
          </Field>
        </div>
      </div>

      {current && <div className="sprite-frame-extras">
        <Field label="Selected frame duration (ms)">
          <TextInput type="number" min="16" max="10000" value={current.duration} onChange={(e) => {
            const dur = Math.max(16, Math.min(10000, +e.target.value || 16));
            setFrames((old) => old.map((f, i) => (i === selected ? { ...f, duration: dur } : f)));
          }} />
        </Field>
        <Field label="Note">
          <TextInput value={current.note || ''} onChange={(e) => { const note = e.target.value; setFrames((old) => old.map((f, i) => (i === selected ? { ...f, note } : f))); }} placeholder="e.g. hold on logo" />
        </Field>
        <div className="sprite-frame-extras-actions">
          <button className="button button-ghost button-small" onClick={() => duplicate(selected)}><Copy size={13}/> Duplicate</button>
          <button className="button button-ghost button-small" onClick={() => { const n = prompt('Duplicate this frame how many times?', '5'); if (n) duplicateN(selected, Math.max(1, Math.min(60, +n))); }}><Plus size={13}/> Duplicate N…</button>
        </div>
      </div>}

      <section className="sprite-timeline">
        <div className="sprite-section-head">
          <div><span className="eyebrow">FRAME TIMELINE</span><strong>{frames.length} frames · drag to reorder</strong></div>
          <div className="sprite-timeline-tools">
            <div className="sprite-zoom-group">
              <button className={timelineZoom === 0.25 ? 'active' : ''} onClick={() => setTimelineZoom(0.25)}>25%</button>
              <button className={timelineZoom === 0.5 ? 'active' : ''} onClick={() => setTimelineZoom(0.5)}>50%</button>
              <button className={timelineZoom === 1 ? 'active' : ''} onClick={() => setTimelineZoom(1)}>100%</button>
            </div>
            <UploadBox onFiles={add} multiple label="Add frames" hint="Choose images in playback order" />
          </div>
        </div>
        {selectedIds.length > 1 && <div className="sprite-bulk-bar">
          <span>{selectedIds.length} selected</span>
          <button onClick={() => moveSelected(-1)}>← Move left</button>
          <button onClick={() => moveSelected(1)}>Move right →</button>
          <button onClick={removeSelected} className="danger">Delete</button>
          <button onClick={() => setSelectedIds([])}>Clear</button>
        </div>}
        {frames.length ? <div className="sprite-frame-strip">
          {frames.map((frame, index) => {
            const isSelected = selected === index;
            const isChecked = selectedIds.includes(frame.id);
            return <article key={frame.id}
              className={`sprite-frame-card ${isSelected ? 'selected' : ''} ${isChecked ? 'checked' : ''} ${dragOverIdx === index ? 'drag-over' : ''}`}
              style={{ flexBasis: thumbSize }} draggable
              onDragStart={() => setDragFrameIdx(index)}
              onDragOver={(e) => { e.preventDefault(); setDragOverIdx(index); }}
              onDragLeave={() => setDragOverIdx((cur) => (cur === index ? null : cur))}
              onDrop={() => { if (dragFrameIdx !== null) reorderDrag(dragFrameIdx, index); setDragFrameIdx(null); setDragOverIdx(null); }}
              onDragEnd={() => { setDragFrameIdx(null); setDragOverIdx(null); }}>
              <button className="sprite-frame-select" onClick={(e) => { setSelected(index); setPlaying(false); toggleFrameSelection(frame.id, e.shiftKey || e.ctrlKey || e.metaKey); }}>
                <img src={frame.url} alt="" draggable={false} style={{ height: Math.round(82 * timelineZoom) }} />
                <span>{String(index + 1).padStart(2, '0')}</span>
                <em className="sprite-frame-duration">{frame.duration}ms</em>
                {frame.note && <i className="sprite-frame-note" title={frame.note}><StickyNote size={10}/></i>}
              </button>
              <small title={frame.name}>{frame.name}</small>
              <div className="sprite-frame-actions">
                <button onClick={() => move(index, -1)} disabled={index === 0} title="Move earlier"><ChevronUp size={14}/></button>
                <button onClick={() => move(index, 1)} disabled={index === frames.length - 1} title="Move later"><ChevronDown size={14}/></button>
                <button onClick={() => duplicate(index)} title="Duplicate frame"><Copy size={14}/></button>
                <button onClick={() => remove(frame.id)} title="Delete frame"><Trash2 size={14}/></button>
              </div>
            </article>;
          })}
        </div> : <div className="sprite-empty-timeline">Upload image frames to create a timeline. You can reorder, duplicate, remove and set the duration of each frame.</div>}
      </section>

      {sheetPreview && <Panel title="Generated sprite sheet" description="Click to open fullscreen. The ZIP contains the sheet, CSS playback rules and per-frame JSON metadata.">
        <button className="sprite-sheet-button" onClick={() => setSheetModal(true)}>
          <img className="wide-preview" src={sheetPreview} alt="Generated sprite sheet" />
          <span className="sprite-sheet-hint"><Maximize2 size={14}/> Open fullscreen</span>
        </button>
      </Panel>}
    </div>
            {sheetModal && <div className="sprite-sheet-modal" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setSheetModal(false); }}>
      <button className="sprite-sheet-close" onClick={() => setSheetModal(false)} aria-label="Close"><X size={20}/></button>
      <img src={sheetPreview} alt="Sprite sheet fullscreen" />
    </div>}
  </StudioFrame>;
}

/* =====================================================================
   BACKGROUND STUDIO
   ===================================================================== */

type BgTool = 'remove' | 'restore' | 'key';
type ExportSize = 'source' | 'square' | 'story' | 'landscape';
type BeforeAfter = 'off' | 'before' | 'after';

const EXPORT_SIZES: Record<ExportSize, { label: string; ratio: [number, number] | null }> = {
  source: { label: 'Source dimensions', ratio: null },
  square: { label: 'Square · 1:1', ratio: [1, 1] },
  story: { label: 'Story · 9:16', ratio: [9, 16] },
  landscape: { label: 'Landscape 16:9', ratio: [16, 9] },
};

export function BackgroundStudio({ onBack, onSave, initialData }: { onBack: () => void; onSave: (name: string, data: string) => void; initialData?: string }) {
  const restored = (() => { try { return initialData ? JSON.parse(initialData) : null; } catch { return null; } })();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const originalRef = useRef<ImageData | null>(null);
  const maskRef = useRef<Uint8Array | null>(null);
  const keyDistRef = useRef<Float32Array | null>(null);
  const drawing = useRef(false);
  const maskHistory = useRef<Uint8Array[]>([]);
  const maskFuture = useRef<Uint8Array[]>([]);
  const [historyDepth, setHistoryDepth] = useState(0);
  const [futureDepth, setFutureDepth] = useState(0);

  const [sourceName, setSourceName] = useState(restored?.sourceName || '');
  const [sourceAssetId, setSourceAssetId] = useState<string | undefined>(restored?.sourceAssetId);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [tool, setTool] = useState<BgTool>(restored?.tool || 'key');
  const [brush, setBrush] = useState(restored?.brush || 36);
  const [feather, setFeather] = useState(restored?.feather || 0);
  const [key, setKey] = useState(restored?.key || '#ffffff');
  const [tolerance, setTolerance] = useState(restored?.tolerance ?? 42);
  const [background, setBackground] = useState<'transparent' | 'solid'>(restored?.background || 'transparent');
  const [backgroundColor, setBackgroundColor] = useState(restored?.backgroundColor || '#ffffff');
  const [ready, setReady] = useState(false);
  const [exportSize, setExportSize] = useState<ExportSize>(restored?.exportSize || 'source');
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>(restored?.fitMode || 'contain');
  const [zoomMode, setZoomMode] = useState<'fit' | 0.5 | 1 | 2>('fit');
  const [beforeAfter, setBeforeAfter] = useState<BeforeAfter>('off');
  const [maskFeather, setMaskFeather] = useState(restored?.maskFeather || 0);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);

  /* restore mask from saved project */
  useEffect(() => {
    if (!restored?.sourceData || restored?.sourceAssetId) return;
    const image = new Image();
    image.onload = () => {
      const c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
      const ctx = c.getContext('2d'); if (!ctx) return;
      ctx.drawImage(image, 0, 0);
      originalRef.current = ctx.getImageData(0, 0, image.width, image.height);
      if (restored.mask) {
        const binary = atob(restored.mask);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        maskRef.current = bytes.length === image.width * image.height ? bytes : new Uint8Array(image.width * image.height).fill(255);
      } else {
        maskRef.current = new Uint8Array(image.width * image.height).fill(255);
      }
      setDimensions({ width: image.width, height: image.height });
      setReady(true);
    };
    image.src = restored.sourceData;
  }, []); // eslint-disable-line

  const save = () => {
    const original = originalRef.current;
    if (!original) { onSave('Background project', JSON.stringify({ sourceName, tool, brush, feather, key, tolerance, background, backgroundColor, exportSize, fitMode, maskFeather })); return; }
    const c = document.createElement('canvas');
    c.width = original.width; c.height = original.height;
    c.getContext('2d')!.putImageData(original, 0, 0);
    const mask = maskRef.current || new Uint8Array(original.width * original.height).fill(255);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < mask.length; i += chunk) binary += String.fromCharCode(...mask.subarray(i, i + chunk));
    onSave(sourceName || 'Background project', JSON.stringify({ sourceName, sourceData: c.toDataURL('image/png'), sourceAssetId, mask: btoa(binary), tool, brush, feather, key, tolerance, background, backgroundColor, exportSize, fitMode, maskFeather, version: 2 }));
  };

  /* ---- render (respects beforeAfter and maskFeather) ---- */
  const render = () => {
    const canvas = canvasRef.current, original = originalRef.current, mask = maskRef.current;
    if (!canvas || !original || !mask) return;
    const context = canvas.getContext('2d'); if (!context) return;
    if (beforeAfter === 'before') {
      context.clearRect(0, 0, canvas.width, canvas.height);
      const tmp = document.createElement('canvas');
      tmp.width = original.width; tmp.height = original.height;
      tmp.getContext('2d')!.putImageData(original, 0, 0);
      context.drawImage(tmp, 0, 0);
      return;
    }
    const output = new ImageData(new Uint8ClampedArray(original.data), original.width, original.height);
    if (maskFeather > 0) {
      // soft-blur the mask using a temporary alpha-only canvas
      const m = document.createElement('canvas');
      m.width = original.width; m.height = original.height;
      const mctx = m.getContext('2d')!;
      const mdata = mctx.createImageData(original.width, original.height);
      for (let i = 0; i < mask.length; i++) { mdata.data[i * 4] = mask[i]; mdata.data[i * 4 + 3] = 255; }
      mctx.putImageData(mdata, 0, 0);
      const blur = document.createElement('canvas');
      blur.width = m.width; blur.height = m.height;
      const bctx = blur.getContext('2d')!;
      bctx.filter = `blur(${maskFeather}px)`;
      bctx.drawImage(m, 0, 0);
      const softened = bctx.getImageData(0, 0, m.width, m.height).data;
      for (let i = 0; i < mask.length; i++) output.data[i * 4 + 3] = Math.round(output.data[i * 4 + 3] * (softened[i * 4] / 255));
    } else {
      for (let i = 0; i < mask.length; i++) output.data[i * 4 + 3] = Math.round(output.data[i * 4 + 3] * mask[i] / 255);
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (background === 'solid') { context.fillStyle = backgroundColor; context.fillRect(0, 0, canvas.width, canvas.height); }
    const layer = document.createElement('canvas'); layer.width = original.width; layer.height = original.height;
    layer.getContext('2d')!.putImageData(output, 0, 0);
    context.drawImage(layer, 0, 0);
  };

  useEffect(() => {
    if (ready && canvasRef.current) { canvasRef.current.width = dimensions.width; canvasRef.current.height = dimensions.height; }
    render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, dimensions.width, dimensions.height, background, backgroundColor, beforeAfter, maskFeather]);

  /* ---- live preview ---- */
  useEffect(() => {
    if (!ready || !previewRef.current || !originalRef.current || !maskRef.current) return;
    const c = previewRef.current;
    const ctx = c.getContext('2d'); if (!ctx) return;
    const original = originalRef.current;
    const outW = 240;
    const outH = Math.round(outW * original.height / original.width);
    c.width = outW; c.height = outH;
    ctx.clearRect(0, 0, outW, outH);
    if (background === 'solid') { ctx.fillStyle = backgroundColor; ctx.fillRect(0, 0, outW, outH); }
    const tmp = document.createElement('canvas'); tmp.width = original.width; tmp.height = original.height;
    const tctx = tmp.getContext('2d')!;
    const data = new ImageData(new Uint8ClampedArray(original.data), original.width, original.height);
    for (let i = 0; i < maskRef.current.length; i++) data.data[i * 4 + 3] = Math.round(data.data[i * 4 + 3] * maskRef.current[i] / 255);
    tctx.putImageData(data, 0, 0);
    ctx.drawImage(tmp, 0, 0, outW, outH);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, maskFeather, background, backgroundColor]);

  /* ---- load image ---- */
  const loadFromFile = async (file: File, linkedAssetId?: string) => {
    setSourceAssetId(linkedAssetId);
    setBusy(true);
    const image = await fileToImage(file);
    if (image.width * image.height > 12_000_000) { alert('This image exceeds the 12-megapixel budget. Resize it first.'); setBusy(false); return; }
    const source = document.createElement('canvas'); source.width = image.width; source.height = image.height;
    const ctx = source.getContext('2d'); if (!ctx) { setBusy(false); return; }
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, image.width, image.height);
    originalRef.current = data;
    maskRef.current = new Uint8Array(image.width * image.height).fill(255);
    keyDistRef.current = null;
    maskHistory.current = []; maskFuture.current = []; setHistoryDepth(0); setFutureDepth(0);
    setDimensions({ width: image.width, height: image.height });
    setSourceName(file.name);
    setReady(true);
    const canvas = canvasRef.current;
    if (canvas) { canvas.width = image.width; canvas.height = image.height; }
    window.setTimeout(render, 0);
    setBusy(false);
  };
  const load = (files: FileList) => { const file = files[0]; if (file) void loadFromFile(file); };

  /* asset listener */
  useEffect(() => {
    const onAsset = (event: Event) => {
      const detail = (event as CustomEvent<{ data: string; name: string; assetId?: string }>).detail;
      if (!detail?.data) return;
      void (async () => {
        const blob = await (await fetch(detail.data)).blob();
        const file = new File([blob], detail.name || 'library-image.png', { type: blob.type || 'image/png' });
        await loadFromFile(file, detail.assetId);
      })();
    };
    window.addEventListener('picses:asset-picked', onAsset);
    return () => window.removeEventListener('picses:asset-picked', onAsset);
  }, []); // eslint-disable-line

  /* restore from asset id (serialised: load → mask → ready) */
  useEffect(() => {
    if (!sourceAssetId) return;
    let cancelled = false;
    void (async () => {
      const asset = await db.assets.get(sourceAssetId);
      if (!asset || cancelled) return;
      const file = new File([asset.blob], asset.name, { type: asset.type });
      await loadFromFile(file, sourceAssetId);
      if (!cancelled && restored?.mask) {
        try {
          const binary = atob(restored.mask);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const loadedImage = await fileToImage(file);
          if (bytes.length === loadedImage.width * loadedImage.height) {
            maskRef.current = bytes;
            render();
          }
        } catch {}
      }
    })();
    return () => { cancelled = true; };
  }, [sourceAssetId]); // eslint-disable-line

  /* ---- mask ops ---- */
  const pushMaskHistory = () => {
    if (!maskRef.current) return;
    maskHistory.current = [...maskHistory.current.slice(-19), new Uint8Array(maskRef.current)];
    maskFuture.current = [];
    setHistoryDepth(maskHistory.current.length); setFutureDepth(0);
  };
  const undoMask = () => {
    if (!maskRef.current || !maskHistory.current.length) return;
    maskFuture.current = [...maskFuture.current.slice(-19), new Uint8Array(maskRef.current)];
    maskRef.current = maskHistory.current.pop()!;
    setHistoryDepth(maskHistory.current.length); setFutureDepth(maskFuture.current.length);
    render();
  };
  const redoMask = () => {
    if (!maskRef.current || !maskFuture.current.length) return;
    maskHistory.current = [...maskHistory.current.slice(-19), new Uint8Array(maskRef.current)];
    maskRef.current = maskFuture.current.pop()!;
    setHistoryDepth(maskHistory.current.length); setFutureDepth(maskFuture.current.length);
    render();
  };
  const invertMask = () => {
    if (!maskRef.current) return;
    pushMaskHistory();
    const next = new Uint8Array(maskRef.current.length);
    for (let i = 0; i < next.length; i++) next[i] = 255 - maskRef.current[i];
    maskRef.current = next; render();
  };
  const resetMask = () => {
    if (!maskRef.current) return;
    pushMaskHistory();
    maskRef.current.fill(255);
    render();
  };
  const resetToOriginal = () => {
    if (!originalRef.current || !maskRef.current) return;
    pushMaskHistory();
    maskRef.current.fill(255);
    setBackground('transparent');
    render();
  };
  const softenMask = () => {
    if (!maskRef.current) return;
    pushMaskHistory();
    const w = dimensions.width, h = dimensions.height;
    const source = document.createElement('canvas'), target = document.createElement('canvas');
    source.width = target.width = w; source.height = target.height = h;
    const sx = source.getContext('2d'), tx = target.getContext('2d'); if (!sx || !tx) return;
    const pixels = sx.createImageData(w, h);
    for (let i = 0; i < maskRef.current.length; i++) { const v = maskRef.current[i]; pixels.data[i * 4] = v; pixels.data[i * 4 + 1] = v; pixels.data[i * 4 + 2] = v; pixels.data[i * 4 + 3] = 255; }
    sx.putImageData(pixels, 0, 0);
    tx.filter = 'blur(1.4px)'; tx.drawImage(source, 0, 0);
    const softened = tx.getImageData(0, 0, w, h).data;
    const next = new Uint8Array(maskRef.current.length);
    for (let i = 0; i < next.length; i++) next[i] = softened[i * 4];
    maskRef.current = next; render();
  };

  /* ---- apply key with cached distances ---- */
  const applyKey = () => {
    const original = originalRef.current; if (!original || !maskRef.current) return;
    pushMaskHistory();
    const rgb = [parseInt(key.slice(1, 3), 16), parseInt(key.slice(3, 5), 16), parseInt(key.slice(5, 7), 16)];
    if (!keyDistRef.current || keyDistRef.current.length !== maskRef.current.length) {
      const cache = new Float32Array(maskRef.current.length);
      for (let i = 0; i < cache.length; i++) {
        const o = i * 4;
        cache[i] = Math.hypot(original.data[o] - rgb[0], original.data[o + 1] - rgb[1], original.data[o + 2] - rgb[2]);
      }
      keyDistRef.current = cache;
    }
    const next = new Uint8Array(maskRef.current);
    const threshold = tolerance * 2.3;
    for (let i = 0; i < next.length; i++) if (keyDistRef.current[i] <= threshold) next[i] = 0;
    maskRef.current = next; render();
  };

  /* magic wand — sample color from cursor */
  const sampleColorAt = (clientX: number, clientY: number) => {
    if (!canvasRef.current || !originalRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Math.round((clientX - rect.left) * dimensions.width / rect.width);
    const y = Math.round((clientY - rect.top) * dimensions.height / rect.height);
    if (x < 0 || y < 0 || x >= dimensions.width || y >= dimensions.height) return;
    const idx = (y * dimensions.width + x) * 4;
    const hex = '#' + [originalRef.current.data[idx], originalRef.current.data[idx + 1], originalRef.current.data[idx + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
    setKey(hex);
    setTool('key');
  };

  /* ---- painting ---- */
  const paint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !maskRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = (event.clientX - rect.left) * dimensions.width / rect.width;
    const y = (event.clientY - rect.top) * dimensions.height / rect.height;
    setCursor({ x: event.clientX, y: event.clientY });
    const radius = brush / 2;
    const featherStart = radius * (1 - feather / 100);
    const minX = Math.max(0, Math.floor(x - radius)), maxX = Math.min(dimensions.width - 1, Math.ceil(x + radius));
    const minY = Math.max(0, Math.floor(y - radius)), maxY = Math.min(dimensions.height - 1, Math.ceil(y + radius));
    const restore = tool === 'restore';
    for (let py = minY; py <= maxY; py++) for (let px = minX; px <= maxX; px++) {
      const distance = Math.hypot(px - x, py - y);
      if (distance > radius) continue;
      const strength = feather > 0 && distance > featherStart ? (radius - distance) / Math.max(1, radius - featherStart) : 1;
      const at = py * dimensions.width + px;
      const current = maskRef.current[at];
      maskRef.current[at] = Math.round(restore ? current + (255 - current) * strength : current * (1 - strength));
    }
    render();
  };

  /* ---- export ---- */
  const exportResult = async () => {
    const canvas = canvasRef.current; if (!canvas || !originalRef.current || !maskRef.current) return;
    const data = new ImageData(new Uint8ClampedArray(originalRef.current.data), originalRef.current.width, originalRef.current.height);
    for (let i = 0; i < maskRef.current.length; i++) data.data[i * 4 + 3] = Math.round(data.data[i * 4 + 3] * maskRef.current[i] / 255);
    let outW = dimensions.width, outH = dimensions.height;
    const sizeCfg = EXPORT_SIZES[exportSize];
    if (sizeCfg.ratio) {
      const [a, b] = sizeCfg.ratio;
      const targetRatio = a / b;
      if (fitMode === 'cover') {
        if (outW / outH > targetRatio) { outW = Math.round(outH * targetRatio); } else { outH = Math.round(outW / targetRatio); }
      } else {
        if (outW / outH > targetRatio) { outH = Math.round(outW / targetRatio); } else { outW = Math.round(outH * targetRatio); }
      }
    }
    const out = document.createElement('canvas'); out.width = outW; out.height = outH;
    const octx = out.getContext('2d')!;
    if (background === 'solid') { octx.fillStyle = backgroundColor; octx.fillRect(0, 0, outW, outH); }
    const tmp = document.createElement('canvas'); tmp.width = dimensions.width; tmp.height = dimensions.height;
    tmp.getContext('2d')!.putImageData(data, 0, 0);
    if (sizeCfg.ratio) {
      const scale = fitMode === 'cover' ? Math.max(outW / dimensions.width, outH / dimensions.height) : Math.min(outW / dimensions.width, outH / dimensions.height);
      const dw = dimensions.width * scale, dh = dimensions.height * scale;
      octx.drawImage(tmp, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
    } else {
      octx.drawImage(tmp, 0, 0);
    }
    downloadBlob(await canvasBlob(out), `picses-${background === 'solid' ? 'background-replaced' : 'transparent-object'}.png`);
  };

  return <StudioFrame id="background" title="Background & Object Studio" subtitle="Remove a sampled background, refine the mask, and export at the size you need." onBack={onBack} onSave={save} actions={<>
    <button className="button button-primary button-small" disabled={!ready || busy} onClick={exportResult}><Download size={15}/> Export PNG</button>
  </>}>
    <div className="background-workspace">
      <div className="background-canvas-panel">
        <div className="background-stage-head">
          <div><span className="eyebrow">WORKING CANVAS</span><strong>{sourceName || 'No source image'}</strong></div>
          <span>{ready ? `${dimensions.width} × ${dimensions.height}px` : 'Waiting for upload'}</span>
        </div>

        <div className="background-canvas-toolbar">
          <div className="sprite-zoom-group">
            <button className={zoomMode === 'fit' ? 'active' : ''} onClick={() => setZoomMode('fit')} title="Fit"><Maximize2 size={14}/></button>
            <button className={zoomMode === 0.5 ? 'active' : ''} onClick={() => setZoomMode(0.5)}><ZoomOut size={14}/></button>
            <button className={zoomMode === 1 ? 'active' : ''} onClick={() => setZoomMode(1)}>100%</button>
            <button className={zoomMode === 2 ? 'active' : ''} onClick={() => setZoomMode(2)}><ZoomIn size={14}/></button>
          </div>
          <div className="sprite-zoom-group">
            <button className={beforeAfter === 'off' ? 'active' : ''} onClick={() => setBeforeAfter('off')}>Edit</button>
            <button className={beforeAfter === 'before' ? 'active' : ''} onClick={() => setBeforeAfter('before')}>Original</button>
            <button className={beforeAfter === 'after' ? 'active' : ''} onClick={() => setBeforeAfter('after')}>Mask</button>
          </div>
        </div>

        <div className="background-canvas-wrap" style={{ position: 'relative' }}>
          {ready ? <>
            <canvas ref={canvasRef}
              style={{ maxWidth: zoomMode === 'fit' ? '100%' : `${zoomMode * 100}%`, cursor: tool === 'key' ? 'crosshair' : `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='${Math.round(brush)}' height='${Math.round(brush)}'><circle cx='${brush / 2}' cy='${brush / 2}' r='${brush / 2 - 1}' fill='none' stroke='white' stroke-width='2' stroke-dasharray='3 3'/></svg>") ${brush / 2} ${brush / 2}, crosshair` }}
              onPointerDown={(e) => { pushMaskHistory(); drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); if (tool === 'key' && e.shiftKey) { sampleColorAt(e.clientX, e.clientY); drawing.current = false; } else paint(e); }}
              onPointerMove={paint}
              onPointerUp={(e) => { drawing.current = false; try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {} }}
              onPointerCancel={(e) => { drawing.current = false; try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {} }}
              onPointerLeave={() => setCursor(null)}
            />
            {busy && <div className="background-busy"><span className="spinner"/></div>}
          </> : <UploadBox onFiles={load} label="Choose an image" hint="Upload an image to start masking its background" />}
        </div>

        <div className="background-canvas-actions">
          <button className={`tool-chip ${tool === 'remove' ? 'active' : ''}`} disabled={!ready} onClick={() => setTool('remove')}><Eraser size={15}/> Remove</button>
          <button className={`tool-chip ${tool === 'restore' ? 'active' : ''}`} disabled={!ready} onClick={() => setTool('restore')}><Brush size={15}/> Restore</button>
          <button className={`tool-chip ${tool === 'key' ? 'active' : ''}`} disabled={!ready} onClick={() => setTool('key')}><Pipette size={15}/> Sample</button>
          <button className="tool-chip" disabled={!ready || !historyDepth} onClick={undoMask}><RotateCcw size={14}/> Undo</button>
          <button className="tool-chip" disabled={!ready || !futureDepth} onClick={redoMask}>Redo</button>
          <button className="tool-chip" disabled={!ready} onClick={invertMask}><ArrowLeftRight size={14}/> Invert</button>
          <button className="tool-chip" disabled={!ready} onClick={softenMask}>Soften</button>
          <button className="tool-chip" disabled={!ready} onClick={resetMask}>Reset mask</button>
          <button className="tool-chip" disabled={!ready} onClick={resetToOriginal}>Reset all</button>
        </div>
      </div>

      <div className="background-control-stack">
        <Panel title="Source image">
          <UploadBox onFiles={load} label={ready ? 'Replace image' : 'Upload image'} hint="PNG, JPG or WebP" />
          {ready && <div className="file-row"><FileImage size={16}/><span>{sourceName}</span></div>}
        </Panel>

        <Panel title="Live preview" description="What will be exported">
          <div className="background-preview-wrap">
            <canvas ref={previewRef} />
          </div>
        </Panel>

        <Panel title="Background removal" description="Color-key is one technique; manual brush refinement is also available.">
          <div className="background-key-row"><Pipette size={16}/><Field label="Color to remove (Shift-click on canvas to sample)"><TextInput type="color" value={key} onChange={(e) => setKey(e.target.value)} /></Field></div>
          <Field label={`Color tolerance · ${tolerance}`}><input className="range" type="range" min="5" max="120" value={tolerance} onChange={(e) => setTolerance(+e.target.value)} /></Field>
          <button className="button button-secondary full" disabled={!ready} onClick={() => { setTool('key'); applyKey(); }}>Apply color-key removal</button>
          <div className="button-row">
            <button className="button button-ghost button-small" disabled={!ready} onClick={invertMask}>Invert mask</button>
            <button className="button button-ghost button-small" disabled={!ready} onClick={softenMask}>Soften edge</button>
          </div>
        </Panel>

         <Panel title="Brush refinement">
          <Field label={`Brush size · ${brush}px`}><input className="range" type="range" min="4" max="180" value={brush} onChange={(e) => setBrush(+e.target.value)} /></Field>
          <Field label={`Brush feather · ${feather}%`}><input className="range" type="range" min="0" max="90" step="5" value={feather} onChange={(e) => setFeather(+e.target.value)} /></Field>
          <Field label={`Mask smoothing · ${maskFeather}px`}><input className="range" type="range" min="0" max="8" step="0.5" value={maskFeather} onChange={(e) => setMaskFeather(+e.target.value)} /></Field>
          <p className="helper-text">Brush feather softens each dab; mask smoothing soft-blurs the whole mask at export. Manual pixel masking, not AI object recognition.</p>
        </Panel>

        <Panel title="Output">
          <Field label="Export size">
            <Select value={exportSize} onChange={(e) => setExportSize(e.target.value as ExportSize)}>
              {(Object.keys(EXPORT_SIZES) as ExportSize[]).map((k) => <option key={k} value={k}>{EXPORT_SIZES[k].label}</option>)}
            </Select>
          </Field>
          {EXPORT_SIZES[exportSize].ratio && <Field label="Fit mode">
            <Select value={fitMode} onChange={(e) => setFitMode(e.target.value as 'contain' | 'cover')}>
              <option value="contain">Contain (letterbox)</option>
              <option value="cover">Cover (crop)</option>
            </Select>
          </Field>}
          <div className="segmented-options">
            <button className={background === 'transparent' ? 'active' : ''} onClick={() => setBackground('transparent')}>Transparent</button>
            <button className={background === 'solid' ? 'active' : ''} onClick={() => setBackground('solid')}>Solid color</button>
          </div>
          {background === 'solid' && <Field label="Replacement color"><TextInput type="color" value={backgroundColor} onChange={(e) => setBackgroundColor(e.target.value)} /></Field>}
        </Panel>
      </div>
    </div>
  </StudioFrame>;
}

/* =====================================================================
   MOCKUP STUDIO
   ===================================================================== */

type MockPreset = { label: string; kind: 'phone' | 'tablet' | 'laptop' | 'desktop' | 'watch'; ratio: number; radius: number };
type ScenePreset = { id: string; label: string; background: string; frameColor: string };
type PerspectivePreset = { label: string; value: number };
type ExportRes = 600 | 1200 | 2400;
type LayoutMode = 'single' | 'compare';

const mockPresets: Record<string, MockPreset> = {
  iphone: { label: 'Phone · Modern', kind: 'phone', ratio: 0.48, radius: 34 },
  android: { label: 'Phone · Android', kind: 'phone', ratio: 0.49, radius: 28 },
  tablet: { label: 'Tablet', kind: 'tablet', ratio: 0.76, radius: 30 },
  laptop: { label: 'Laptop', kind: 'laptop', ratio: 1.55, radius: 18 },
  desktop: { label: 'Desktop monitor', kind: 'desktop', ratio: 1.5, radius: 16 },
  watch: { label: 'Smartwatch', kind: 'watch', ratio: 0.86, radius: 55 },
};

const SCENE_PRESETS: ScenePreset[] = [
  { id: 'studio-dark', label: 'Studio dark', background: '#1a1c28', frameColor: '#2a2d3f' },
  { id: 'paper-white', label: 'Paper white', background: '#f3f0ea', frameColor: '#c8c2b8' },
  { id: 'brand-blue', label: 'Brand blue', background: '#dbe7ff', frameColor: '#161927' },
  { id: 'sage', label: 'Sage green', background: '#d6e5d4', frameColor: '#242b28' },
  { id: 'neon', label: 'Neon', background: '#0d0c1c', frameColor: '#2a2140' },
  { id: 'sunset', label: 'Sunset', background: '#f6c39a', frameColor: '#2e1f1c' },
];

const PERSPECTIVE_PRESETS: PerspectivePreset[] = [
  { label: 'Off', value: 0 },
  { label: 'Subtle', value: 8 },
  { label: 'Standard', value: 16 },
  { label: 'Dramatic', value: 24 },
];

type ScenePoint = { x: number; y: number };

/* 4×4 grid triangle warp — small enough to render fast, dense enough to hide the seam */
function warpQuad(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, corners: ScenePoint[]) {
  const N = 4;
  const [tl, tr, br, bl] = corners;
  const lerp = (a: ScenePoint, b: ScenePoint, t: number): ScenePoint => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const sx0 = i / N, sx1 = (i + 1) / N, sy0 = j / N, sy1 = (j + 1) / N;
      const top0 = lerp(tl, tr, sx0), top1 = lerp(tl, tr, sx1);
      const bot0 = lerp(bl, br, sx0), bot1 = lerp(bl, br, sx1);
      const p00 = lerp(top0, bot0, sy0), p10 = lerp(top1, bot1, sy0);
      const p01 = lerp(top0, bot0, sy1), p11 = lerp(top1, bot1, sy1);
      const srcW = source.width / N, srcH = source.height / N;
      // two triangles per patch
      drawTriangle(ctx, source, [{ x: sx0 * source.width, y: sy0 * source.height }, { x: sx1 * source.width, y: sy0 * source.height }, { x: sx1 * source.width, y: sy1 * source.height }], [p00, p10, p11], srcW, srcH);
      drawTriangle(ctx, source, [{ x: sx0 * source.width, y: sy0 * source.height }, { x: sx1 * source.width, y: sy1 * source.height }, { x: sx0 * source.width, y: sy1 * source.height }], [p00, p11, p01], srcW, srcH);
    }
  }
}
function drawTriangle(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, src: ScenePoint[], dst: ScenePoint[], _srcW: number, _srcH: number) {
  const [p0, p1, p2] = src, [q0, q1, q2] = dst;
  const det = p0.x * (p1.y - p2.y) + p1.x * (p2.y - p0.y) + p2.x * (p0.y - p1.y);
  if (Math.abs(det) < 0.0001) return;
  const solve = (v0: number, v1: number, v2: number) => ({
    a: (v0 * (p1.y - p2.y) + v1 * (p2.y - p0.y) + v2 * (p0.y - p1.y)) / det,
    c: (v0 * (p2.x - p1.x) + v1 * (p0.x - p2.x) + v2 * (p1.x - p0.x)) / det,
    e: (v0 * (p1.x * p2.y - p2.x * p1.y) + v1 * (p2.x * p0.y - p0.x * p2.y) + v2 * (p0.x * p1.y - p1.x * p0.y)) / det,
  });
  const u = solve(q0.x, q1.x, q2.x), v = solve(q0.y, q1.y, q2.y);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(q0.x, q0.y); ctx.lineTo(q1.x, q1.y); ctx.lineTo(q2.x, q2.y); ctx.closePath(); ctx.clip();
  ctx.setTransform(u.a, v.a, u.c, v.c, u.e, v.e);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}

export function MockupStudio({ onBack, onSave, initialData }: { onBack: () => void; onSave: (name: string, data: string) => void; initialData?: string }) {
  const restored = (() => { try { return initialData ? JSON.parse(initialData) : null; } catch { return null; } })();

  const previewRef = useRef<HTMLCanvasElement>(null);
  const previewRefB = useRef<HTMLCanvasElement>(null);
  const sceneDrag = useRef<{ x: number; y: number; offsetX: number; offsetY: number; scale: number } | null>(null);
  const animRef = useRef<number>(0);

  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [fileName, setFileName] = useState(restored?.fileName || '');
  const [imageAssetId, setImageAssetId] = useState<string | undefined>(restored?.imageAssetId);
  const [device, setDevice] = useState(restored?.device || 'iphone');
  const [deviceB, setDeviceB] = useState(restored?.deviceB || 'android');
  const [frameColor, setFrameColor] = useState(restored?.frameColor || '#171923');
  const [background, setBackground] = useState(restored?.background || '#e9e5f4');
  const [fit, setFit] = useState<'cover' | 'contain'>(restored?.fit || 'cover');
  const [zoom, setZoom] = useState(restored?.zoom || 100);
  const [offsetX, setOffsetX] = useState(restored?.offsetX || 0);
  const [offsetY, setOffsetY] = useState(restored?.offsetY || 0);
  const [rotation, setRotation] = useState(restored?.rotation || 0);
  const [perspective, setPerspective] = useState(restored?.perspective || 0);
  const [shadow, setShadow] = useState(restored?.shadow || 26);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(restored?.layoutMode || 'single');
  const [exportRes, setExportRes] = useState<ExportRes>(restored?.exportRes || 1200);
  const [busy, setBusy] = useState(false);
  const [snapCenter, setSnapCenter] = useState(true);

  const preset = mockPresets[device] || mockPresets.iphone;
  const presetB = mockPresets[deviceB] || mockPresets.android;

  useEffect(() => {
    if (restored?.imageData && !restored?.imageAssetId) { const image = new Image(); image.onload = () => setImage(image); image.src = restored.imageData; }
  }, []); // eslint-disable-line
  useEffect(() => {
    if (!imageAssetId) return;
    let cancelled = false;
    void db.assets.get(imageAssetId).then(async (asset) => {
      if (!asset || cancelled) return;
      const data = await blobToDataUrl(asset.blob);
      const next = new Image();
      next.onload = () => { if (!cancelled) setImage(next); };
      next.src = data;
    });
    return () => { cancelled = true; };
  }, [imageAssetId]);

  /* render one device */
  const drawScene = (canvas: HTMLCanvasElement, presetForCanvas: MockPreset) => {
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const ratio = canvas.width / 600;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, 600, 600);
    const bg = ctx.createLinearGradient(0, 0, 600, 600);
    bg.addColorStop(0, background); bg.addColorStop(1, '#ffffff');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 600, 600);

    const baseW = presetForCanvas.kind === 'phone' ? 210 : presetForCanvas.kind === 'watch' ? 180 : presetForCanvas.kind === 'laptop' || presetForCanvas.kind === 'desktop' ? 390 : 310;
    const baseH = baseW / presetForCanvas.ratio;
    const w = baseW, h = baseH, x = 300 - w / 2, y = 290 - h / 2;

    ctx.save();
    ctx.translate(300, 290); ctx.rotate(rotation * Math.PI / 180); ctx.translate(-300, -290);

    // frame + shadow
    ctx.save();
    if (shadow > 0) { ctx.shadowColor = '#17182766'; ctx.shadowBlur = shadow; ctx.shadowOffsetY = shadow * 0.75; }
    ctx.fillStyle = frameColor; ctx.beginPath(); ctx.roundRect(x, y, w, h, presetForCanvas.radius); ctx.fill();
    ctx.restore();

    let inset = presetForCanvas.kind === 'phone' ? 10 : presetForCanvas.kind === 'watch' ? 14 : 14;
    if (presetForCanvas.kind === 'laptop' || presetForCanvas.kind === 'desktop') inset = 12;
    const sx = x + inset, sy = y + inset, sw = w - inset * 2, sh = h - inset * 2;

    ctx.save(); ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, Math.max(5, presetForCanvas.radius * .78)); ctx.clip();
    ctx.fillStyle = '#fff'; ctx.fillRect(sx, sy, sw, sh);
    if (image) {
      const art = document.createElement('canvas');
      art.width = Math.max(1, Math.round(sw)); art.height = Math.max(1, Math.round(sh));
      const artCtx = art.getContext('2d');
      if (artCtx) {
        const scale = (fit === 'cover' ? Math.max(art.width / image.width, art.height / image.height) : Math.min(art.width / image.width, art.height / image.height)) * zoom / 100;
        const dw = image.width * scale, dh = image.height * scale;
        artCtx.drawImage(image, (art.width - dw) / 2 + offsetX, (art.height - dh) / 2 + offsetY, dw, dh);
        if (perspective > 0) {
          const insetPx = sw * perspective / 100;
          const corners = [{ x: sx + insetPx, y: sy }, { x: sx + sw - insetPx, y: sy }, { x: sx + sw, y: sy + sh }, { x: sx, y: sy + sh }];
          warpQuad(ctx, art, corners);
        } else ctx.drawImage(art, sx, sy, sw, sh);
      }
    } else {
      ctx.fillStyle = '#e8e9ef'; ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = '#85899a'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Artwork preview', sx + sw / 2, sy + sh / 2);
    }
    ctx.restore();

    // device details
    ctx.fillStyle = frameColor;
    if (presetForCanvas.kind === 'phone') { ctx.beginPath(); ctx.roundRect(300 - w * .12, y + 3, w * .24, 6, 4); ctx.fill(); }
    if (presetForCanvas.kind === 'watch') { ctx.fillRect(300 - 26, y - 42, 52, 43); ctx.fillRect(300 - 26, y + h - 1, 52, 43); }
    if (presetForCanvas.kind === 'laptop') { ctx.beginPath(); ctx.moveTo(x - 24, y + h); ctx.lineTo(x + w + 24, y + h); ctx.lineTo(x + w + 42, y + h + 18); ctx.lineTo(x - 42, y + h + 18); ctx.closePath(); ctx.fill(); }
    if (presetForCanvas.kind === 'desktop') { ctx.fillRect(292, y + h, 16, 65); ctx.beginPath(); ctx.roundRect(240, y + h + 60, 120, 12, 6); ctx.fill(); }
    ctx.restore();
  };

  useEffect(() => {
    if (animRef.current) cancelAnimationFrame(animRef.current);
    animRef.current = requestAnimationFrame(() => {
      if (previewRef.current) drawScene(previewRef.current, preset);
      if (layoutMode === 'compare' && previewRefB.current) drawScene(previewRefB.current, presetB);
    });
    return () => { if (animRef.current) cancelAnimationFrame(animRef.current); };
  }); // eslint-disable-line

  const save = async () => {
    let imageData = '';
    if (image && !imageAssetId) {
      const c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
      c.getContext('2d')!.drawImage(image, 0, 0);
      imageData = c.toDataURL('image/png');
    }
    onSave(fileName || 'Mockup project', JSON.stringify({
      fileName, device, deviceB, frameColor, background, fit, zoom, offsetX, offsetY, rotation, perspective, shadow,
      layoutMode, exportRes, imageData, imageAssetId, snapCenter, version: 2,
    }));
  };

  const exportMockup = async () => {
    const makeCanvas = (p: MockPreset) => {
      const canvas = document.createElement('canvas');
      canvas.width = exportRes; canvas.height = exportRes;
      drawScene(canvas, p);
      return canvas;
    };
    if (layoutMode === 'single') {
      const c = makeCanvas(preset);
      downloadBlob(await canvasBlob(c), `picses-mockup-${device}-${exportRes}.png`);
    } else {
      // side-by-side composite
      const a = makeCanvas(preset), b = makeCanvas(presetB);
      const combined = document.createElement('canvas');
      combined.width = exportRes * 2; combined.height = exportRes;
      const ctx = combined.getContext('2d')!;
      ctx.drawImage(a, 0, 0);
      ctx.drawImage(b, exportRes, 0);
      downloadBlob(await canvasBlob(combined), `picses-mockup-compare-${exportRes}.png`);
    }
  };

  const load = async (files: FileList) => {
    const file = files[0]; if (!file) return;
    setImage(await fileToImage(file));
    setImageAssetId(undefined); setFileName(file.name);
    setZoom(100); setOffsetX(0); setOffsetY(0);
  };

  useEffect(() => {
    const onAsset = (event: Event) => {
      const detail = (event as CustomEvent<{ data: string; name: string; assetId?: string }>).detail;
      if (!detail?.data) return;
      const next = new Image();
      next.onload = () => { setImage(next); setImageAssetId(detail.assetId); setFileName(detail.name || 'Library artwork'); setZoom(100); setOffsetX(0); setOffsetY(0); };
      next.src = detail.data;
    };
    window.addEventListener('picses:asset-picked', onAsset);
    return () => window.removeEventListener('picses:asset-picked', onAsset);
  }, []);

  /* drag with per-device bounds and center snap */
  const beginSceneDrag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!image) return;
    const rect = event.currentTarget.getBoundingClientRect();
    sceneDrag.current = { x: event.clientX, y: event.clientY, offsetX, offsetY, scale: 600 / Math.max(1, rect.width) };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveSceneDrag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = sceneDrag.current; if (!drag) return;
    const dx = (event.clientX - drag.x) * drag.scale, dy = (event.clientY - drag.y) * drag.scale;
    let nx = drag.offsetX + dx, ny = drag.offsetY + dy;
    // snap to center when close
    if (snapCenter) {
      if (Math.abs(nx) < 8) nx = 0;
      if (Math.abs(ny) < 8) ny = 0;
    }
    // device-relative bounds — half the device width/height
    const maxX = 210, maxY = 260;
    setOffsetX(Math.max(-maxX, Math.min(maxX, nx)));
    setOffsetY(Math.max(-maxY, Math.min(maxY, ny)));
  };
  const endSceneDrag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    sceneDrag.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
  };

    useEffect(() => {
    const handler = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) {
        ev.preventDefault();
        const step = ev.shiftKey ? 10 : 1;
        if (ev.key === 'ArrowLeft') setOffsetX((v: number) => v - step);
        if (ev.key === 'ArrowRight') setOffsetX((v: number) => v + step);
        if (ev.key === 'ArrowUp') setOffsetY((v: number) => v - step);
        if (ev.key === 'ArrowDown') setOffsetY((v: number) => v + step);
      }
      if (ev.key.toLowerCase() === 'r') { setRotation(0); setZoom(100); setOffsetX(0); setOffsetY(0); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  return <StudioFrame id="mockup" title="Mockup Studio" subtitle="Compose a device scene, compare devices, and export the same artwork placement shown in the preview." onBack={onBack} onSave={save} actions={<>
    <button className="button button-primary button-small" disabled={!image || busy} onClick={exportMockup}><Download size={15}/> Export scene</button>
  </>}>
    <div className="mockup-workspace">
      <div className="mockup-canvas-panel">
        <div className="mockup-scene-head">
          <div><span className="eyebrow">SCENE CANVAS</span><strong>{layoutMode === 'single' ? preset.label : `${preset.label} vs ${presetB.label}`}</strong></div>
          <span>{exportRes} × {exportRes}px export</span>
        </div>

        <div className="mockup-layout-switch">
          <div className="sprite-zoom-group">
            <button className={layoutMode === 'single' ? 'active' : ''} onClick={() => setLayoutMode('single')}>Single</button>
            <button className={layoutMode === 'compare' ? 'active' : ''} onClick={() => setLayoutMode('compare')}><SplitSquareHorizontal size={14}/> Compare</button>
          </div>
        </div>

        <div className="mockup-canvas-wrap" style={{ display: layoutMode === 'compare' ? 'grid' : 'block', gridTemplateColumns: '1fr 1fr' }}>
          <canvas ref={previewRef} width={600} height={600}
            onPointerDown={beginSceneDrag} onPointerMove={moveSceneDrag} onPointerUp={endSceneDrag} onPointerCancel={endSceneDrag}
            aria-label="Drag to reposition artwork on the device screen" />
          {layoutMode === 'compare' && <canvas ref={previewRefB} width={600} height={600}
            onPointerDown={beginSceneDrag} onPointerMove={moveSceneDrag} onPointerUp={endSceneDrag} onPointerCancel={endSceneDrag} />}
          {busy && <div className="mockup-busy"><span className="spinner"/></div>}
        </div>

        <div className="mockup-canvas-foot">
          <span>{fileName || 'No artwork loaded'}</span>
          <button className="tool-chip" onClick={() => { setRotation(0); setZoom(100); setOffsetX(0); setOffsetY(0); }}><RotateCcw size={14}/> Reset artwork</button>
        </div>
      </div>

      <div className="mockup-controls">
        <Panel title="Artwork">
          <UploadBox onFiles={load} label={image ? 'Replace artwork' : 'Upload artwork'} hint="PNG, JPG or WebP" />
          {fileName && <div className="file-row"><FileImage size={15}/><span>{fileName}</span></div>}
          <Field label="Artwork fitting">
            <Select value={fit} onChange={(e) => setFit(e.target.value as 'cover' | 'contain')}>
              <option value="cover">Fill screen</option>
              <option value="contain">Fit entire artwork</option>
            </Select>
          </Field>
          <Field label={`Zoom · ${zoom}%`}><input className="range" type="range" min="50" max="180" value={zoom} onChange={(e) => setZoom(+e.target.value)} /></Field>
          <div className="two-fields">
            <Field label={`Position X · ${offsetX}px`}><input className="range" type="range" min="-210" max="210" value={offsetX} onChange={(e) => setOffsetX(+e.target.value)} /></Field>
            <Field label={`Position Y · ${offsetY}px`}><input className="range" type="range" min="-260" max="260" value={offsetY} onChange={(e) => setOffsetY(+e.target.value)} /></Field>
          </div>
          <label className="check-row"><input type="checkbox" checked={snapCenter} onChange={(e) => setSnapCenter(e.target.checked)} /> Snap to center</label>
        </Panel>

        <Panel title="Scene">
          <Field label="Device preset">
            <Select value={device} onChange={(e) => setDevice(e.target.value)}>
              {Object.entries(mockPresets).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
            </Select>
          </Field>
          {layoutMode === 'compare' && <Field label="Second device">
            <Select value={deviceB} onChange={(e) => setDeviceB(e.target.value)}>
              {Object.entries(mockPresets).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
            </Select>
          </Field>}
          <Field label="Scene preset">
            <div className="mockup-scene-presets">
              {SCENE_PRESETS.map((p) => <button key={p.id} onClick={() => { setBackground(p.background); setFrameColor(p.frameColor); }} title={p.label} style={{ background: p.background, borderColor: p.frameColor }} />)}
            </div>
          </Field>
          <div className="two-fields">
            <Field label="Frame color"><TextInput type="color" value={frameColor} onChange={(e) => setFrameColor(e.target.value)} /></Field>
            <Field label="Scene background"><TextInput type="color" value={background} onChange={(e) => setBackground(e.target.value)} /></Field>
          </div>
          <Field label={`Scene rotation · ${rotation}°`}><input className="range" type="range" min="-18" max="18" value={rotation} onChange={(e) => setRotation(+e.target.value)} /></Field>
          <Field label={`Shadow · ${shadow}px`}><input className="range" type="range" min="0" max="48" value={shadow} onChange={(e) => setShadow(+e.target.value)} /></Field>
        </Panel>

        <Panel title="Perspective">
          <div className="mockup-perspective-presets">
            {PERSPECTIVE_PRESETS.map((p) => <button key={p.label} className={perspective === p.value ? 'active' : ''} onClick={() => setPerspective(p.value)}>{p.label}</button>)}
          </div>
          <Field label={`Perspective · ${perspective}%`}><input className="range" type="range" min="0" max="24" value={perspective} onChange={(e) => setPerspective(+e.target.value)} /></Field>
          <p className="helper-text">The artwork is mapped through a subdivided mesh (4×4), narrowing the top edge to suggest perspective. Customisable scene effect, not manufacturer-accurate device mask.</p>
        </Panel>

        <Panel title="Export">
          <Field label="Resolution">
            <Select value={String(exportRes)} onChange={(e) => setExportRes(Number(e.target.value) as ExportRes)}>
              <option value="600">600 × 600</option>
              <option value="1200">1200 × 1200</option>
              <option value="2400">2400 × 2400</option>
            </Select>
          </Field>
          <div className="stat-line"><span>Mode</span><strong>{layoutMode === 'single' ? 'Single device' : 'Compare 2 devices'}</strong></div>
        </Panel>
      </div>
    </div>
  </StudioFrame>;
    }                                       
