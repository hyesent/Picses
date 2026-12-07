import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download, FileCode2, Upload, MousePointer2, Square, Circle, Type, PenTool,
  Copy, Trash2, Layers3, Palette, Move, ChevronUp, ChevronDown,
} from 'lucide-react';
import StudioFrame from '../components/StudioFrame';
import { Field, TextInput } from '../components/Field';
import { blobToDataUrl, db, downloadBlob, downloadText } from '../lib/storage';
import { useAutoSaveProject } from '../lib/useAutoSaveProject';

const starter = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
  <defs><linearGradient id="g" x1="0" x2="1"><stop stop-color="#8b5cf6"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>
  <rect width="800" height="500" rx="48" fill="#171923"/>
  <circle cx="400" cy="220" r="120" fill="url(#g)"/>
  <text x="400" y="410" text-anchor="middle" font-size="52" font-family="Arial" fill="white">Picses SVG</text>
</svg>`;
const editableSelector = 'rect,circle,ellipse,line,path,polygon,polyline,text,image,use';
function parseSvg(raw: string): XMLDocument | null {
  const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
  return doc.querySelector('parsererror') || doc.documentElement.tagName.toLowerCase() !== 'svg' ? null : doc;
}
function sanitizeSvg(raw: string) {
  try {
    const doc = parseSvg(raw); if (!doc) return '';
    doc.querySelectorAll('script,style,foreignObject,iframe,object,embed,audio,video').forEach(node => node.remove());
    doc.querySelectorAll('*').forEach(node => {
      for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase(), value = attr.value.trim();
        if (name.startsWith('on') || name === 'data-picses-node') node.removeAttribute(attr.name);
        else if ((name === 'href' || name === 'xlink:href') && value && !value.startsWith('#') && !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(value)) node.removeAttribute(attr.name);
        else if (name === 'style' && /(expression\s*\(|javascript:|@import|url\s*\()/i.test(value)) node.removeAttribute(attr.name);
        else if (/javascript:|vbscript:/i.test(value)) node.removeAttribute(attr.name);
      }
    });
    return new XMLSerializer().serializeToString(doc.documentElement);
  } catch { return ''; }
}
function editableMarkup(raw: string) {
  const doc = parseSvg(sanitizeSvg(raw)); if (!doc) return '';
  Array.from(doc.querySelectorAll(editableSelector)).forEach((node, index) => node.setAttribute('data-picses-node', String(index)));
  return new XMLSerializer().serializeToString(doc.documentElement);
}
function updateNode(raw: string, index: number, update: (node: Element, doc: XMLDocument) => void) {
  const doc = parseSvg(raw); if (!doc) return raw;
  const node = Array.from(doc.querySelectorAll(editableSelector))[index]; if (!node) return raw;
  update(node, doc);
  doc.querySelectorAll('[data-picses-node]').forEach(el => el.removeAttribute('data-picses-node'));
  return new XMLSerializer().serializeToString(doc.documentElement);
}
function selectedNode(raw: string, index: number) {
  const doc = parseSvg(raw); return doc ? Array.from(doc.querySelectorAll(editableSelector))[index] || null : null;
}
function moveNode(raw: string, index: number, dx: number, dy: number, originalTransform: string) {
  return updateNode(raw, index, node => node.setAttribute('transform', `translate(${dx} ${dy}) ${originalTransform}`.trim()));
}

export default function SvgStudio({ onBack, onSave, initialData }: { onBack: () => void; onSave: (name: string, data: string) => void; initialData?: string }) {
  const parsed = useMemo(() => { try { return initialData ? JSON.parse(initialData) : null; } catch { return null; } }, [initialData]);
  const [code, setCode] = useState<string>(parsed?.code || starter);
  const [filename, setFilename] = useState(parsed?.filename || 'my-artwork.svg');
  const [bg, setBg] = useState(parsed?.bg || 'transparent');
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<'visual' | 'source'>('visual');
  const [selected, setSelected] = useState<number | null>(null);
  const [showLayers, setShowLayers] = useState(false);
  const [drawer, setDrawer] = useState<'fill' | 'stroke' | 'size' | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ index: number; x: number; y: number; transform: string; code: string } | null>(null);
  const safe = useMemo(() => sanitizeSvg(code), [code]);
  const visual = useMemo(() => editableMarkup(safe), [safe]);
  const valid = !!safe && safe.startsWith('<svg') && safe.includes('</svg>');
  const elements = useMemo(() => { const doc = parseSvg(safe); return doc ? Array.from(doc.querySelectorAll(editableSelector)) : []; }, [safe]);
  const active = selected === null ? null : selectedNode(code, selected);
  const attr = (name: string, fallback: string) => active?.getAttribute(name) || fallback;
  const projectData=JSON.stringify({ code: safe, filename, bg });
  useEffect(()=>{const onAsset=(event:Event)=>{const detail=(event as CustomEvent<{data:string;name:string;type:string;assetId?:string}>).detail;if(!detail?.data)return;if(/svg/i.test(detail.type+' '+detail.name)){void fetch(detail.data).then(r=>r.text()).then(raw=>{const clean=sanitizeSvg(raw);if(clean){setCode(clean);setFilename(detail.name||'library-artwork.svg');setSelected(null);setMessage('SVG asset opened in the visual editor.')}})}else{const doc=parseSvg(code);if(!doc)return;const root=doc.documentElement;const image=doc.createElementNS('http://www.w3.org/2000/svg','image');image.setAttribute('href',detail.data);image.setAttribute('x','200');image.setAttribute('y','120');image.setAttribute('width','400');image.setAttribute('height','260');image.setAttribute('preserveAspectRatio','xMidYMid meet');if(detail.assetId)image.setAttribute('data-picses-asset-id',detail.assetId);root.appendChild(image);setCode(new XMLSerializer().serializeToString(root));setSelected(Array.from(root.querySelectorAll(editableSelector)).length-1);setMessage('Image asset inserted into the SVG.') }};const onFont=(event:Event)=>{const family=(event as CustomEvent<{family:string}>).detail?.family;if(!family)return;const doc=parseSvg(code);if(!doc)return;const node=doc.querySelector('[data-picses-node] text')||doc.querySelector('text');if(node){node.setAttribute('font-family',family);setCode(new XMLSerializer().serializeToString(doc));setMessage(`${family} applied to SVG text.`)}};window.addEventListener('picses:asset-picked',onAsset);window.addEventListener('picses:font-picked',onFont);return()=>{window.removeEventListener('picses:asset-picked',onAsset);window.removeEventListener('picses:font-picked',onFont)}},[code]);
  useEffect(()=>{let cancelled=false;void(async()=>{const doc=parseSvg(code);if(!doc)return;let changed=false;for(const node of Array.from(doc.querySelectorAll('image[data-picses-asset-id]'))){const id=node.getAttribute('data-picses-asset-id');if(!id)continue;const asset=await db.assets.get(id);if(asset&&!cancelled){node.setAttribute('href',await blobToDataUrl(asset.blob));changed=true}}if(changed&&!cancelled)setCode(new XMLSerializer().serializeToString(doc.documentElement))})();return()=>{cancelled=true}},[]);
  const save = () => onSave(filename.replace(/\.svg$/i, '') || 'SVG project', projectData);
  useAutoSaveProject(filename.replace(/\.svg$/i,'')||'SVG project',projectData,onSave);
  const open = async (files: FileList) => { const file = files[0]; if (!file) return; setFilename(file.name); setCode(await file.text()); setSelected(null); setMessage('SVG source loaded.'); };
  const addShape = (kind: 'rect' | 'circle' | 'text' | 'polyline') => {
    const doc = parseSvg(code); if (!doc) { setMessage('Correct the SVG source before adding objects.'); return; }
    const root = doc.documentElement; const ns = 'http://www.w3.org/2000/svg'; const node = doc.createElementNS(ns, kind);
    if (kind === 'rect') { node.setAttribute('x', '300'); node.setAttribute('y', '170'); node.setAttribute('width', '180'); node.setAttribute('height', '120'); node.setAttribute('rx', '12'); node.setAttribute('fill', '#8b5cf6'); }
    if (kind === 'circle') { node.setAttribute('cx', '400'); node.setAttribute('cy', '250'); node.setAttribute('r', '75'); node.setAttribute('fill', '#22d3ee'); }
    if (kind === 'text') { node.setAttribute('x', '400'); node.setAttribute('y', '280'); node.setAttribute('text-anchor', 'middle'); node.setAttribute('font-size', '42'); node.setAttribute('font-family', 'Arial'); node.setAttribute('fill', '#ffffff'); node.textContent = 'Your text'; }
    if (kind === 'polyline') { node.setAttribute('points', '320,300 400,190 480,300'); node.setAttribute('fill', 'none'); node.setAttribute('stroke', '#8b5cf6'); node.setAttribute('stroke-width', '12'); node.setAttribute('stroke-linecap', 'round'); node.setAttribute('stroke-linejoin', 'round'); }
    root.appendChild(node); setCode(new XMLSerializer().serializeToString(root)); setSelected(elements.length); setDrawer('fill'); setMessage(`${kind} added to the SVG.`);
  };
  const pointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as Element; const hit = target.closest?.('[data-picses-node]') as SVGElement | null; if (!hit) { setSelected(null); return; }
    const index = Number(hit.getAttribute('data-picses-node')); const svg = hit.ownerSVGElement; const matrix = svg?.getScreenCTM(); if (!svg || !matrix || Number.isNaN(index)) return;
    const point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY; const mapped = point.matrixTransform(matrix.inverse());
    setSelected(index); dragRef.current = { index, x: mapped.x, y: mapped.y, transform: hit.getAttribute('transform') || '', code };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const pointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current; if (!drag) return;
    const root = canvasRef.current?.querySelector('svg'); const matrix = root?.getScreenCTM(); if (!root || !matrix) return;
    const point = root.createSVGPoint(); point.x = event.clientX; point.y = event.clientY; const mapped = point.matrixTransform(matrix.inverse());
    setCode(moveNode(drag.code, drag.index, mapped.x - drag.x, mapped.y - drag.y, drag.transform));
  };
  const pointerUp = () => { dragRef.current = null; };
  const setAttribute = (name: string, value: string) => { if (selected !== null) setCode(raw => updateNode(raw, selected, node => node.setAttribute(name, value))); };
  const setTextContent = (value: string) => { if (selected !== null) setCode(raw => updateNode(raw, selected, node => { node.textContent = value; })); }
  const activeTag = active?.tagName.toLowerCase() || '';
  const geometryFields = activeTag === 'circle' ? ['cx','cy','r'] : activeTag === 'ellipse' ? ['cx','cy','rx','ry'] : activeTag === 'line' ? ['x1','y1','x2','y2'] : ['path','polyline','polygon'].includes(activeTag) ? [] : ['x','y','width','height'];
  const duplicate = () => { if (selected === null) return; setCode(raw => updateNode(raw, selected, (node) => { const clone = node.cloneNode(true); node.parentNode?.insertBefore(clone, node.nextSibling); })); setMessage('Object duplicated.'); };
  const remove = () => { if (selected === null) return; setCode(raw => updateNode(raw, selected, node => node.remove())); setSelected(null); setMessage('Object removed.'); };
  const reorder = (direction: -1 | 1) => { if (selected === null) return; setCode(raw => updateNode(raw, selected, node => { const sibling = direction < 0 ? node.previousElementSibling : node.nextElementSibling; if (sibling) direction < 0 ? node.parentNode?.insertBefore(node, sibling) : node.parentNode?.insertBefore(sibling, node); })); setSelected(direction < 0 ? Math.max(0, selected - 1) : Math.min(elements.length - 1, selected + 1)); };
  const convert = async (type: 'image/png' | 'image/jpeg' | 'image/webp') => {
    try {
      const blob = new Blob([safe], { type: 'image/svg+xml' }), url = URL.createObjectURL(blob);
      try {
        const img = new Image(); await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('SVG could not be rendered')); img.src = url; });
        const dim = safe.match(/viewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)/i);
        const width = Number(safe.match(/\bwidth=["']([\d.]+)/i)?.[1] || dim?.[1] || 800), height = Number(safe.match(/\bheight=["']([\d.]+)/i)?.[1] || dim?.[2] || 500);
        const canvas = document.createElement('canvas'); canvas.width = Math.min(4096, Math.max(1, width)); canvas.height = Math.min(4096, Math.max(1, height));
        const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas is unavailable.');
        if (type === 'image/jpeg') { context.fillStyle = bg === 'transparent' ? '#ffffff' : bg; context.fillRect(0, 0, canvas.width, canvas.height); }
        context.drawImage(img, 0, 0, canvas.width, canvas.height);
        const output = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blobValue => blobValue ? resolve(blobValue) : reject(new Error('Export failed')), type, .92));
        downloadBlob(output, filename.replace(/\.svg$/i, '') + '.' + type.split('/')[1].replace('jpeg', 'jpg')); setMessage(`Exported ${type.split('/')[1].toUpperCase()}.`);
      } finally { URL.revokeObjectURL(url); }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to convert SVG'); }
  };

  return <StudioFrame id="svg" title="SVG Studio" subtitle="Select and move vector objects visually, tune their properties, or switch to source editing." onBack={onBack} onSave={save} actions={<><label className="button button-ghost button-small svg-upload-action"><Upload size={14}/> Open SVG<input type="file" accept=".svg,image/svg+xml" onChange={event => event.target.files && open(event.target.files)}/></label><button className="button button-primary button-small" disabled={!valid} onClick={() => downloadText(safe, filename, 'image/svg+xml')}><Download size={14}/> Export SVG</button></>}>
    <div className="svg-creative-workspace">
      <div className="svg-workbench-bar"><div className="svg-file-meta"><span className="svg-file-icon"><FileCode2 size={16}/></span><div><strong>{filename}</strong><small>{valid ? `${elements.length} editable vector objects` : 'Check SVG markup'}</small></div></div><div className="svg-workbench-tools"><span className={`svg-validity ${valid ? 'is-valid' : 'is-invalid'}`}><span/>{valid ? 'Valid SVG' : 'Invalid markup'}</span><div className="svg-mode-switch"><button className={mode === 'visual' ? 'active' : ''} onClick={() => setMode('visual')}>Visual</button><button className={mode === 'source' ? 'active' : ''} onClick={() => setMode('source')}>Source</button></div></div></div>
      {mode === 'visual' ? <>
        <div className="svg-visual-canvas-wrap"><div className="svg-visual-canvas" ref={canvasRef} style={{ background: bg === 'transparent' ? 'repeating-conic-gradient(#e7e9ef 0% 25%,#fff 0% 50%) 50% / 20px 20px' : bg }} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} dangerouslySetInnerHTML={{ __html: visual || '<div class="svg-invalid-state">Unable to render this SVG.</div>' }}/></div>
        <div className="svg-main-toolbar"><button onClick={() => setSelected(null)} className={selected === null ? 'active' : ''}><MousePointer2 size={18}/><span>Select</span></button><button onClick={() => addShape('rect')}><Square size={18}/><span>Rectangle</span></button><button onClick={() => addShape('circle')}><Circle size={18}/><span>Circle</span></button><button onClick={() => addShape('text')}><Type size={18}/><span>Text</span></button><button onClick={() => addShape('polyline')}><PenTool size={18}/><span>Path</span></button><button onClick={() => setShowLayers(v => !v)} className={showLayers ? 'active' : ''}><Layers3 size={18}/><span>Layers</span></button><button onClick={() => setMode('source')}><FileCode2 size={18}/><span>Source</span></button></div>
        {active && <div className="svg-context-panel"><div className="svg-context-heading"><strong>{active.tagName.toLowerCase()} selected</strong><span>Drag on the canvas to reposition</span></div><div className="svg-context-controls"><label>Fill<input type="color" value={/^#[0-9a-f]{6}$/i.test(attr('fill', '#8b5cf6')) ? attr('fill', '#8b5cf6') : '#8b5cf6'} onChange={e => setAttribute('fill', e.target.value)}/></label><label>Stroke<input type="color" value={/^#[0-9a-f]{6}$/i.test(attr('stroke', '#171923')) ? attr('stroke', '#171923') : '#171923'} onChange={e => setAttribute('stroke', e.target.value)}/></label><label>Stroke width<input type="number" min="0" max="100" value={attr('stroke-width', '0')} onChange={e => setAttribute('stroke-width', e.target.value)}/></label>{active.tagName.toLowerCase()==='text'&&<><label className="svg-text-edit">Text content<input type="text" value={active.textContent||''} onChange={e=>setTextContent(e.target.value)}/></label><label>Font size<input type="number" min="1" max="300" value={attr('font-size','32')} onChange={e=>setAttribute('font-size',e.target.value)}/></label><label>Font family<input type="text" value={attr('font-family','Arial')} onChange={e=>setAttribute('font-family',e.target.value)}/></label></>}{['polyline','polygon'].includes(active.tagName.toLowerCase())&&<label className="svg-text-edit">Anchor points (x,y)<input type="text" value={attr('points','')} onChange={e=>setAttribute('points',e.target.value)}/></label>}{active.tagName.toLowerCase()==='path'&&<label className="svg-text-edit">Path data<input type="text" value={attr('d','')} onChange={e=>setAttribute('d',e.target.value)}/></label>}<button onClick={() => setDrawer(drawer === 'size' ? null : 'size')}><Move size={15}/> Geometry</button><button onClick={duplicate}><Copy size={15}/> Duplicate</button><button onClick={() => reorder(-1)} title="Move earlier"><ChevronUp size={15}/></button><button onClick={() => reorder(1)} title="Move later"><ChevronDown size={15}/></button><button className="danger" onClick={remove}><Trash2 size={15}/> Delete</button></div></div>}
        {drawer === 'size' && active && <div className="svg-size-drawer"><strong>Object geometry</strong><div className="two-fields">{geometryFields.map(name => <Field key={name} label={name}><TextInput type="number" value={attr(name, '')} onChange={e => setAttribute(name, e.target.value)}/></Field>)}</div><p className="helper-text">Geometry fields are editable when the selected SVG element uses x/y/width/height attributes. Path data and polyline anchor coordinates are editable in the contextual controls; complex Bézier control handles remain available in Source mode.</p></div>}
        {showLayers && <div className="svg-layer-list"><div className="svg-context-heading"><strong>Vector objects</strong><span>Topmost objects appear last</span></div>{elements.map((node, index) => <button key={`${index}-${node.tagName}`} className={selected === index ? 'selected' : ''} onClick={() => setSelected(index)}><span>{index + 1}</span><strong>{node.tagName.toLowerCase()}</strong><small>{node.getAttribute('id') || node.getAttribute('aria-label') || ''}</small></button>)}</div>}
      </> : <div className="svg-source-workspace"><div className="svg-source-head"><strong>SVG source editor</strong><span>{code.split('\n').length} lines · {code.length.toLocaleString()} characters</span></div><textarea className="code-editor svg-code-editor" spellCheck={false} value={code} onChange={e => { setCode(e.target.value); setSelected(null); }} aria-label="SVG source code"/><div className="svg-source-foot"><span>Changes update the visual workspace when you switch back.</span><button className="button button-secondary button-small" onClick={() => setMode('visual')}>Back to visual editor</button></div></div>}
      <div className="svg-export-strip"><div><strong>Export artwork</strong><small>Preserves the sanitized SVG source for vector output.</small></div><div className="svg-export-buttons"><button className="button button-secondary button-small" disabled={!valid} onClick={() => convert('image/png')}>PNG</button><button className="button button-secondary button-small" disabled={!valid} onClick={() => convert('image/webp')}>WebP</button><button className="button button-secondary button-small" disabled={!valid} onClick={() => convert('image/jpeg')}>JPG</button></div></div>
      {message && <p className="svg-message">{message}</p>}
    </div>
  </StudioFrame>;
}
