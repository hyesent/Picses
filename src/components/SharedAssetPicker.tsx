import { useEffect, useMemo, useState } from 'react';
import { Check, FileImage, FolderOpen, Search, Type, X } from 'lucide-react';
import type { AssetRecord } from '../types';
import { activateFontAsset, blobToDataUrl, listAssets } from '../lib/storage';

export default function SharedAssetPicker({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<AssetRecord[]>([]);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | 'images' | 'vectors' | 'fonts'>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => { void listAssets().then(setItems); }, []);
  useEffect(() => { const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose()};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[onClose]);
  const filtered = useMemo(() => items.filter(item => {
    const isFont = /\.(woff2?|ttf|otf)$/i.test(item.name) || /font/i.test(item.type);
    const isVector = /svg/i.test(item.type + item.name);
    const isImage = item.type.startsWith('image/') || isVector;
    const matches = kind === 'all' || (kind === 'fonts' ? isFont : kind === 'vectors' ? isVector : kind === 'images' ? isImage && !isVector : true);
    return matches && `${item.name} ${item.collection || ''} ${(item.tags || []).join(' ')}`.toLowerCase().includes(query.toLowerCase());
  }), [items, kind, query]);
  const insert = async (asset: AssetRecord) => {
    setBusy(asset.id); setMessage('');
    try {
      const isFont = /\.(woff2?|ttf|otf)$/i.test(asset.name) || /font/i.test(asset.type);
      if (isFont) {
        const family = await activateFontAsset(asset);
        window.dispatchEvent(new CustomEvent('picses:font-picked', { detail: { family, assetId: asset.id, name: asset.name } }));
        setMessage(`${family} is loaded and ready to use.`);
      } else if (asset.type.startsWith('image/') || /svg/i.test(asset.type + asset.name)) {
        const data = await blobToDataUrl(asset.blob);
        window.dispatchEvent(new CustomEvent('picses:asset-picked', { detail: { data, name: asset.name, type: asset.type, assetId: asset.id } }));
        setMessage(`${asset.name} sent to this studio.`);
      } else setMessage('This file type cannot be inserted into the current studio.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The asset could not be loaded.'); }
    finally { setBusy(null); }
  };
  return <div className="asset-picker-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="asset-picker-dialog" role="dialog" aria-modal="true" aria-label="Choose a library asset">
      <header className="asset-picker-head"><div><span className="eyebrow">YOUR LIBRARY</span><h2>Insert an asset</h2><p>Choose saved artwork or load a font into this workspace.</p></div><button className="mini-icon" onClick={onClose} aria-label="Close asset picker"><X size={18}/></button></header>
      <div className="asset-picker-tools"><div className="search-field"><Search size={15}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search assets, tags or collections" autoFocus/></div><div className="filter-pills">{(['all','images','vectors','fonts'] as const).map(value => <button key={value} className={kind === value ? 'active' : ''} onClick={() => setKind(value)}>{value === 'all' ? 'All' : value[0].toUpperCase() + value.slice(1)}</button>)}</div></div>
      {message && <p className="asset-picker-message" role="status">{message}</p>}
      <div className="asset-picker-grid">{filtered.map(asset => <article className="asset-picker-card" key={asset.id}>
        <div className="asset-picker-preview">{asset.type.startsWith('image/') ? <AssetThumb blob={asset.blob} name={asset.name}/> : /svg/i.test(asset.type + asset.name) ? <AssetThumb blob={asset.blob} name={asset.name}/> : /\.(woff2?|ttf|otf)$/i.test(asset.name) || /font/i.test(asset.type) ? <Type size={27}/> : <FileImage size={25}/>}</div>
        <div className="asset-picker-meta"><strong title={asset.name}>{asset.name}</strong><small>{asset.type || 'File'}{asset.collection ? ` · ${asset.collection}` : ''}</small></div>
        <button className="button button-secondary button-small" disabled={busy !== null} onClick={() => void insert(asset)}>{busy === asset.id ? 'Loading…' : 'Use asset'}</button>
      </article>)}</div>
      {!filtered.length && <div className="asset-picker-empty"><FolderOpen size={24}/><strong>No matching assets</strong><span>Add files in Asset Library, then return here.</span></div>}
      <footer className="asset-picker-foot"><span>Assets stay on this device unless you export a workspace backup.</span><button className="button button-ghost button-small" onClick={onClose}><Check size={14}/> Done</button></footer>
    </section>
  </div>;
}
function AssetThumb({ blob, name }: { blob: Blob; name: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const next = URL.createObjectURL(blob); setUrl(next); return () => URL.revokeObjectURL(next); }, [blob]);
  return url ? <img src={url} alt={name} /> : <FileImage size={24}/>;
}
