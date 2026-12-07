import { Component, useEffect, useMemo, useState, type ErrorInfo, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, Command, FolderOpen, Home, Menu, Moon, Plus, Search, Settings2, Sparkles, Sun, X } from 'lucide-react';
import type { ProjectRecord, StudioId } from './types';
import { navItems, studios } from './data/studios';
import { saveProject, exportWorkspaceBackup, importWorkspaceBackup, requestPersistentStorage, storageEstimate, downloadBlob, listProjects, activateStoredFonts } from './lib/storage';
import ImageStudio from './studios/ImageStudio';
import ResizeStudio from './studios/ResizeStudio';
import SvgStudio from './studios/SvgStudio';
import { AndroidStudio, IOSStudio } from './studios/AppAssetStudios';
import DocumentStudio from './studios/DocumentStudio';
import CropStudio from './studios/CropStudio';
import DevPreviewStudio from './studios/DevPreviewStudio';
import LogoStudio from './studios/LogoStudio';
import { QrStudio, ColorStudio, WebAssetsStudio } from './studios/UtilityStudios';
import { SpriteStudio, BackgroundStudio, MockupStudio } from './studios/AdvancedStudios';
import UtilitiesStudio from './studios/UtilitiesStudio';
import { AssetsView, ExportsView, ProjectsView, TemplatesView } from './components/LibraryViews';


class AppErrorBoundary extends Component<{children:ReactNode},{failed:boolean;message:string}> {
  state={failed:false,message:''};
  static getDerivedStateFromError(error:Error){return {failed:true,message:error.message||'An unexpected workspace error occurred.'};}
  componentDidCatch(error:Error,info:ErrorInfo){console.error('Picses workspace error',error,info);}
  render(){if(this.state.failed)return <div className="empty-large" role="alert"><h2>This workspace encountered an error</h2><p>{this.state.message}</p><button className="button button-primary" onClick={()=>this.setState({failed:false,message:''})}>Try again</button></div>;return this.props.children;}
}

function Dashboard({ onOpen, onNavigate, onOpenProject }: { onOpen: (id: StudioId) => void; onNavigate: (id: StudioId) => void; onOpenProject:(project:ProjectRecord)=>void }) {
  const [query, setQuery] = useState(''); const [category, setCategory] = useState('All studios');
  const filtered = studios.filter(s => (category === 'All studios' || s.category === category) && `${s.name} ${s.description}`.toLowerCase().includes(query.toLowerCase()));
  const categories = ['All studios', ...Array.from(new Set(studios.map(s => s.category)))];
  const [recent,setRecent]=useState<ProjectRecord[]>([]);
  useEffect(()=>{void listProjects().then(rows=>setRecent(rows.slice(0,4))).catch(()=>setRecent([]));},[]);
  return <div className="dashboard-page">
    <section className="welcome-panel"><div className="welcome-copy"><div className="eyebrow">YOUR CREATIVE WORKSPACE</div><h1>Make room for<br/><em>what’s possible.</em></h1><p>Design, create, build and organize — all in one place, with your work staying on your device.</p><div className="welcome-actions"><button className="button button-primary" onClick={()=>onOpen('image')}><Plus size={16}/> Create a project</button><button className="button button-quiet" onClick={()=>onNavigate('projects')}>Browse projects <ArrowRight size={15}/></button></div></div><div className="welcome-visual"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orbit-core"><img src="/picses-dolphin-p.svg" alt="Picses dolphin and P logo"/></div><div className="float-chip chip-one"><Sparkles size={14}/> Create</div><div className="float-chip chip-two">✳ Design</div><div className="float-chip chip-three">⌘ Build</div></div></section>
    <section className="section-block"><div className="section-head"><div><div className="eyebrow">THE WORKSPACES</div><h2>Choose your studio</h2><p>Focused tools for every part of your creative process.</p></div><span className="count-label">{studios.length} studios</span></div>
      <div className="studio-filters"><div className="search-field"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a studio…"/></div><div className="filter-pills">{categories.map(c=><button key={c} className={category===c?'active':''} onClick={()=>setCategory(c)}>{c}</button>)}</div></div>
      <div className="studio-grid">{filtered.map(s=>{const Icon=s.icon;return <button key={s.id} className="studio-card" onClick={()=>onOpen(s.id)}><div className={`studio-icon ${s.color}`}><Icon size={21}/></div><div className="studio-card-copy"><div className="studio-meta">{s.category}</div><h3>{s.name}</h3><p>{s.description}</p></div><span className="card-arrow"><ArrowRight size={17}/></span></button>})}</div>
      {!filtered.length&&<div className="empty-state">No studios match that search.</div>}
    </section>
    {recent.length>0&&<section className="section-block recent-projects-section"><div className="section-head"><div><div className="eyebrow">PICK UP WHERE YOU LEFT OFF</div><h2>Recent projects</h2><p>Your latest saved creative work.</p></div><button className="button button-quiet button-small" onClick={()=>onNavigate('projects')}>All projects <ArrowRight size={14}/></button></div><div className="project-grid">{recent.map(project=>{const studio=studios.find(s=>s.id===project.studio);const Icon=studio?.icon||FolderOpen;return <button className="project-card recent-project-card" key={project.id} onClick={()=>onOpenProject(project)}><div className={`project-cover ${studio?.color||'violet'}`}><Icon size={25}/></div><div className="project-card-body"><strong>{project.name}</strong><span>{studio?.name||project.studio} · {new Date(project.updatedAt).toLocaleDateString()}</span></div></button>})}</div></section>}
    <section className="quick-section"><div className="section-head"><div><div className="eyebrow">YOUR SPACE</div><h2>Keep everything close</h2><p>Projects, reusable assets and exports live alongside your studios.</p></div></div><div className="quick-grid"><button onClick={()=>onNavigate('projects')}><span className="quick-icon purple"><FolderGlyph/></span><strong>Project library</strong><small>Find and reopen saved work</small><ArrowRight size={16}/></button><button onClick={()=>onNavigate('assets')}><span className="quick-icon teal">◈</span><strong>Asset library</strong><small>Reusable creative resources</small><ArrowRight size={16}/></button><button onClick={()=>onNavigate('templates')}><span className="quick-icon orange">▤</span><strong>Templates</strong><small>Start with a useful preset</small><ArrowRight size={16}/></button><button onClick={()=>onNavigate('exports')}><span className="quick-icon blue">↗</span><strong>Export center</strong><small>Output formats and packages</small><ArrowRight size={16}/></button></div></section>
    <footer className="dashboard-footer"><span>✳ Picses</span><span>Made for ideas that move between disciplines.</span><span>V1 · Local-first</span></footer>
  </div>;
}
function FolderGlyph(){return <span style={{fontSize:22,lineHeight:1}}>▱</span>}

export default function App() {
  const [active, setActive] = useState<StudioId | 'home'>('home');
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [dark, setDark] = useState(() => { try { return localStorage.getItem('picses-theme') !== 'light'; } catch { return true; } });
  const [storageInfo,setStorageInfo] = useState<{usage?:number;quota?:number;persistent?:boolean}>({});
  const [backupBusy,setBackupBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [selectedProject, setSelectedProject] = useState<ProjectRecord | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [splash, setSplash] = useState(true);
  useEffect(() => { const timer = window.setTimeout(() => setSplash(false), 5000); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { void activateStoredFonts(); }, []);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; try { localStorage.setItem('picses-theme',dark?'dark':'light'); } catch {} }, [dark]);
  useEffect(() => { void storageEstimate().then(async estimate => { const persistent = await navigator.storage?.persisted?.().catch(()=>false); setStorageInfo({usage:estimate?.usage,quota:estimate?.quota,persistent}); }).catch(()=>{}); }, [settingsOpen]);
  useEffect(() => { const key=(event:KeyboardEvent)=>{ if(event.key==='Escape'){setSettingsOpen(false);setMobileNav(false);} if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();window.dispatchEvent(new Event('picses:save-current'));} if((event.ctrlKey||event.metaKey)&&event.shiftKey&&event.key.toLowerCase()==='p'){event.preventDefault();open('projects');} }; window.addEventListener('keydown',key); return ()=>window.removeEventListener('keydown',key); }, []);
  const makeBackup = async () => { setBackupBusy(true); try { const blob=await exportWorkspaceBackup(); downloadBlob(blob,`picses-backup-${new Date().toISOString().slice(0,10)}.json`,false); setToast('Workspace backup exported.'); } catch { setToast('Backup could not be created. Check available storage.'); } finally { setBackupBusy(false); } };
  const restoreBackup = async (file?:File) => { if(!file)return; try { await importWorkspaceBackup(file); await activateStoredFonts(); setToast('Workspace backup restored. Refresh the library screens to see imported projects, assets, brand kits and templates.'); } catch(error) { setToast(error instanceof Error?error.message:'Backup could not be restored.'); } };
  useEffect(() => { if (!toast) return; const t = window.setTimeout(()=>setToast(''), 3200); return ()=>window.clearTimeout(t); },[toast]);
  const open = (id: StudioId) => { setSelectedProject(null); setActive(id); setMobileNav(false); };
  const openSavedProject = (project: ProjectRecord) => { if (!project.id && !project.data) { open(project.studio); return; } setSelectedProject(project); setActive(project.studio); setMobileNav(false); };
  const back = () => setActive('home');
  const handleSave = async (studio: StudioId, name: string, data: string) => {
    try { const firstSave = !(selectedProject?.studio === studio && selectedProject.id); const saved = await saveProject({ id: selectedProject?.studio === studio ? selectedProject.id : undefined, name: name.trim() || 'Untitled project', studio, data }); setSelectedProject(saved); if(firstSave)setToast('Project saved to your local library.'); }
    catch { setToast('Could not save this project. Check browser storage permissions.'); }
  };
  const currentStudio = studios.find(s=>s.id===active);
  const inStudio = !!currentStudio;
  const sideLinks = useMemo(()=>navItems,[ ]);
  return <><div className={`app-shell ${collapsed?'sidebar-collapsed':''}`}>
    <aside className={`sidebar ${mobileNav?'mobile-open':''}`}>
      <button className="brand-lockup" onClick={back}><span className="brand-mark"><img src="/picses-dolphin-p.svg" alt=""/></span><span className="brand-word">picses<span className="brand-period">.</span><small>CREATIVE STUDIO</small></span></button>
      <div className="sidebar-section-label">START</div>
      <button className={`side-link ${active==='home'?'active':''}`} onClick={back}><Home size={18}/><span>Overview</span></button>
      <div className="sidebar-section-label side-label-spaced">YOUR WORK</div>
      {sideLinks.map(item=>{const Icon=item.icon;return <button key={item.id} className={`side-link ${active===item.id?'active':''}`} onClick={()=>open(item.id)}><Icon size={18}/><span>{item.name}</span></button>})}
      <div className="sidebar-section-label side-label-spaced">CREATE</div>
      <div className="sidebar-studio-list">{studios.map(s=>{const Icon=s.icon;return <button key={s.id} className={`side-link ${active===s.id?'active':''}`} onClick={()=>open(s.id)}><Icon size={17}/><span>{s.name}</span></button>})}</div>
      <div className="sidebar-bottom"><div className="offline-card"><span className="offline-mark">✳</span><div><strong>Your creative space</strong><small>Made for ideas in progress</small></div></div><button className="side-link" onClick={()=>setSettingsOpen(v=>!v)}><Settings2 size={18}/><span>Settings</span><ChevronDown size={14} className="side-trailing"/></button><div className="sidebar-version">P I C S E S <span>V1.0</span></div></div>
    </aside>
    {mobileNav&&<button className="mobile-backdrop" onClick={()=>setMobileNav(false)} aria-label="Close menu"/>}
    <main className="main-area">
      <header className={`main-topbar ${inStudio?'studio-global-header':''}`}><div className="topbar-left">{active!=='home'&&<button className="icon-button header-back" onClick={back} aria-label="Back to overview"><ArrowRight size={17}/></button>}<button className="icon-button mobile-menu-button" onClick={()=>setMobileNav(true)} aria-label="Open navigation"><Menu size={19}/></button><button className="icon-button collapse-button" onClick={()=>setCollapsed(v=>!v)} title="Collapse sidebar"><Command size={18}/></button><div className="topbar-context">{active==='home'?'Overview':currentStudio?.name||navItems.find(n=>n.id===active)?.name||'Picses'}</div></div><div className="topbar-right"><span className="header-workspace-label">{inStudio?'CREATIVE WORKSPACE':'P I C S E S'}</span><button className="icon-button" title="Toggle theme" onClick={()=>setDark(v=>!v)}>{dark?<Sun size={17}/>:<Moon size={17}/>}</button></div></header>
      <div className="page-host"><AppErrorBoundary>
        {active==='home'&&<Dashboard onOpen={open} onNavigate={open} onOpenProject={openSavedProject}/>}
        {active==='image'&&<ImageStudio onBack={back} initialData={selectedProject?.studio==='image'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('image',name,data)}/>}
        {active==='resize'&&<ResizeStudio onBack={back} initialData={selectedProject?.studio==='resize'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('resize',name,data)}/>}
        {active==='svg'&&<SvgStudio onBack={back} initialData={selectedProject?.studio==='svg'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('svg',name,data)}/>}
        {active==='android'&&<AndroidStudio onBack={back} initialData={selectedProject?.studio==='android'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('android',name,data)}/>}
        {active==='ios'&&<IOSStudio onBack={back} initialData={selectedProject?.studio==='ios'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('ios',name,data)}/>}
        {active==='documents'&&<DocumentStudio onBack={back} initialData={selectedProject?.studio==='documents'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('documents',name,data)}/>}
        {active==='crop'&&<CropStudio onBack={back} initialData={selectedProject?.studio==='crop'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('crop',name,data)}/>}
        {active==='dev'&&<DevPreviewStudio onBack={back} initialData={selectedProject?.studio==='dev'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('dev',name,data)}/>}
        {active==='logo'&&<LogoStudio onBack={back} initialData={selectedProject?.studio==='logo'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('logo',name,data)}/>}
        {active==='qr'&&<QrStudio onBack={back} initialData={selectedProject?.studio==='qr'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('qr',name,data)}/>}
        {active==='color'&&<ColorStudio onBack={back} initialData={selectedProject?.studio==='color'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('color',name,data)}/>}
        {active==='web-assets'&&<WebAssetsStudio onBack={back} initialData={selectedProject?.studio==='web-assets'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('web-assets',name,data)}/>}
        {active==='sprite'&&<SpriteStudio onBack={back} initialData={selectedProject?.studio==='sprite'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('sprite',name,data)}/>}
        {active==='background'&&<BackgroundStudio onBack={back} initialData={selectedProject?.studio==='background'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('background',name,data)}/>}
        {active==='mockup'&&<MockupStudio onBack={back} initialData={selectedProject?.studio==='mockup'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('mockup',name,data)}/>}
        {active==='projects'&&<ProjectsView onBack={back} onOpen={openSavedProject}/>}
        {active==='assets'&&<AssetsView onBack={back}/>}
        {active==='templates'&&<TemplatesView onBack={back} onOpen={openSavedProject}/>}
        {active==='exports'&&<ExportsView onBack={back}/>}
        {active==='utilities'&&<UtilitiesStudio onBack={back} initialData={selectedProject?.studio==='utilities'?selectedProject.data:undefined} onSave={(name,data)=>handleSave('utilities',name,data)}/>}
      </AppErrorBoundary></div>
      {settingsOpen&&<div className="settings-popover"><div className="popover-head"><strong>Preferences & storage</strong><button className="mini-icon" onClick={()=>setSettingsOpen(false)}><X size={15}/></button></div><label className="check-row"><input type="checkbox" checked={dark} onChange={e=>setDark(e.target.checked)}/> Dark appearance</label><div className="stat-line"><span>Local storage used</span><strong>{storageInfo.usage!=null?`${(storageInfo.usage/1024/1024).toFixed(1)} MB`:'Unavailable'}</strong></div><div className="stat-line"><span>Storage quota</span><strong>{storageInfo.quota!=null?`${(storageInfo.quota/1024/1024).toFixed(0)} MB`:'Unknown'}</strong></div><div className="stat-line"><span>Persistent storage</span><strong>{storageInfo.persistent?'Granted':'Not granted'}</strong></div><button className="button button-secondary button-small full" onClick={async()=>{const ok=await requestPersistentStorage();setStorageInfo(v=>({...v,persistent:ok}));setToast(ok?'Persistent storage granted.':'The browser did not grant persistent storage.');}}>Request persistent storage</button><button className="button button-primary button-small full" disabled={backupBusy} onClick={()=>void makeBackup()}>{backupBusy?'Preparing backup…':'Export full workspace backup'}</button><label className="button button-ghost button-small full">Restore workspace backup<input hidden type="file" accept="application/json,.json" onChange={e=>void restoreBackup(e.target.files?.[0])}/></label><p>Backups include saved projects, reusable assets and project history. Keep a copy outside this browser.</p></div>}
    </main>
    {toast&&<div className="toast">{toast}</div>}
  </div>{splash&&<div className="brand-splash" aria-label="Picses loading"><div className="splash-orbit splash-orbit-a"/><div className="splash-orbit splash-orbit-b"/><div className="splash-logo-wrap"><img src="/picses-dolphin-p.svg" alt="Picses dolphin and P mark"/></div><div className="splash-wordmark">picses<span>.</span></div><div className="splash-caption">A space to make things</div><div className="splash-progress"><i/></div></div>}</>;
}
