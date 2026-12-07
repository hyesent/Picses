import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Download, FileImage, Plus, Trash2, Play, Pause, ChevronUp, ChevronDown,
  Copy, RotateCcw, Brush, Eraser, Pipette, Eye, Move, Layers3,
} from 'lucide-react';
import StudioFrame, { Panel, UploadBox } from '../components/StudioFrame';
import { Field, TextInput, Select } from '../components/Field';
import { blobToDataUrl, canvasBlob, db, downloadBlob, fileToImage, readFileAsDataURL } from '../lib/storage';

type Frame = { id: string; file: File; url: string; name: string; duration: number; assetId?: string };
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function SpriteStudio({ onBack,onSave,initialData }: { onBack: () => void; onSave:(name:string,data:string)=>void; initialData?:string }) {
  const restored=(()=>{try{return initialData?JSON.parse(initialData):null}catch{return null}})();
  const [frames, setFrames] = useState<Frame[]>([]);
  const frameUrls = useRef<string[]>([]);
  const [columns, setColumns] = useState(restored?.columns||4);
  const [fps, setFps] = useState(restored?.fps||8);
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [onionSkin, setOnionSkin] = useState(false);
  const [sheetPreview, setSheetPreview] = useState('');
  const sheetUrl = useRef('');
  const clearSheetPreview = () => { if (sheetUrl.current) { URL.revokeObjectURL(sheetUrl.current); sheetUrl.current = ''; } setSheetPreview(''); };
  const current = frames[selected];
  useEffect(()=>{if(!Array.isArray(restored?.frames))return;let cancelled=false;void Promise.all(restored.frames.map(async (item:any)=>{const linked=item.assetId?await db.assets.get(item.assetId):undefined;const blob=linked?.blob||await (await fetch(item.data)).blob();const file=new File([blob],linked?.name||item.name||'frame.png',{type:blob.type||'image/png'});const url=URL.createObjectURL(file);frameUrls.current.push(url);return{id:item.id||uid(),file,url,name:linked?.name||item.name||file.name,duration:item.duration||125,assetId:item.assetId}})).then(rows=>{if(!cancelled)setFrames(rows);else rows.forEach(row=>URL.revokeObjectURL(row.url));});return()=>{cancelled=true}},[]);

  useEffect(() => {
    if (!playing || !frames.length) return;
    const timer = window.setTimeout(() => setSelected(i => (i + 1) % frames.length), frames[selected]?.duration || 1000 / fps);
    return () => window.clearTimeout(timer);
  }, [playing, selected, frames, fps]);
  useEffect(() => () => { frameUrls.current.forEach(url => URL.revokeObjectURL(url)); if (sheetUrl.current) URL.revokeObjectURL(sheetUrl.current); }, []);

  const save=async()=>{const savedFrames=await Promise.all(frames.map(async frame=>({id:frame.id,name:frame.name,duration:frame.duration,assetId:frame.assetId,data:await readFileAsDataURL(frame.file)})));onSave('Sprite animation',JSON.stringify({frames:savedFrames,columns,fps,version:1}));};
  const add = (list: FileList) => {
    const incoming = Array.from(list).filter(file => file.type.startsWith('image/'));
    const mapped = incoming.map(file => { const url = URL.createObjectURL(file); frameUrls.current.push(url); return { id: uid(), file, url, name: file.name, duration: Math.round(1000 / fps) }; });
    setFrames(old => [...old, ...mapped]);
    clearSheetPreview();
  };
  useEffect(()=>{const onAsset=(event:Event)=>{const detail=(event as CustomEvent<{data:string;name:string;type:string;assetId?:string}>).detail;if(!detail?.data)return;void(async()=>{const blob=await(await fetch(detail.data)).blob();const file=new File([blob],detail.name||'library-frame.png',{type:blob.type||detail.type||'image/png'});const url=URL.createObjectURL(file);frameUrls.current.push(url);setFrames(old=>[...old,{id:uid(),file,url,name:file.name,duration:Math.round(1000/fps),assetId:detail.assetId}]);clearSheetPreview()})()};window.addEventListener('picses:asset-picked',onAsset);return()=>window.removeEventListener('picses:asset-picked',onAsset)},[fps]);
  const remove = (id: string) => {
    setFrames(old => {
      const at = old.findIndex(frame => frame.id === id);
      if (at >= 0) URL.revokeObjectURL(old[at].url);
      const next = old.filter(frame => frame.id !== id);
      setSelected(i => Math.max(0, Math.min(i, next.length - 1)));
      return next;
    });
    clearSheetPreview();
  };
  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= frames.length) return;
    setFrames(old => {
      const next = [...old]; [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setSelected(target);
    clearSheetPreview();
  };
  const duplicate = (index: number) => {
    const source = frames[index]; if (!source) return;
    const url = URL.createObjectURL(source.file); frameUrls.current.push(url);
    const copy: Frame = { ...source, id: uid(), url, name: `${source.name} copy` };
    setFrames(old => [...old.slice(0, index + 1), copy, ...old.slice(index + 1)]);
    setSelected(index + 1); clearSheetPreview();
  };
  const generate = async () => {
    if (!frames.length) return;
    const images = await Promise.all(frames.map(frame => fileToImage(frame.file)));
    const cellWidth = Math.max(...images.map(image => image.width));
    const cellHeight = Math.max(...images.map(image => image.height));
    const rows = Math.ceil(images.length / columns);
    if (cellWidth * columns * cellHeight * rows > 80000000) { alert('This sprite sheet would exceed the safe 80-megapixel canvas limit. Reduce frame size or column count.'); return; }
    const canvas = document.createElement('canvas'); canvas.width = cellWidth * columns; canvas.height = cellHeight * rows;
    const context = canvas.getContext('2d'); if (!context) return;
    images.forEach((image, index) => {
      const scale = Math.min(cellWidth / image.width, cellHeight / image.height);
      const width = image.width * scale, height = image.height * scale;
      context.drawImage(image, (index % columns) * cellWidth + (cellWidth - width) / 2, Math.floor(index / columns) * cellHeight + (cellHeight - height) / 2, width, height);
    });
    const blob = await canvasBlob(canvas); clearSheetPreview(); const url = URL.createObjectURL(blob); sheetUrl.current = url; setSheetPreview(url);
    const zip = new JSZip(); zip.file('sprite.png', blob);
    const totalDuration = frames.reduce((sum, frame) => sum + frame.duration, 0);
    let elapsed = 0;
    const cssFrames = frames.map((frame, index) => {
      const start = (elapsed / totalDuration) * 100;
      elapsed += frame.duration;
      const end = (elapsed / totalDuration) * 100;
      const position = `${-(index % columns) * cellWidth}px ${-Math.floor(index / columns) * cellHeight}px`;
      return `${start.toFixed(3)}%, ${end.toFixed(3)}% { background-position: ${position}; }`;
    }).join('\n');
    zip.file('animation.css', `.sprite { width:${cellWidth}px; height:${cellHeight}px; background-image:url(sprite.png); animation: play ${totalDuration}ms steps(1) infinite; }\n@keyframes play { ${cssFrames} }`);
    zip.file('frames.json', JSON.stringify({ frameWidth: cellWidth, frameHeight: cellHeight, columns, rows, frameCount: frames.length, fps, frames: frames.map((frame, index) => ({ index, file: frame.name, durationMs: frame.duration })) }, null, 2));
    downloadBlob(await zip.generateAsync({ type: 'blob' }), 'picses-sprite-package.zip');
  };

  return <StudioFrame id="sprite" title="Sprite & Animation Studio" subtitle="Arrange frames, tune timing and preview the animation before generating sprite assets." onBack={onBack} onSave={save} actions={<button className="button button-primary button-small" disabled={!frames.length} onClick={generate}><Download size={15}/> Generate sprite package</button>}>
    <div className="sprite-workspace">
      <div className="sprite-preview-panel">
        <div className="sprite-preview-head"><div><span className="eyebrow">ANIMATION PREVIEW</span><strong>{current?.name || 'Add frames to begin'}</strong></div><div className="sprite-playback"><button className="button button-secondary button-small" disabled={!frames.length} onClick={() => setSelected(i => Math.max(0, i - 1))} aria-label="Previous frame">‹</button><button className="button button-primary button-small" disabled={!frames.length} onClick={() => setPlaying(v => !v)}>{playing ? <Pause size={15}/> : <Play size={15}/>} {playing ? 'Pause' : 'Play'}</button><button className="button button-secondary button-small" disabled={!frames.length} onClick={() => setSelected(i => (i + 1) % frames.length)} aria-label="Next frame">›</button></div></div>
        <div className={`sprite-preview-stage ${onionSkin ? 'onion-enabled' : ''}`}>{current ? <>{onionSkin && frames.length > 1 && <><img className="sprite-onion previous" src={frames[(selected - 1 + frames.length) % frames.length].url} alt="Previous frame onion skin"/><img className="sprite-onion next" src={frames[(selected + 1) % frames.length].url} alt="Next frame onion skin"/></>}<img className="sprite-current-frame" src={current.url} alt={`Animation frame ${selected + 1}`} /></> : <div className="empty-state"><FileImage size={28}/><strong>Your animation will appear here</strong><span>Upload a sequence of frames to preview motion.</span></div>}</div>
        <div className="sprite-preview-tools"><button className={`tool-chip ${onionSkin ? 'active' : ''}`} disabled={frames.length < 2} onClick={() => setOnionSkin(value => !value)}><Eye size={14}/> Onion skin {onionSkin ? 'on' : 'off'}</button></div>
        <div className="sprite-preview-foot"><span>Frame {frames.length ? selected + 1 : 0} of {frames.length}</span><span>{current ? `${current.duration} ms` : '—'}</span></div>
      </div>
      <div className="sprite-settings-row"><div className="sprite-settings-card"><Field label="Playback rate (FPS)"><TextInput type="number" min="1" max="60" value={fps} onChange={e => setFps(Math.max(1, Math.min(60, Number(e.target.value) || 1)))}/></Field></div><div className="sprite-settings-card"><Field label="Sprite sheet columns"><TextInput type="number" min="1" max="16" value={columns} onChange={e => { setColumns(Math.max(1, Math.min(16, Number(e.target.value) || 1))); clearSheetPreview(); }}/></Field></div><div className="sprite-settings-card"><Field label="Selected frame duration (ms)"><TextInput type="number" min="16" max="10000" value={current?.duration ?? Math.round(1000 / fps)} disabled={!current} onChange={e => setFrames(old => old.map((frame, i) => i === selected ? { ...frame, duration: Math.max(16, Math.min(10000, Number(e.target.value) || 16)) } : frame))}/></Field></div></div>
      <section className="sprite-timeline"><div className="sprite-section-head"><div><span className="eyebrow">FRAME TIMELINE</span><strong>{frames.length} frames</strong></div><UploadBox onFiles={add} multiple label="Add frames" hint="Choose multiple images in playback order"/></div>
        {frames.length ? <div className="sprite-frame-strip">{frames.map((frame, index) => <article key={frame.id} className={`sprite-frame-card ${selected === index ? 'selected' : ''}`}><button className="sprite-frame-select" onClick={() => { setSelected(index); setPlaying(false); }}><img src={frame.url} alt=""/><span>{String(index + 1).padStart(2, '0')}</span></button><small title={frame.name}>{frame.name}</small><div className="sprite-frame-actions"><button onClick={() => move(index, -1)} disabled={index === 0} title="Move earlier"><ChevronUp size={14}/></button><button onClick={() => move(index, 1)} disabled={index === frames.length - 1} title="Move later"><ChevronDown size={14}/></button><button onClick={() => duplicate(index)} title="Duplicate frame"><Copy size={14}/></button><button onClick={() => remove(frame.id)} title="Delete frame"><Trash2 size={14}/></button></div></article>)}</div> : <div className="sprite-empty-timeline">Upload image frames to create a timeline. You can reorder, duplicate, remove and set the duration of each frame.</div>}
      </section>
      {sheetPreview && <Panel title="Generated sprite sheet" description="The ZIP contains the sheet, CSS playback rules and per-frame JSON metadata."><img className="wide-preview" src={sheetPreview} alt="Generated sprite sheet"/></Panel>}
      <p className="helper-text">GIF encoding is not included in the current dependency set. The package export creates PNG sprite sheets, CSS animation and JSON timing metadata without pretending to generate a GIF.</p>
    </div>
  </StudioFrame>;
}

export function BackgroundStudio({ onBack,onSave,initialData }: { onBack: () => void; onSave:(name:string,data:string)=>void; initialData?:string }) {
  const restored=(()=>{try{return initialData?JSON.parse(initialData):null}catch{return null}})();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const originalRef = useRef<ImageData | null>(null);
  const maskRef = useRef<Uint8Array | null>(null);
  const drawing = useRef(false);
  const maskHistory = useRef<Uint8Array[]>([]); const maskFuture = useRef<Uint8Array[]>([]); const [,setMaskRevision] = useState(0);
  const [sourceName, setSourceName] = useState(restored?.sourceName||'');
  const [sourceAssetId,setSourceAssetId] = useState<string|undefined>(restored?.sourceAssetId);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [tool, setTool] = useState<'remove' | 'restore' | 'key'>(restored?.tool||'key');
  const [brush, setBrush] = useState(restored?.brush||36);
  const [feather, setFeather] = useState(restored?.feather||0);
  const [key, setKey] = useState(restored?.key||'#ffffff');
  const [tolerance, setTolerance] = useState(restored?.tolerance??42);
  const [background, setBackground] = useState<'transparent' | 'solid'>(restored?.background||'transparent');
  const [backgroundColor, setBackgroundColor] = useState(restored?.backgroundColor||'#ffffff');
  const [ready, setReady] = useState(false);

  useEffect(()=>{if(!restored?.sourceData||restored?.sourceAssetId)return;const image=new Image();image.onload=()=>{const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');if(!ctx)return;ctx.drawImage(image,0,0);originalRef.current=ctx.getImageData(0,0,image.width,image.height);if(restored.mask){const binary=atob(restored.mask);const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);maskRef.current=bytes.length===image.width*image.height?bytes:new Uint8Array(image.width*image.height).fill(255)}else maskRef.current=new Uint8Array(image.width*image.height).fill(255);setDimensions({width:image.width,height:image.height});setReady(true);};image.src=restored.sourceData;},[]);
  const save=()=>{const original=originalRef.current;if(!original){onSave('Background project',JSON.stringify({sourceName,tool,brush,feather,key,tolerance,background,backgroundColor}));return;}const c=document.createElement('canvas');c.width=original.width;c.height=original.height;c.getContext('2d')!.putImageData(original,0,0);const mask=maskRef.current||new Uint8Array(original.width*original.height).fill(255);let binary='';const chunk=0x8000;for(let i=0;i<mask.length;i+=chunk)binary+=String.fromCharCode(...mask.subarray(i,i+chunk));onSave(sourceName||'Background project',JSON.stringify({sourceName,sourceData:c.toDataURL('image/png'),sourceAssetId,mask:btoa(binary),tool,brush,feather,key,tolerance,background,backgroundColor,version:1}));};
  const render = () => {
    const canvas = canvasRef.current, original = originalRef.current, mask = maskRef.current;
    if (!canvas || !original || !mask) return;
    const context = canvas.getContext('2d'); if (!context) return;
    const output = new ImageData(new Uint8ClampedArray(original.data), original.width, original.height);
    for (let i = 0; i < mask.length; i++) output.data[i * 4 + 3] = Math.round(output.data[i * 4 + 3] * mask[i] / 255);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (background === 'solid') { context.fillStyle = backgroundColor; context.fillRect(0, 0, canvas.width, canvas.height); }
    const layer = document.createElement('canvas'); layer.width = original.width; layer.height = original.height;
    layer.getContext('2d')!.putImageData(output, 0, 0);
    context.drawImage(layer, 0, 0);
  };
  useEffect(() => { if (ready && canvasRef.current) { canvasRef.current.width = dimensions.width; canvasRef.current.height = dimensions.height; } render(); }, [ready, dimensions.width, dimensions.height, background, backgroundColor]);
  const load = async (files: FileList, linkedAssetId?: string) => {
    const file = files[0]; if (!file) return;
    setSourceAssetId(linkedAssetId);
    const image = await fileToImage(file);
    if(image.width*image.height>12000000){alert('This image exceeds the 12-megapixel background-editing budget. Resize it first to keep masking responsive on mobile devices.');return;}
    const source = document.createElement('canvas'); source.width = image.width; source.height = image.height;
    const ctx = source.getContext('2d'); if (!ctx) return;
    ctx.drawImage(image, 0, 0); const data = ctx.getImageData(0, 0, image.width, image.height);
    originalRef.current = data; maskRef.current = new Uint8Array(image.width * image.height).fill(255); maskHistory.current=[]; maskFuture.current=[]; setMaskRevision(v=>v+1);
    setDimensions({ width: image.width, height: image.height }); setSourceName(file.name); setReady(true);
    const canvas = canvasRef.current; if (canvas) { canvas.width = image.width; canvas.height = image.height; }
    window.setTimeout(render, 0);
  };
  useEffect(()=>{const onAsset=(event:Event)=>{const detail=(event as CustomEvent<{data:string;name:string;assetId?:string}>).detail;if(!detail?.data)return;void(async()=>{const blob=await(await fetch(detail.data)).blob();const file=new File([blob],detail.name||'library-image.png',{type:blob.type||'image/png'});const dt=new DataTransfer();dt.items.add(file);await load(dt.files,detail.assetId)})()};window.addEventListener('picses:asset-picked',onAsset);return()=>window.removeEventListener('picses:asset-picked',onAsset)},[]);
  useEffect(()=>{if(!sourceAssetId)return;let cancelled=false;const restoring=!ready&&!!restored?.mask;void db.assets.get(sourceAssetId).then(async asset=>{if(!asset||cancelled)return;const file=new File([asset.blob],asset.name,{type:asset.type});const dt=new DataTransfer();dt.items.add(file);await load(dt.files,sourceAssetId);if(restoring&&restored?.mask&&!cancelled){const binary=atob(restored.mask);const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);const loadedImage=await fileToImage(file);if(bytes.length===loadedImage.width*loadedImage.height){maskRef.current=bytes;render()}}});return()=>{cancelled=true}},[sourceAssetId]);
  const pushMaskHistory = () => { if (!maskRef.current) return; maskHistory.current = [...maskHistory.current.slice(-4), new Uint8Array(maskRef.current)]; maskFuture.current = []; setMaskRevision(v=>v+1); };
  const undoMask = () => { if (!maskRef.current || !maskHistory.current.length) return; maskFuture.current = [...maskFuture.current.slice(-4), new Uint8Array(maskRef.current)]; maskRef.current = maskHistory.current.pop()!; setMaskRevision(v=>v+1); render(); };
  const redoMask = () => { if (!maskRef.current || !maskFuture.current.length) return; maskHistory.current = [...maskHistory.current.slice(-4), new Uint8Array(maskRef.current)]; maskRef.current = maskFuture.current.pop()!; setMaskRevision(v=>v+1); render(); };
  const invertMask = () => { if (!maskRef.current) return; pushMaskHistory(); const next=new Uint8Array(maskRef.current.length);for(let i=0;i<next.length;i++)next[i]=255-maskRef.current[i];maskRef.current=next;render(); };
  const softenMask = () => { if (!maskRef.current) return; pushMaskHistory(); const w=dimensions.width,h=dimensions.height; const source=document.createElement('canvas'),target=document.createElement('canvas');source.width=target.width=w;source.height=target.height=h;const sx=source.getContext('2d'),tx=target.getContext('2d');if(!sx||!tx)return;const pixels=sx.createImageData(w,h);for(let i=0;i<maskRef.current.length;i++){const value=maskRef.current[i];pixels.data[i*4]=value;pixels.data[i*4+1]=value;pixels.data[i*4+2]=value;pixels.data[i*4+3]=255;}sx.putImageData(pixels,0,0);tx.filter='blur(1.4px)';tx.drawImage(source,0,0);const softened=tx.getImageData(0,0,w,h).data;const next=new Uint8Array(maskRef.current.length);for(let i=0;i<next.length;i++)next[i]=softened[i*4];maskRef.current=next;render(); };
  const applyKey = () => {
    const original = originalRef.current; if (!original || !maskRef.current) return;
    pushMaskHistory();
    const rgb = [parseInt(key.slice(1, 3), 16), parseInt(key.slice(3, 5), 16), parseInt(key.slice(5, 7), 16)];
    const next = new Uint8Array(maskRef.current);
    for (let i = 0; i < next.length; i++) {
      const offset = i * 4;
      const distance = Math.hypot(original.data[offset] - rgb[0], original.data[offset + 1] - rgb[1], original.data[offset + 2] - rgb[2]);
      if (distance <= tolerance * 2.3) next[i] = 0;
    }
    maskRef.current = next; render();
  };
  const paint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !maskRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = (event.clientX - rect.left) * dimensions.width / rect.width;
    const y = (event.clientY - rect.top) * dimensions.height / rect.height;
    const radius = brush / 2, featherStart = radius * (1 - feather / 100), minX = Math.max(0, Math.floor(x - radius)), maxX = Math.min(dimensions.width - 1, Math.ceil(x + radius));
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
  const reset = () => { if (maskRef.current) { pushMaskHistory(); maskRef.current.fill(255); } render(); };
  const exportResult = async () => { const canvas = canvasRef.current; if (!canvas || !originalRef.current || !maskRef.current) return;
    const output = document.createElement('canvas'); output.width = canvas.width; output.height = canvas.height;
    const ctx = output.getContext('2d'); if (!ctx) return;
    const original = originalRef.current; const data = new ImageData(new Uint8ClampedArray(original.data), original.width, original.height);
    for (let i = 0; i < maskRef.current.length; i++) data.data[i * 4 + 3] = Math.round(data.data[i * 4 + 3] * maskRef.current[i] / 255);
    if (background === 'solid') { ctx.fillStyle = backgroundColor; ctx.fillRect(0, 0, output.width, output.height); }
    const temp = document.createElement('canvas'); temp.width = output.width; temp.height = output.height; temp.getContext('2d')!.putImageData(data, 0, 0); ctx.drawImage(temp, 0, 0);
    downloadBlob(await canvasBlob(output, 'image/png'), `picses-${background === 'solid' ? 'background-replaced' : 'transparent-object'}.png`);
  };

  return <StudioFrame id="background" title="Background & Object Studio" subtitle="Remove a sampled background, then refine the mask with remove and restore brushes." onBack={onBack} onSave={save} actions={<button className="button button-primary button-small" disabled={!ready} onClick={exportResult}><Download size={15}/> Export PNG</button>}>
    <div className="background-workspace"><div className="background-canvas-panel"><div className="background-stage-head"><div><span className="eyebrow">WORKING CANVAS</span><strong>{sourceName || 'No source image'}</strong></div><span>{ready ? `${dimensions.width} × ${dimensions.height}px` : 'Waiting for upload'}</span></div>
      <div className="background-canvas-wrap">{ready ? <canvas ref={canvasRef} onPointerDown={event => { pushMaskHistory(); drawing.current = true; event.currentTarget.setPointerCapture(event.pointerId); paint(event); }} onPointerMove={paint} onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }} /> : <UploadBox onFiles={load} label="Choose an image" hint="Upload an image to start masking its background"/>}</div>
      <div className="background-canvas-actions"><button className={`tool-chip ${tool === 'remove' ? 'active' : ''}`} disabled={!ready} onClick={() => setTool('remove')}><Eraser size={15}/> Remove</button><button className={`tool-chip ${tool === 'restore' ? 'active' : ''}`} disabled={!ready} onClick={() => setTool('restore')}><Brush size={15}/> Restore</button><button className="tool-chip" disabled={!ready||!maskHistory.current.length} onClick={undoMask}>Undo</button><button className="tool-chip" disabled={!ready||!maskFuture.current.length} onClick={redoMask}>Redo</button><button className="tool-chip" disabled={!ready} onClick={reset}><RotateCcw size={15}/> Reset mask</button></div>
    </div>
    <div className="background-control-stack"><Panel title="Source image"><UploadBox onFiles={load} label={ready ? 'Replace image' : 'Upload image'} hint="PNG, JPG or WebP"/>{ready && <div className="file-row"><FileImage size={16}/><span>{sourceName}</span></div>}</Panel>
      <Panel title="Background removal" description="Color-key is one available technique; manual brush refinement is also available."><div className="background-key-row"><Pipette size={16}/><Field label="Color to remove"><TextInput type="color" value={key} onChange={e => setKey(e.target.value)}/></Field></div><Field label={`Color tolerance · ${tolerance}`}><input className="range" type="range" min="5" max="120" value={tolerance} onChange={e => setTolerance(+e.target.value)}/></Field><button className="button button-secondary full" disabled={!ready} onClick={() => { setTool('key'); applyKey(); }}>Apply color-key removal</button><div className="button-row"><button className="button button-ghost button-small" disabled={!ready} onClick={invertMask}>Invert mask</button><button className="button button-ghost button-small" disabled={!ready} onClick={softenMask}>Soften edge</button></div></Panel>
      <Panel title="Brush refinement"><Field label={`Brush size · ${brush}px`}><input className="range" type="range" min="4" max="180" value={brush} onChange={e => setBrush(+e.target.value)}/></Field><Field label={`Edge feather · ${feather}%`}><input className="range" type="range" min="0" max="90" step="5" value={feather} onChange={e => setFeather(+e.target.value)}/></Field><p className="helper-text">The soft brush fades mask changes toward its edge. This is manual pixel masking, not AI object recognition or automatic edge detection.</p></Panel>
      <Panel title="Output background"><div className="segmented-options"><button className={background === 'transparent' ? 'active' : ''} onClick={() => setBackground('transparent')}>Transparent</button><button className={background === 'solid' ? 'active' : ''} onClick={() => setBackground('solid')}>Solid color</button></div>{background === 'solid' && <Field label="Replacement color"><TextInput type="color" value={backgroundColor} onChange={e => setBackgroundColor(e.target.value)}/></Field>}</Panel>
    </div></div>
  </StudioFrame>;
}

type MockPreset = { label: string; kind: 'phone' | 'tablet' | 'laptop' | 'desktop' | 'watch'; ratio: number; radius: number };
const mockPresets: Record<string, MockPreset> = {
  iphone: { label: 'Phone · Modern', kind: 'phone', ratio: 0.48, radius: 34 },
  android: { label: 'Phone · Android', kind: 'phone', ratio: 0.49, radius: 28 },
  tablet: { label: 'Tablet', kind: 'tablet', ratio: 0.76, radius: 30 },
  laptop: { label: 'Laptop', kind: 'laptop', ratio: 1.55, radius: 18 },
  desktop: { label: 'Desktop monitor', kind: 'desktop', ratio: 1.5, radius: 16 },
  watch: { label: 'Smartwatch', kind: 'watch', ratio: 0.86, radius: 55 },
};

type ScenePoint={x:number;y:number};
function warpMockupTriangle(ctx:CanvasRenderingContext2D,source:HTMLCanvasElement,src:ScenePoint[],dst:ScenePoint[]){const [p0,p1,p2]=src,[q0,q1,q2]=dst;const det=p0.x*(p1.y-p2.y)+p1.x*(p2.y-p0.y)+p2.x*(p0.y-p1.y);if(Math.abs(det)<.0001)return;const solve=(v0:number,v1:number,v2:number)=>({a:(v0*(p1.y-p2.y)+v1*(p2.y-p0.y)+v2*(p0.y-p1.y))/det,c:(v0*(p2.x-p1.x)+v1*(p0.x-p2.x)+v2*(p1.x-p0.x))/det,e:(v0*(p1.x*p2.y-p2.x*p1.y)+v1*(p2.x*p0.y-p0.x*p2.y)+v2*(p0.x*p1.y-p1.x*p0.y))/det});const u=solve(q0.x,q1.x,q2.x),v=solve(q0.y,q1.y,q2.y);ctx.save();ctx.beginPath();ctx.moveTo(q0.x,q0.y);ctx.lineTo(q1.x,q1.y);ctx.lineTo(q2.x,q2.y);ctx.closePath();ctx.clip();ctx.setTransform(u.a,v.a,u.c,v.c,u.e,v.e);ctx.drawImage(source,0,0);ctx.restore();}
export function MockupStudio({ onBack,onSave,initialData }: { onBack: () => void; onSave:(name:string,data:string)=>void; initialData?:string }) {
  const restored=(()=>{try{return initialData?JSON.parse(initialData):null}catch{return null}})();
  const previewRef = useRef<HTMLCanvasElement>(null);
  const sceneDrag = useRef<{ x: number; y: number; offsetX: number; offsetY: number; scale: number } | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [fileName, setFileName] = useState(restored?.fileName||'');
  const [imageAssetId,setImageAssetId] = useState<string|undefined>(restored?.imageAssetId);
  const [device, setDevice] = useState(restored?.device||'iphone');
  const [frameColor, setFrameColor] = useState(restored?.frameColor||'#171923');
  const [background, setBackground] = useState(restored?.background||'#e9e5f4');
  const [fit, setFit] = useState<'cover' | 'contain'>(restored?.fit||'cover');
  const [zoom, setZoom] = useState(restored?.zoom||100);
  const [offsetX, setOffsetX] = useState(restored?.offsetX||0);
  const [offsetY, setOffsetY] = useState(restored?.offsetY||0);
  const [rotation, setRotation] = useState(restored?.rotation||0);
  const [perspective,setPerspective] = useState(restored?.perspective||0);
  const preset = mockPresets[device] || mockPresets.iphone;
  useEffect(()=>{if(restored?.imageData&&!restored?.imageAssetId){const image=new Image();image.onload=()=>setImage(image);image.src=restored.imageData;}},[]);
  useEffect(()=>{if(!imageAssetId)return;let cancelled=false;void db.assets.get(imageAssetId).then(async asset=>{if(!asset||cancelled)return;const data=await blobToDataUrl(asset.blob);const next=new Image();next.onload=()=>{if(!cancelled)setImage(next)};next.src=data});return()=>{cancelled=true}},[imageAssetId]);

  const drawScene = (canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const ratio = canvas.width / 600; ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, 600, 600); const bg = ctx.createLinearGradient(0, 0, 600, 600); bg.addColorStop(0, background); bg.addColorStop(1, '#ffffff'); ctx.fillStyle = bg; ctx.fillRect(0, 0, 600, 600);
    const baseW = preset.kind === 'phone' ? 210 : preset.kind === 'watch' ? 180 : preset.kind === 'laptop' || preset.kind === 'desktop' ? 390 : 310;
    const baseH = baseW / preset.ratio;
    const w = baseW, h = baseH, x = 300 - w / 2, y = 290 - h / 2;
    ctx.save(); ctx.translate(300, 290); ctx.rotate(rotation * Math.PI / 180); ctx.translate(-300, -290);
    ctx.save(); ctx.shadowColor = '#17182766'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 20; ctx.fillStyle = frameColor; ctx.beginPath(); ctx.roundRect(x, y, w, h, preset.radius); ctx.fill(); ctx.restore();
    let inset = preset.kind === 'phone' ? 10 : preset.kind === 'watch' ? 14 : 14;
    if (preset.kind === 'laptop' || preset.kind === 'desktop') inset = 12;
    const sx = x + inset, sy = y + inset, sw = w - inset * 2, sh = h - inset * 2;
    ctx.save(); ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, Math.max(5, preset.radius * .78)); ctx.clip();
    ctx.fillStyle = '#fff'; ctx.fillRect(sx, sy, sw, sh);
    if (image) {
      const art=document.createElement('canvas');art.width=Math.max(1,Math.round(sw));art.height=Math.max(1,Math.round(sh));const artCtx=art.getContext('2d');
      if(artCtx){const scale=(fit==='cover'?Math.max(art.width/image.width,art.height/image.height):Math.min(art.width/image.width,art.height/image.height))*zoom/100;const dw=image.width*scale,dh=image.height*scale;artCtx.drawImage(image,(art.width-dw)/2+offsetX,(art.height-dh)/2+offsetY,dw,dh);if(perspective>0){const inset=art.width*perspective/100;const src:ScenePoint[]=[{x:0,y:0},{x:art.width,y:0},{x:art.width,y:art.height},{x:0,y:art.height}];const dst:ScenePoint[]=[{x:sx+inset,y:sy},{x:sx+sw-inset,y:sy},{x:sx+sw,y:sy+sh},{x:sx,y:sy+sh}];warpMockupTriangle(ctx,art,[src[0],src[1],src[2]],[dst[0],dst[1],dst[2]]);warpMockupTriangle(ctx,art,[src[0],src[2],src[3]],[dst[0],dst[2],dst[3]])}else ctx.drawImage(art,sx,sy,sw,sh)}
    } else { ctx.fillStyle = '#e8e9ef'; ctx.fillRect(sx, sy, sw, sh); ctx.fillStyle = '#85899a'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Artwork preview', sx + sw / 2, sy + sh / 2); }
    ctx.restore();
    ctx.fillStyle = frameColor;
    if (preset.kind === 'phone') { ctx.beginPath(); ctx.roundRect(300 - w * .12, y + 3, w * .24, 6, 4); ctx.fill(); }
    if (preset.kind === 'watch') { ctx.fillRect(300 - 26, y - 42, 52, 43); ctx.fillRect(300 - 26, y + h - 1, 52, 43); }
    if (preset.kind === 'laptop') { ctx.beginPath(); ctx.moveTo(x - 24, y + h); ctx.lineTo(x + w + 24, y + h); ctx.lineTo(x + w + 42, y + h + 18); ctx.lineTo(x - 42, y + h + 18); ctx.closePath(); ctx.fill(); }
    if (preset.kind === 'desktop') { ctx.fillRect(292, y + h, 16, 65); ctx.beginPath(); ctx.roundRect(240, y + h + 60, 120, 12, 6); ctx.fill(); }
    ctx.restore();
  };
  useEffect(() => { const canvas = previewRef.current; if (canvas) drawScene(canvas); }, [image, device, frameColor, background, fit, zoom, offsetX, offsetY, rotation, perspective]);
  const save=async()=>{let imageData='';if(image){const c=document.createElement('canvas');c.width=image.width;c.height=image.height;c.getContext('2d')!.drawImage(image,0,0);imageData=c.toDataURL('image/png');}onSave(fileName||'Mockup project',JSON.stringify({fileName,device,frameColor,background,fit,zoom,offsetX,offsetY,rotation,perspective,imageData,imageAssetId,version:1}));};
  const exportMockup = async () => { const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 1200; drawScene(canvas); downloadBlob(await canvasBlob(canvas), 'picses-mockup.png'); };
  const load = async (files: FileList) => { const file = files[0]; if (!file) return; setImage(await fileToImage(file)); setImageAssetId(undefined); setFileName(file.name); setZoom(100); setOffsetX(0); setOffsetY(0); };
  useEffect(()=>{const onAsset=(event:Event)=>{const detail=(event as CustomEvent<{data:string;name:string;assetId?:string}>).detail;if(!detail?.data)return;const next=new Image();next.onload=()=>{setImage(next);setImageAssetId(detail.assetId);setFileName(detail.name||'Library artwork');setZoom(100);setOffsetX(0);setOffsetY(0)};next.src=detail.data};window.addEventListener('picses:asset-picked',onAsset);return()=>window.removeEventListener('picses:asset-picked',onAsset)},[]);
  const beginSceneDrag = (event: React.PointerEvent<HTMLCanvasElement>) => { if (!image) return; const rect = event.currentTarget.getBoundingClientRect(); sceneDrag.current = { x: event.clientX, y: event.clientY, offsetX, offsetY, scale: 600 / Math.max(1, rect.width) }; event.currentTarget.setPointerCapture(event.pointerId); };
  const moveSceneDrag = (event: React.PointerEvent<HTMLCanvasElement>) => { const drag = sceneDrag.current; if (!drag) return; const dx = (event.clientX - drag.x) * drag.scale, dy = (event.clientY - drag.y) * drag.scale; setOffsetX(Math.max(-300, Math.min(300, drag.offsetX + dx))); setOffsetY(Math.max(-300, Math.min(300, drag.offsetY + dy))); };
  const endSceneDrag = () => { sceneDrag.current = null; };

  return <StudioFrame id="mockup" title="Mockup Studio" subtitle="Compose a device scene and export the same artwork placement shown in the preview." onBack={onBack} onSave={save} actions={<button className="button button-primary button-small" disabled={!image} onClick={exportMockup}><Download size={15}/> Export scene</button>}>
    <div className="mockup-workspace"><div className="mockup-canvas-panel"><div className="mockup-scene-head"><div><span className="eyebrow">SCENE CANVAS</span><strong>{preset.label}</strong></div><span>1200 × 1200 px export</span></div><div className="mockup-canvas-wrap"><canvas ref={previewRef} width={600} height={600} onPointerDown={beginSceneDrag} onPointerMove={moveSceneDrag} onPointerUp={endSceneDrag} onPointerCancel={endSceneDrag} aria-label="Drag to reposition artwork on the device screen"/></div><div className="mockup-canvas-foot"><span>{fileName || 'No artwork loaded'}</span><button className="tool-chip" onClick={() => { setRotation(0); setZoom(100); setOffsetX(0); setOffsetY(0); }}><RotateCcw size={14}/> Reset artwork</button></div></div>
      <div className="mockup-controls"><Panel title="Artwork"><UploadBox onFiles={load} label={image ? 'Replace artwork' : 'Upload artwork'} hint="PNG, JPG or WebP"/>{fileName && <div className="file-row"><FileImage size={15}/><span>{fileName}</span></div>}<Field label="Artwork fitting"><Select value={fit} onChange={e => setFit(e.target.value as 'cover' | 'contain')}><option value="cover">Fill screen</option><option value="contain">Fit entire artwork</option></Select></Field><Field label={`Zoom · ${zoom}%`}><input className="range" type="range" min="50" max="180" value={zoom} onChange={e => setZoom(+e.target.value)}/></Field><div className="two-fields"><Field label={`Position X · ${offsetX}px`}><input className="range" type="range" min="-120" max="120" value={offsetX} onChange={e => setOffsetX(+e.target.value)}/></Field><Field label={`Position Y · ${offsetY}px`}><input className="range" type="range" min="-120" max="120" value={offsetY} onChange={e => setOffsetY(+e.target.value)}/></Field></div></Panel>
        <Panel title="Device & scene"><Field label="Device preset"><Select value={device} onChange={e => setDevice(e.target.value)}>{Object.entries(mockPresets).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}</Select></Field><div className="two-fields"><Field label="Frame color"><TextInput type="color" value={frameColor} onChange={e => setFrameColor(e.target.value)}/></Field><Field label="Scene background"><TextInput type="color" value={background} onChange={e => setBackground(e.target.value)}/></Field></div><Field label={`Scene rotation · ${rotation}°`}><input className="range" type="range" min="-18" max="18" value={rotation} onChange={e => setRotation(+e.target.value)}/></Field><Field label={`Screen perspective · ${perspective}%`}><input className="range" type="range" min="0" max="24" value={perspective} onChange={e => setPerspective(+e.target.value)}/></Field><p className="helper-text">The artwork is mapped through a two-triangle screen mesh, narrowing the top edge to suggest perspective. It is a customizable scene effect, not a manufacturer-accurate device mask.</p></Panel>
      </div>
    </div>
  </StudioFrame>;
}
