import Dexie, { type Table } from 'dexie';
import type { AssetRecord, BrandKitRecord, ProjectRecord, TemplateRecord } from '../types';

export interface ExportRecord { id: string; name: string; type: string; blob: Blob; size: number; createdAt: number }
export interface ProjectVersion { id: string; projectId: string; name: string; studio: ProjectRecord['studio']; data?: string; preview?: string; savedAt: number }

class PicsesDatabase extends Dexie {
  projects!: Table<ProjectRecord, string>;
  assets!: Table<AssetRecord, string>;
  exports!: Table<ExportRecord, string>;
  versions!: Table<ProjectVersion, string>;
  brandKits!: Table<BrandKitRecord, string>;
  templates!: Table<TemplateRecord, string>;
  constructor() {
    super('picses-local');
    this.version(1).stores({ projects: 'id, studio, updatedAt, name', assets: 'id, type, createdAt, name' });
    this.version(2).stores({ projects: 'id, studio, updatedAt, name', assets: 'id, type, createdAt, name', exports: 'id, createdAt, name, type' });
    this.version(3).stores({ projects: 'id, studio, updatedAt, createdAt, name', assets: 'id, type, createdAt, name', exports: 'id, createdAt, name, type', versions: 'id, projectId, savedAt' });
    this.version(4).stores({ projects: 'id, studio, updatedAt, createdAt, name', assets: 'id, type, createdAt, name', exports: 'id, createdAt, name, type', versions: 'id, projectId, savedAt', brandKits: 'id, name, updatedAt', templates: 'id, studio, name, updatedAt' });
  }
}
export const db = new PicsesDatabase();
export const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

export async function saveProject(project: Omit<ProjectRecord, 'id' | 'updatedAt'> & { id?: string }) {
  const id = project.id || makeId();
  const existing = await db.projects.get(id);
  const now = Date.now();
  let lastVersionAt = existing?.lastVersionAt || existing?.createdAt || now;
  if (existing?.data && existing.data !== project.data && now - lastVersionAt >= 60_000) {
    await db.versions.add({ id: makeId(), projectId: id, name: existing.name, studio: existing.studio, data: existing.data, preview: existing.preview, savedAt: existing.updatedAt });
    lastVersionAt = now;
    const versions = await db.versions.where('projectId').equals(id).sortBy('savedAt');
    if (versions.length > 30) await db.versions.bulkDelete(versions.slice(0, versions.length - 30).map(v => v.id));
  }
  const record: ProjectRecord = { ...project, id, createdAt: existing?.createdAt || now, lastVersionAt, updatedAt: now };
  await db.projects.put(record);
  return record;
}
export async function listProjects() { return db.projects.orderBy('updatedAt').reverse().toArray(); }
export async function listProjectVersions(projectId: string) { return db.versions.where('projectId').equals(projectId).reverse().sortBy('savedAt'); }
export async function restoreProjectVersion(versionId: string) {
  const version = await db.versions.get(versionId); if (!version) throw new Error('Project version not found.');
  return saveProject({ id: version.projectId, name: version.name, studio: version.studio, data: version.data, preview: version.preview });
}
export async function importProjectRecord(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('Invalid Picses project file.');
  const item = value as Partial<ProjectRecord>;
  const validStudios = ['image','resize','svg','android','ios','documents','crop','dev','logo','qr','color','web-assets','sprite','background','mockup','utilities'];
  if (typeof item.name !== 'string' || typeof item.data !== 'string' || item.data.length > 100_000_000 || !validStudios.includes(String(item.studio))) throw new Error('The file is missing a supported studio, project name or project data, or it exceeds the 100 MB import limit.');
  try { JSON.parse(item.data); } catch { throw new Error('The project data is not valid JSON.'); }
  return saveProject({ name: item.name, studio: item.studio as ProjectRecord['studio'], data: item.data, preview: item.preview });
}
export async function exportWorkspaceBackup() {
  const [projects, assets, versions] = await Promise.all([db.projects.toArray(), db.assets.toArray(), db.versions.toArray()]);
  const [brandKits, templates] = await Promise.all([db.brandKits.toArray(), db.templates.toArray()]);
  const encodedAssets = await Promise.all(assets.map(async a => ({ id:a.id, name:a.name, type:a.type, createdAt:a.createdAt, collection:a.collection, tags:a.tags, favorite:a.favorite, data: await blobToDataUrl(a.blob) })));
  return new Blob([JSON.stringify({ format:'picses-workspace-backup', version:2, exportedAt:new Date().toISOString(), projects, assets:encodedAssets, versions, brandKits, templates }, null, 2)], { type:'application/json' });
}
export async function importWorkspaceBackup(file: File) {
  const raw = JSON.parse(await file.text());
  if (raw?.format !== 'picses-workspace-backup' || !Array.isArray(raw.projects) || !Array.isArray(raw.assets)) throw new Error('This is not a valid Picses workspace backup.');
  const assetIds = new Map<string,string>();
  const restoredAssets = await Promise.all(raw.assets.map(async (a:any) => {
    if(typeof a?.data!=='string'||!a.data.startsWith('data:'))return null;
    const blob=await (await fetch(a.data)).blob(); const id=makeId(); if(typeof a.id==='string')assetIds.set(a.id,id);
    return {id,name:String(a.name||'Imported asset'),type:String(a.type||blob.type||'application/octet-stream'),createdAt:Date.now(),blob,collection:a.collection,tags:a.tags,favorite:!!a.favorite} as AssetRecord;
  }));
  await db.transaction('rw', db.projects, db.assets, db.versions, db.brandKits, db.templates, async () => {
    const projectIds = new Map<string,string>();
    for (const p of raw.projects) { const id=makeId(); if(typeof p?.studio!=='string'||typeof p?.name!=='string'||typeof p?.data!=='string')continue; if(typeof p.id==='string')projectIds.set(p.id,id); let data=p.data as string; for(const [oldId,newId] of assetIds)data=data.split(oldId).join(newId); await db.projects.put({ ...p, id, data, updatedAt: Date.now(), createdAt: Date.now() }); }
    for (const asset of restoredAssets) if(asset) await db.assets.put(asset);
    if (Array.isArray(raw.versions)) for (const v of raw.versions) { const projectId=projectIds.get(v.projectId); if(projectId) { let data=v.data as string|undefined; if(data)for(const [oldId,newId] of assetIds)data=data.split(oldId).join(newId); await db.versions.put({ ...v, id:makeId(), projectId, data }); } }
    if (Array.isArray(raw.brandKits)) for (const kit of raw.brandKits) if (kit && typeof kit.name === 'string') await db.brandKits.put({ ...kit, id:makeId(), logoAssetId:assetIds.get(kit.logoAssetId)||undefined, assetIds:Array.isArray(kit.assetIds)?kit.assetIds.map((id:string)=>assetIds.get(id)).filter((id:string|undefined):id is string=>!!id):[], fontAssetIds:Array.isArray(kit.fontAssetIds)?kit.fontAssetIds.map((id:string)=>assetIds.get(id)).filter((id:string|undefined):id is string=>!!id):[], updatedAt:Date.now(), createdAt:Date.now() });
    if (Array.isArray(raw.templates)) for (const template of raw.templates) if (template && typeof template.name === 'string' && typeof template.studio === 'string') { let data=template.data as string|undefined; if(data)for(const [oldId,newId] of assetIds)data=data.split(oldId).join(newId); await db.templates.put({ ...template, id:makeId(), data, updatedAt:Date.now(), createdAt:Date.now() }); }
  });
}
export async function storageEstimate() {
  if (!navigator.storage?.estimate) return null;
  return navigator.storage.estimate();
}
export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}
export async function addAsset(file: File) { const item: AssetRecord = { id: makeId(), name: file.name, type: file.type || 'application/octet-stream', blob: file, createdAt: Date.now() }; await db.assets.put(item); return item; }
export async function listAssets() { return db.assets.orderBy('createdAt').reverse().toArray(); }
export async function saveExport(blob: Blob, filename: string) { const item: ExportRecord = { id: makeId(), name: filename, type: blob.type || 'application/octet-stream', blob, size: blob.size, createdAt: Date.now() }; try { await db.exports.put(item); } catch { /* Download remains available when archive storage is unavailable. */ } return item; }
export async function listExports() { return db.exports.orderBy('createdAt').reverse().toArray(); }
export async function deleteExport(id: string) { await db.exports.delete(id); }
export function downloadBlob(blob: Blob, filename: string, archive = true) { if (archive) void saveExport(blob, filename); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1500); }
export function downloadText(text: string, filename: string, type = 'text/plain') { downloadBlob(new Blob([text], { type }), filename); }
export function blobToDataUrl(blob: Blob): Promise<string> { return new Promise((resolve,reject)=>{ const r=new FileReader(); r.onload=()=>resolve(String(r.result)); r.onerror=()=>reject(r.error); r.readAsDataURL(blob); }); }
export function readFileAsDataURL(file: File): Promise<string> { return blobToDataUrl(file); }
export function fileToImage(file: Blob): Promise<HTMLImageElement> { return new Promise((resolve, reject) => { const url = URL.createObjectURL(file); const img = new Image(); img.onload = () => { URL.revokeObjectURL(url); resolve(img); }; img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Unable to read image')); }; img.src = url; }); }
export function canvasBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> { return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Export failed')), type, quality)); }

export async function saveBrandKit(kit: Omit<BrandKitRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) {
  const existing = kit.id ? await db.brandKits.get(kit.id) : undefined;
  const now = Date.now();
  const record: BrandKitRecord = { ...kit, id: kit.id || makeId(), createdAt: existing?.createdAt || now, updatedAt: now };
  await db.brandKits.put(record); return record;
}
export async function listBrandKits() { return db.brandKits.orderBy('updatedAt').reverse().toArray(); }
export async function saveTemplate(template: Omit<TemplateRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) {
  const existing = template.id ? await db.templates.get(template.id) : undefined; const now = Date.now();
  const record: TemplateRecord = { ...template, id: template.id || makeId(), createdAt: existing?.createdAt || now, updatedAt: now };
  await db.templates.put(record); return record;
}
export async function listTemplates() { return db.templates.orderBy('updatedAt').reverse().toArray(); }

const activeFontUrls = new Map<string, { url: string; family: string; face: FontFace }>();
export async function activateFontAsset(asset: AssetRecord) {
  if (!/(font|woff|ttf|otf)/i.test(asset.type + ' ' + asset.name)) throw new Error('This asset does not appear to be a supported font file.');
  if (activeFontUrls.has(asset.id)) return activeFontUrls.get(asset.id)!.family;
  const family = asset.name.replace(/\.(woff2?|ttf|otf)$/i, '').replace(/[-_]+/g, ' ').trim() || 'Custom Font';
  const url = URL.createObjectURL(asset.blob);
  try { const face = new FontFace(family, `url(${url})`); await face.load(); document.fonts.add(face); activeFontUrls.set(asset.id, { url, family, face }); return family; }
  catch (error) { URL.revokeObjectURL(url); throw new Error(`Could not load font “${family}”. Check that the file is a valid WOFF, WOFF2, TTF or OTF font.`); }
}
export function deactivateFontAsset(assetId: string) { const active=activeFontUrls.get(assetId); if(!active)return; document.fonts.delete(active.face); URL.revokeObjectURL(active.url); activeFontUrls.delete(assetId); }
export async function activateStoredFonts() { const fonts = (await listAssets()).filter(a => /\.(woff2?|ttf|otf)$/i.test(a.name) || /font/i.test(a.type)); for (const asset of fonts) { try { await activateFontAsset(asset); } catch (error) { console.warn(error); } } }
