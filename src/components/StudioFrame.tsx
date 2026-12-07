import { useEffect, useState, type ReactNode } from 'react';
import { FolderOpen, Save, Sparkles } from 'lucide-react';
import SharedAssetPicker from './SharedAssetPicker';
import type { StudioId } from '../types';

const studioMarks: Record<string, string> = {
  image: '✳', resize: '↗', svg: '◇', android: '▣', ios: '◉', documents: '▤', crop: '⌗',
  dev: '</>', logo: '✦', qr: '▦', color: '◌', 'web-assets': '⌘', sprite: '▧', background: '✺', mockup: '◈', utilities: '⌁'
};
export default function StudioFrame({ title, subtitle, id, onBack: _onBack, onSave, children, actions }: {
  title: string; subtitle: string; id: StudioId; onBack: () => void; onSave?: () => void; children: ReactNode; actions?: ReactNode;
}) {
  const [entering, setEntering] = useState(true);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const supportsLibraryInsert = ['image','svg','documents','crop','logo','sprite','background','mockup','resize'].includes(id);
  useEffect(() => { const timer = window.setTimeout(() => setEntering(false), 760); return () => window.clearTimeout(timer); }, [id]);
  useEffect(() => { const saveCurrent=()=>onSave?.(); window.addEventListener('picses:save-current',saveCurrent); return ()=>window.removeEventListener('picses:save-current',saveCurrent); },[onSave]);
  return <div className={`workspace studio-${id}`} data-studio={id}>
    <div className="workspace-toolstrip"><div className="toolstrip-copy"><span className="toolstrip-mark">{studioMarks[id] || '✳'}</span><div><span className="toolstrip-kicker">WORKSPACE TOOLS</span><p>{subtitle}</p></div></div><div className="topbar-actions">{supportsLibraryInsert && <button className="button button-ghost button-small" onClick={() => setAssetPickerOpen(true)} title="Insert an asset from your library"><FolderOpen size={14}/> Insert asset</button>}{actions}{onSave && <button className="button button-primary button-small" onClick={onSave} title="Save project (Ctrl/⌘ + S)"><Save size={14}/> Save</button>}</div></div>
    <div className="workspace-content">{children}</div>
    {assetPickerOpen && <SharedAssetPicker onClose={() => setAssetPickerOpen(false)}/> }
    {entering && <div className={`studio-intro intro-${id}`} aria-hidden="true"><div className="intro-art"><span>{studioMarks[id] || '✳'}</span><i/><i/><i/></div><strong>{title}</strong><small>Preparing your workspace</small></div>}
  </div>;
}

export function Panel({ title, description, children, className = '' }: { title: string; description?: string; children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}><div className="panel-heading"><div><h3>{title}</h3>{description && <p>{description}</p>}</div></div>{children}</section>;
}

export function UploadBox({ onFiles, accept = 'image/*', multiple = false, label = 'Choose files', hint = 'Drop files here or browse from your device' }: { onFiles: (files: FileList) => void; accept?: string; multiple?: boolean; label?: string; hint?: string }) {
  return <label className="upload-box"><input type="file" accept={accept} multiple={multiple} onChange={e => e.target.files && onFiles(e.target.files)}/><div className="upload-icon"><Sparkles size={20}/></div><strong>{label}</strong><span>{hint}</span></label>;
}
