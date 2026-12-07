import { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { Download, FileImage, Trash2, CheckSquare, Square, Eye, Scaling } from 'lucide-react';
import StudioFrame, { Panel, UploadBox } from '../components/StudioFrame';
import { Field, Select, TextInput } from '../components/Field';
import { blobToDataUrl, canvasBlob, db, downloadBlob, fileToImage, readFileAsDataURL } from '../lib/storage';

type ResizeItem = { id: string; file: File; url: string; width?: number; height?: number; selected: boolean; assetId?: string };
const id = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export default function ResizeStudio({ onBack,onSave,initialData }: { onBack: () => void; onSave:(name:string,data:string)=>void; initialData?:string }) {
  const restored=(()=>{try{return initialData?JSON.parse(initialData):null}catch{return null}})();
  const [items, setItems] = useState<ResizeItem[]>([]);
  const [activeId, setActiveId] = useState('');
  const [width, setWidth] = useState(restored?.width||1080);
  const [height, setHeight] = useState(restored?.height||1080);
  const [format, setFormat] = useState(restored?.format||'image/png');
  const [quality, setQuality] = useState(restored?.quality||0.9);
  const [keep, setKeep] = useState(restored?.keep??true);
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const urls = useRef<string[]>([]);
  const selectedItems = items.filter(item => item.selected);
  const active = items.find(item => item.id === activeId) || items[0];
  const activeWidth = active?.width ?? width;
  const activeHeight = active?.height ?? height;

  useEffect(() => () => { urls.current.forEach(url => URL.revokeObjectURL(url)); }, []);
  useEffect(()=>{if(!Array.isArray(restored?.items))return;let cancelled=false;void Promise.all(restored.items.map(async(item:any)=>{const linked=item.assetId?await db.assets.get(item.assetId):undefined;const blob=linked?.blob||await(await fetch(item.data)).blob();const file=new File([blob],linked?.name||item.name,{type:blob.type||'image/png'});const url=URL.createObjectURL(file);urls.current.push(url);return{id:item.id||id(),file,url,width:item.width,height:item.height,selected:item.selected!==false,assetId:item.assetId}})).then(rows=>{if(!cancelled){setItems(rows);setActiveId(restored.activeId||rows[0]?.id||'')}});return()=>{cancelled=true}},[]);
  useEffect(() => {
    let cancelled = false;
    const canvas = previewRef.current;
    if (!canvas || !active) return;
    const render = async () => {
      try {
        const image = await fileToImage(active.file); if (cancelled) return;
        const outWidth = Math.max(1, active.width ?? width);
        const outHeight = Math.max(1, keep ? Math.round(image.height * outWidth / image.width) : active.height ?? height);
        canvas.width = 360; canvas.height = 230;
        const ctx = canvas.getContext('2d'); if (!ctx) return;
        ctx.fillStyle = '#f4f5f8'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        const scale = Math.min(canvas.width / outWidth, canvas.height / outHeight);
        const drawWidth = outWidth * scale, drawHeight = outHeight * scale;
        ctx.drawImage(image, (canvas.width - drawWidth) / 2, (canvas.height - drawHeight) / 2, drawWidth, drawHeight);
      } catch { /* A broken source image should not prevent the rest of the batch from being edited. */ }
    };
    void render(); return () => { cancelled = true; };
  }, [activeId, active?.id, active?.width, active?.height, width, height, keep]);

  const save=async()=>{const saved=await Promise.all(items.map(async item=>({id:item.id,name:item.file.name,width:item.width,height:item.height,selected:item.selected,assetId:item.assetId,data:await readFileAsDataURL(item.file)})));onSave('Resize batch',JSON.stringify({items:saved,activeId,width,height,format,quality,keep,version:1}));};
  const add = (list: FileList) => {
    const incoming = Array.from(list).filter(file => file.type.startsWith('image/'));
    const next = incoming.map(file => { const url = URL.createObjectURL(file); urls.current.push(url); return { id: id(), file, url, selected: true }; });
    setItems(old => [...old.map(item => ({ ...item, selected: false })), ...next]);
    if (next[0]) setActiveId(next[0].id);
  };
  useEffect(()=>{const onAsset=(event:Event)=>{const detail=(event as CustomEvent<{data:string;name:string;type:string;assetId?:string}>).detail;if(!detail?.data)return;void(async()=>{const blob=await(await fetch(detail.data)).blob();const file=new File([blob],detail.name||'library-image.png',{type:blob.type||detail.type||'image/png'});const url=URL.createObjectURL(file);urls.current.push(url);const item={id:id(),file,url,selected:true,assetId:detail.assetId};setItems(old=>[...old.map(v=>({...v,selected:false})),item]);setActiveId(item.id)})()};window.addEventListener('picses:asset-picked',onAsset);return()=>window.removeEventListener('picses:asset-picked',onAsset)},[]);
  const remove = (itemId: string) => {
    const removed = items.find(item => item.id === itemId);
    if (removed) URL.revokeObjectURL(removed.url);
    setItems(old => old.filter(item => item.id !== itemId));
    setActiveId(old => old === itemId ? (items.find(item => item.id !== itemId)?.id || '') : old);
  };
  const updateActive = (changes: Partial<ResizeItem>) => { if (active) setItems(old => old.map(item => item.id === active.id ? { ...item, ...changes } : item)); };
  const choosePreset = (w: number, h: number) => { setWidth(w); setHeight(h); setKeep(false); if (active) updateActive({ width: w, height: h }); };
  const selectAll = (selected: boolean) => setItems(old => old.map(item => ({ ...item, selected })));
  const convert = async () => {
    const queue = selectedItems; if (!queue.length) return;
    setBusy(true);
    try {
      const zip = new JSZip();
      for (const item of queue) {
        const image = await fileToImage(item.file);
        const outputWidth = Math.max(1, Math.min(12000, item.width ?? width));
        const outputHeight = Math.max(1, Math.min(12000, keep ? Math.round(image.height * outputWidth / image.width) : item.height ?? height));
        const canvas = document.createElement('canvas'); canvas.width = outputWidth; canvas.height = outputHeight;
        const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas is unavailable.');
        if (format === 'image/jpeg') { context.fillStyle = '#ffffff'; context.fillRect(0, 0, outputWidth, outputHeight); }
        context.drawImage(image, 0, 0, outputWidth, outputHeight);
        const blob = await canvasBlob(canvas, format, quality);
        const extension = format.split('/')[1].replace('jpeg', 'jpg');
        zip.file(`${item.file.name.replace(/\.[^.]+$/, '')}-${outputWidth}x${outputHeight}.${extension}`, blob);
      }
      downloadBlob(await zip.generateAsync({ type: 'blob' }), 'picses-resized-images.zip');
    } catch (error) { alert(error instanceof Error ? error.message : 'Conversion failed'); }
    finally { setBusy(false); }
  };
  const estimatedOutput = useMemo(() => active ? `${activeWidth} × ${keep ? 'auto' : activeHeight}px` : '—', [active, activeWidth, activeHeight, keep]);

  return <StudioFrame id="resize" title="Resize Studio" subtitle="Preview output dimensions, tune individual images and batch-export the selected queue." onBack={onBack} onSave={save} actions={<button className="button button-primary button-small" disabled={!selectedItems.length || busy} onClick={convert}><Download size={15}/>{busy ? 'Processing…' : `Export ${selectedItems.length || ''} selected`}</button>}>
    <div className="resize-workspace">
      <div className="resize-queue-panel"><div className="resize-queue-head"><div><span className="eyebrow">IMAGE QUEUE</span><strong>{items.length} images · {selectedItems.length} selected</strong></div><div><button className="tool-chip" onClick={() => selectAll(true)}><CheckSquare size={14}/> All</button><button className="tool-chip" onClick={() => selectAll(false)}><Square size={14}/> None</button></div></div>
        <UploadBox onFiles={add} multiple label="Add images to queue" hint="Select PNG, JPG or WebP files for batch processing"/>
        {items.length ? <div className="resize-image-grid">{items.map(item => <article key={item.id} className={`resize-image-card ${active?.id === item.id ? 'active' : ''}`}><button className="resize-image-select" onClick={() => setActiveId(item.id)}><img src={item.url} alt=""/><span>{item.file.name}</span></button><div className="resize-image-actions"><label><input type="checkbox" checked={item.selected} onChange={e => setItems(old => old.map(row => row.id === item.id ? { ...row, selected: e.target.checked } : row))}/> Include</label><button className="mini-icon" title="Remove image" onClick={() => remove(item.id)}><Trash2 size={14}/></button></div></article>)}</div> : <div className="resize-empty-queue">Your images will appear here. Select one to edit its dimensions, or select a batch to export multiple files together.</div>}
      </div>
      <div className="resize-side-stack"><Panel title="Live output preview" description={active ? active.file.name : 'Choose an image from the queue'}><div className="resize-preview-stage">{active ? <canvas ref={previewRef} width={360} height={230}/> : <div className="empty-state"><Eye size={22}/>Preview will appear here.</div>}</div><div className="stat-line"><span>Output dimensions</span><strong>{estimatedOutput}</strong></div></Panel>
        <Panel title="Resize settings"><div className="resize-presets"><button onClick={() => choosePreset(512, 512)}>Square</button><button onClick={() => choosePreset(1080, 1350)}>Portrait</button><button onClick={() => choosePreset(1080, 1920)}>Story</button><button onClick={() => choosePreset(1920, 1080)}>Landscape</button></div><div className="two-fields"><Field label="Width (px)"><TextInput type="number" min="1" max="12000" value={activeWidth} onChange={e => updateActive({ width: Math.max(1, Math.min(12000, +e.target.value || 1))})}/></Field><Field label="Height (px)"><TextInput type="number" min="1" max="12000" disabled={keep} value={activeHeight} onChange={e => updateActive({ height: Math.max(1, Math.min(12000, +e.target.value || 1))})}/></Field></div><label className="check-row"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)}/> Lock aspect ratio</label><p className="helper-text">Dimension changes apply to the currently active image. Images without individual overrides use the default dimensions.</p><Field label="Output format"><Select value={format} onChange={e => setFormat(e.target.value)}><option value="image/png">PNG</option><option value="image/jpeg">JPG</option><option value="image/webp">WebP</option></Select></Field><Field label={`Quality · ${Math.round(quality * 100)}%`}><input className="range" type="range" min="0.2" max="1" step="0.05" value={quality} onChange={e => setQuality(+e.target.value)}/></Field><button className="button button-primary full" disabled={!selectedItems.length || busy} onClick={convert}><Download size={15}/> {busy ? 'Processing batch…' : 'Resize selected images'}</button></Panel></div>
    </div>
  </StudioFrame>;
}
