import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import JSZip from 'jszip';
import {
  AlignCenter, AlignLeft, AlignRight, Bold, Download, Heading1, Heading2, Italic,
  List, ListOrdered, Printer, Underline, Table2, ImagePlus, Link2, Highlighter,
  Strikethrough, Undo2, Redo2, Plus, X, MoreHorizontal, Search, Replace, Eraser,
  ListChecks, MessageSquare, Ruler, ListTree, Settings, FileText, Type, Minus,
  Superscript, Subscript,
} from 'lucide-react';
import StudioFrame, { Panel } from '../components/StudioFrame';
import { Field, TextInput, Select } from '../components/Field';
import { blobToDataUrl, db, downloadBlob, downloadText, readFileAsDataURL } from '../lib/storage';
import { useAutoSaveProject } from '../lib/useAutoSaveProject';

/* ---------- HTML sanitizer (safety-critical) ---------- */
const SAFE_TAGS = new Set(['P','DIV','SPAN','H1','H2','H3','H4','H5','H6','BR','HR','STRONG','B','EM','I','U','S','STRIKE','SUP','SUB','UL','OL','LI','BLOCKQUOTE','PRE','CODE','TABLE','THEAD','TBODY','TFOOT','TR','TH','TD','IMG','A','HEADER','FOOTER','MARK','FIGURE','FIGCAPTION']);
const SAFE_STYLE_PROPS = new Set(['color','background-color','font-family','font-size','font-weight','font-style','text-decoration','text-align','line-height','letter-spacing','margin','margin-top','margin-bottom','padding','border','border-collapse','width','height','max-width','vertical-align','break-before','page-break-before','list-style-type','list-style-position','border-left','border-right','border-top','border-bottom','border-radius','background']);

function sanitizeDocumentHtml(input: string): string {
  const doc = new DOMParser().parseFromString(input || '', 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,form,video,audio,source,link,meta,base,svg,math').forEach((n) => n.remove());
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT);
  const nodes: Element[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Element);
  for (const node of nodes) {
    if (!node.isConnected) continue;
    if (!SAFE_TAGS.has(node.tagName)) { node.replaceWith(...Array.from(node.childNodes)); continue; }
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase(), value = attr.value.trim();
      if (name.startsWith('on') || name === 'srcdoc' || name === 'contenteditable' || name === 'data-picses-node') { node.removeAttribute(attr.name); continue; }
      if (name === 'href' && !(node.tagName === 'A' && /^(https?:|mailto:|tel:|#)/i.test(value))) { node.removeAttribute(attr.name); continue; }
      if (name === 'src' && !(node.tagName === 'IMG' && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(value))) { node.removeAttribute(attr.name); continue; }
      if (name === 'style') {
        const safe = value.split(';').map((r) => r.trim()).filter(Boolean).filter((rule) => {
          const i = rule.indexOf(':'); if (i < 1) return false;
          const prop = rule.slice(0, i).trim().toLowerCase(), val = rule.slice(i + 1).trim();
          return SAFE_STYLE_PROPS.has(prop) && !/url\s*\(|expression\s*\(|javascript:|@import/i.test(val);
        }).join(';');
        if (safe) node.setAttribute('style', safe); else node.removeAttribute('style');
      } else if (!['href','src','alt','title','width','height','colspan','rowspan','scope','style','data-picses-asset-id','data-checked','data-callout'].includes(name)) {
        node.removeAttribute(attr.name);
      }
    }
  }
  return doc.body.innerHTML;
}

/* ---------- constants ---------- */
type Panel = 'page' | 'insert' | 'more' | 'find' | 'metadata' | null;
type MoreTab = 'insert' | 'format' | 'document' | 'view';
type PageSize = 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal';
type Orientation = 'portrait' | 'landscape';
type MarginSize = 'narrow' | 'normal' | 'wide';

const PAGE_DIMENSIONS: Record<PageSize, { portrait: [number, number]; landscape: [number, number] }> = {
  A4:     { portrait: [794, 1123], landscape: [1123, 794] },
  A3:     { portrait: [1123, 1587], landscape: [1587, 1123] },
  A5:     { portrait: [559, 794], landscape: [794, 559] },
  Letter: { portrait: [816, 1056], landscape: [1056, 816] },
  Legal:  { portrait: [816, 1344], landscape: [1344, 816] },
};
const MARGIN_PX: Record<MarginSize, number> = { narrow: 45, normal: 76, wide: 106 };
const LINE_HEIGHTS = [1, 1.15, 1.5, 2];

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/* ---------- DOCX helpers ---------- */
const escXml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export default function DocumentStudio({ onBack, onSave, initialData }: { onBack: () => void; onSave: (name: string, data: string) => void; initialData?: string }) {
  const initial = (() => { try { return initialData ? JSON.parse(initialData) : null; } catch { return null; } })();
  const editor = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);

  /* ---------- doc state ---------- */
  const [title, setTitle] = useState(initial?.title || 'Untitled document');
  const [author, setAuthor] = useState(initial?.author || '');
  const [subject, setSubject] = useState(initial?.subject || '');
  const [keywords, setKeywords] = useState(initial?.keywords || '');
  const [page, setPage] = useState<PageSize>(initial?.page || 'A4');
  const [orientation, setOrientation] = useState<Orientation>(initial?.orientation || 'portrait');
  const [margin, setMargin] = useState<MarginSize>(initial?.margin || 'normal');
  const [font, setFont] = useState(initial?.font || 'Arial');
  const [fontSize, setFontSize] = useState(initial?.fontSize || '16');
  const [lineHeight, setLineHeight] = useState(initial?.lineHeight || 1.6);
  const [pageColor, setPageColor] = useState(initial?.pageColor || '#ffffff');
  const [textColor, setTextColor] = useState('#252633');

  /* ---------- UI state ---------- */
  const [panel, setPanel] = useState<Panel>(null);
  const [moreTab, setMoreTab] = useState<MoreTab>('insert');
  const [hasSelection, setHasSelection] = useState(false);
  const [tableSelected, setTableSelected] = useState(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [revision, setRevision] = useState(0);
  const [focusMode, setFocusMode] = useState(false);
  const [showRulers, setShowRulers] = useState(false);
  const [pasteClean, setPasteClean] = useState(true);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [matchCount, setMatchCount] = useState<{ found: number; current: number }>({ found: 0, current: -1 });
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [docCounts, setDocCounts] = useState({ words: 0, chars: 0, readingMin: 0 });

  /* ---------- mirror history (for our own programmatic inserts) ---------- */
  const mirrorHistory = useRef<{ html: string; sel: string | null }[]>([]);
  const mirrorFuture = useRef<{ html: string; sel: string | null }[]>([]);

  /* ---------- page dimensions ---------- */
  const dimensions = useMemo(() => PAGE_DIMENSIONS[page][orientation], [page, orientation]);

  /* ---------- init ---------- */
  useEffect(() => {
    if (!editor.current) return;
    const initialHtml = initial?.html || `<h1>${title.replace(/[<>&]/g, '')}</h1><p>Start writing your document here. Select text to format it, add headings, tables, images and build your layout.</p><p><br></p>`;
    editor.current.innerHTML = sanitizeDocumentHtml(initialHtml);
    refreshCounts();
    refreshSelection();
  }, []); // eslint-disable-line

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const nodes = editor.current?.querySelectorAll<HTMLImageElement>('img[data-picses-asset-id]');
      if (!nodes) return;
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes.item(i);
        const id = node.getAttribute('data-picses-asset-id');
        if (!id) continue;
        const asset = await db.assets.get(id);
        if (asset && !cancelled) node.src = await blobToDataUrl(asset.blob);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  /* ---------- sanitize paste (XSS guard) ---------- */
  useEffect(() => {
    const el = editor.current;
    if (!el) return;
    const onPaste = (e: ClipboardEvent) => {
      const html = e.clipboardData?.getData('text/html');
      const text = e.clipboardData?.getData('text/plain');
      if (!html && !text) return;
      e.preventDefault();
      const insert = pasteClean ? sanitizeDocumentHtml(html || text || '') : (html || text || '');
      document.execCommand('insertHTML', false, insert);
      refreshSelection(); refreshCounts();
    };
    el.addEventListener('paste', onPaste);
    return () => el.removeEventListener('paste', onPaste);
  }, [pasteClean]);

  /* ---------- helpers ---------- */
  const snapshotForUndo = () => {
    if (!editor.current) return;
    mirrorHistory.current = [...mirrorHistory.current.slice(-49), { html: editor.current.innerHTML, sel: window.getSelection()?.toString() || null }];
    mirrorFuture.current = [];
  };
  const editorHtml = () => sanitizeDocumentHtml(editor.current?.innerHTML || '');
  const projectData = JSON.stringify({
    title, author, subject, keywords,
    page, orientation, margin, font, fontSize, lineHeight, pageColor,
    html: editorHtml(), version: 3,
  });
  useAutoSaveProject(title, projectData, onSave);
  const save = () => onSave(title, projectData);

  const refreshSelection = () => {
    const selection = window.getSelection();
    const text = selection?.toString().trim() || '';
    setHasSelection(!!text);
    const node = selection?.anchorNode;
    const element = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
    setTableSelected(!!element?.closest('td,th'));
  };

  const refreshCounts = () => {
    const text = (editor.current?.innerText || '').replace(/\s+/g, ' ').trim();
    const words = text ? text.split(' ').filter(Boolean).length : 0;
    const chars = text.replace(/\s+/g, '').length;
    const readingMin = Math.max(0, Math.round(words / 200));
    setDocCounts({ words, chars, readingMin });
  };

  /* ---------- commands ---------- */
  const command = (cmd: string, value?: string) => {
    editor.current?.focus();
    document.execCommand(cmd, false, value);
    refreshCounts();
  };
  const insert = (html: string) => {
    snapshotForUndo();
    editor.current?.focus();
    document.execCommand('insertHTML', false, html);
    refreshCounts(); refreshSelection();
  };
  const clearFormatting = () => {
    command('removeFormat');
    // also strip nested inline styles we may have added
    editor.current?.querySelectorAll<HTMLElement>('[style]').forEach((el) => {
      if (!el.closest('[data-callout]') && !el.closest('header') && !el.closest('footer')) el.removeAttribute('style');
    });
    refreshCounts();
  };
  const changeLineHeight = (lh: number) => {
    setLineHeight(lh);
    const blocks = editor.current?.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li');
    blocks?.forEach((b) => { b.style.lineHeight = String(lh); });
    refreshCounts();
  };
  const changeFontSize = (value: string) => {
    setFontSize(value);
    command('fontSize', '7');
    editor.current?.querySelectorAll('font[size="7"]').forEach((node) => {
      (node as HTMLElement).style.fontSize = `${value}px`;
      node.removeAttribute('size');
    });
    // clean empty <font> wrappers
    editor.current?.querySelectorAll('font:not([size]):not([color]):not([face])').forEach((n) => n.replaceWith(...Array.from(n.childNodes)));
  };
  const undo = () => {
    if (!editor.current) return;
    if (mirrorHistory.current.length) {
      mirrorFuture.current = [...mirrorFuture.current.slice(-49), { html: editor.current.innerHTML, sel: null }];
      const prev = mirrorHistory.current.pop()!;
      editor.current.innerHTML = prev.html;
      refreshCounts(); refreshSelection();
      return;
    }
    command('undo');
  };
  const redo = () => {
    if (!editor.current) return;
    if (mirrorFuture.current.length) {
      mirrorHistory.current = [...mirrorHistory.current.slice(-49), { html: editor.current.innerHTML, sel: null }];
      const next = mirrorFuture.current.pop()!;
      editor.current.innerHTML = next.html;
      refreshCounts(); refreshSelection();
      return;
    }
    command('redo');
  };

  /* ---------- insert helpers ---------- */
  const addImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return;
    if (f.size > 5_000_000) {
      const go = confirm('This image is large (over 5 MB) and will grow the project file. Insert anyway?');
      if (!go) { e.target.value = ''; return; }
    }
    const url = await readFileAsDataURL(f);
    insert(`<p><img src="${url}" alt="Inserted image" style="max-width:100%;height:auto"/></p>`);
    e.target.value = '';
  };
  const insertTable = () => {
    const rows = Math.max(1, Math.min(20, tableRows));
    const cols = Math.max(1, Math.min(12, tableCols));
    const cells = Array.from({ length: rows }, (_, r) => `<tr>${Array.from({ length: cols }, () => r === 0 ? '<th>Header</th>' : '<td><br></td>').join('')}</tr>`).join('');
    insert(`<table><tbody>${cells}</tbody></table><p><br></p>`);
    setPanel(null);
  };
  const addHeader = () => insert(`<header class="doc-header" contenteditable="true" style="border-bottom:1px solid #bbb;padding-bottom:8px;margin-bottom:20px;color:#777"><p>${escXml(title)}</p></header><p><br></p>`);
  const addFooter = () => insert(`<footer class="doc-footer" contenteditable="true" style="border-top:1px solid #bbb;padding-top:8px;margin-top:20px;color:#777;text-align:center"><p>Page 1 · ${escXml(title)}</p></footer><p><br></p>`);
  const insertCallout = () => insert(`<div data-callout="info" style="border-left:4px solid #8b5cf6;background:#f4f0ff;padding:12px 14px;border-radius:6px;margin:12px 0"><p><strong>Note:</strong> Add your callout text here.</p></div><p><br></p>`);
  const insertChecklist = () => insert(`<ul class="doc-checklist" style="list-style:none;padding-left:0"><li data-checked="false" style="padding-left:26px;position:relative;margin:6px 0"><span contenteditable="false" style="position:absolute;left:0;top:1px;width:16px;height:16px;border:2px solid #8b5cf6;border-radius:3px;display:inline-block;cursor:pointer"></span>First item</li><li data-checked="false" style="padding-left:26px;position:relative;margin:6px 0"><span contenteditable="false" style="position:absolute;left:0;top:1px;width:16px;height:16px;border:2px solid #8b5cf6;border-radius:3px;display:inline-block;cursor:pointer"></span>Second item</li></ul><p><br></p>`);
  const insertPageBreak = () => insert(`<div data-page-break="true" contenteditable="false" style="height:2px;background:linear-gradient(90deg,#8b5cf6 0%,#8b5cf6 8px,transparent 8px,transparent 16px) repeat-x;margin:24px 0;break-before:page;page-break-before:always"></div><p><br></p>`);
  const insertDivider = () => insert('<hr/><p><br></p>');
  const insertToc = () => {
    const headings = editor.current?.querySelectorAll('h1, h2, h3');
    if (!headings || headings.length === 0) { alert('Add some H1/H2/H3 headings first.'); return; }
    const items = Array.from(headings).map((h) => {
      const id = h.id || `h-${uid()}`;
      h.id = id;
      const tag = h.tagName.toLowerCase();
      const indent = tag === 'h1' ? 0 : tag === 'h2' ? 16 : 32;
      return `<li style="margin:4px 0;padding-left:${indent}px"><a href="#${id}" style="color:#654ac7;text-decoration:none">${escXml(h.textContent || '')}</a></li>`;
    }).join('');
    insert(`<nav data-toc="true" contenteditable="false" style="border:1px solid #ddd;background:#fafafa;padding:14px 18px;border-radius:8px;margin:12px 0"><p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#666;letter-spacing:1px;text-transform:uppercase">Contents</p><ul style="margin:0;padding-left:20px">${items}</ul><p style="margin:8px 0 0;font-size:11px;color:#999">Refresh to update entries after editing.</p></nav><p><br></p>`);
  };
  const refreshToc = () => {
    const toc = editor.current?.querySelector('[data-toc]');
    if (!toc) return;
    const headings = editor.current?.querySelectorAll('h1, h2, h3');
    if (!headings) return;
    const ul = toc.querySelector('ul'); if (!ul) return;
    const items = Array.from(headings).map((h) => {
      const id = h.id || (h.id = `h-${uid()}`);
      const tag = h.tagName.toLowerCase();
      const indent = tag === 'h1' ? 0 : tag === 'h2' ? 16 : 32;
      return `<li style="margin:4px 0;padding-left:${indent}px"><a href="#${id}" style="color:#654ac7;text-decoration:none">${escXml(h.textContent || '')}</a></li>`;
    }).join('');
    ul.innerHTML = items;
    refreshCounts();
  };

  /* ---------- find & replace ---------- */
  const doFind = (query: string, step = 1) => {
    if (!query) { setMatchCount({ found: 0, current: -1 }); return; }
    const root = editor.current; if (!root) return;
    const flags = findCaseSensitive ? 'g' : 'gi';
    const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    let count = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let matchNode: Text | null = null;
    let matchOffset = -1;
    let currentIdx = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const text = node.textContent || '';
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text))) {
        count++;
        if (currentIdx === matchCount.current + step) { matchNode = node; matchOffset = m.index; }
        currentIdx++;
      }
    }
    setMatchCount({ found: count, current: matchNode ? Math.min(count - 1, Math.max(0, matchCount.current + step)) : Math.max(0, matchCount.current + step) });
    if (matchNode) {
      const range = document.createRange();
      range.setStart(matchNode, matchOffset);
      range.setEnd(matchNode, matchOffset + query.length);
      const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(range);
      const rect = range.getBoundingClientRect();
      editor.current?.scrollTo({ top: (editor.current?.scrollTop || 0) + rect.top - 100, behavior: 'smooth' });
      refreshSelection();
    }
  };
  const replaceAll = () => {
    if (!findQuery || !editor.current) return;
    const flags = findCaseSensitive ? 'g' : 'gi';
    const regex = new RegExp(findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    snapshotForUndo();
    const walker = document.createTreeWalker(editor.current, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    let total = 0;
    nodes.forEach((node) => {
      const before = node.textContent || '';
      const after = before.replace(regex, replaceQuery);
      if (after !== before) { node.textContent = after; total += (before.match(regex) || []).length; }
    });
    setMatchCount({ found: 0, current: -1 });
    refreshCounts(); refreshSelection();
    alert(`${total} replacement${total === 1 ? '' : 's'} made.`);
  };

  /* ---------- paste / typing events ---------- */
  const onEditorInput = () => {
    setRevision((r) => r + 1);
    refreshSelection(); refreshCounts();
  };

    /* ---------- table actions ---------- */
  const tableAction = (action: 'row-add' | 'row-remove' | 'column-add' | 'column-remove' | 'delete') => {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    const element = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
    const cell = element?.closest('td,th');
    if (!cell) { alert('Click inside a table cell first.'); return; }
    const row = cell.closest('tr');
    const table = row?.closest('table');
    if (!row || !table) return;
    const index = Array.from(row.children).indexOf(cell);
    snapshotForUndo();
    if (action === 'delete') { table.remove(); }
    else if (action === 'row-add') { const next = row.cloneNode(true) as HTMLTableRowElement; Array.from(next.cells).forEach((c) => { c.innerHTML = '<br>'; }); row.parentNode?.insertBefore(next, row.nextSibling); }
    else if (action === 'row-remove') { if (table.rows.length > 1) row.remove(); }
    else if (action === 'column-add') { Array.from(table.rows).forEach((tr) => { const newCell = document.createElement(tr === table.rows[0] ? 'th' : 'td'); newCell.innerHTML = '<br>'; const target = tr.children[index]; target ? target.after(newCell) : tr.appendChild(newCell); }); }
    else if (action === 'column-remove') { if (row.children.length > 1) Array.from(table.rows).forEach((tr) => tr.children[index]?.remove()); }
    editor.current?.focus();
    refreshSelection(); refreshCounts();
  };

  /* ---------- focus mode ---------- */
  useEffect(() => {
    if (!editor.current) return;
    if (!focusMode) { editor.current.querySelectorAll('[data-dim]').forEach((el) => el.removeAttribute('data-dim')); return; }
    const onSel = () => {
      const sel = window.getSelection();
      if (!sel || !sel.anchorNode) return;
      const active = (sel.anchorNode.nodeType === Node.ELEMENT_NODE ? sel.anchorNode as Element : sel.anchorNode.parentElement)?.closest('p, h1, h2, h3, h4, h5, h6, li, td');
      editor.current?.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li, td').forEach((el) => {
        if (el === active) el.removeAttribute('data-dim'); else el.setAttribute('data-dim', 'true');
      });
    };
    onSel();
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [focusMode]);

  /* ---------- exports ---------- */
  const exportTxt = () => downloadText(editor.current?.innerText || '', `${title.replace(/[^a-z0-9]+/gi, '-') || 'document'}.txt`, 'text/plain');
  const exportRtf = () => {
    const content = editor.current?.innerText || '';
    const escaped = content.replace(/\\/g, '\\\\').replace(/[{}]/g, '\\$&').replace(/\r?\n/g, '\\par\n');
    downloadText(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 ${font};}}\\viewkind4\\f0\\fs${Math.round(Number(fontSize) * 2)} ${escaped}}`, `${title.replace(/[^a-z0-9]+/gi, '-') || 'document'}.rtf`, 'application/rtf');
  };
  const exportHtml = () => {
    const css = `@page{size:${page} ${orientation};margin:${margin === 'narrow' ? '12mm' : margin === 'wide' ? '28mm' : '22mm'}}body{font:${fontSize}px/1.6 ${font};color:${textColor};max-width:900px;margin:0 auto;padding:24px;background:${pageColor}}img{max-width:100%;height:auto}table{width:100%;border-collapse:collapse}td,th{border:1px solid #999;padding:8px;vertical-align:top}h1,h2,h3{line-height:1.2}`;
    downloadText(`<!doctype html><html><head><meta charset="utf-8"><title>${escXml(title)}</title><meta name="author" content="${escXml(author)}"><meta name="description" content="${escXml(subject)}"><meta name="keywords" content="${escXml(keywords)}"><style>${css}</style></head><body>${editorHtml()}</body></html>`, `${title.replace(/[^a-z0-9]+/gi, '-') || 'document'}.html`, 'text/html');
  };
  const printPdf = () => {
    const style = document.createElement('style'); style.id = 'picses-print-page';
    const m = margin === 'narrow' ? '12mm' : margin === 'wide' ? '28mm' : '22mm';
    style.textContent = `@page{size:${page} ${orientation};margin:${m}}`;
    document.head.appendChild(style);
    window.print();
    window.setTimeout(() => style.remove(), 1200);
  };

  const exportDocx = async () => {
    const source = new DOMParser().parseFromString(`<body>${editorHtml()}</body>`, 'text/html').body;
    for (const node of Array.from(source.querySelectorAll('img'))) {
      const image = new Image();
      const loaded = await new Promise<boolean>((resolve) => { image.onload = () => resolve(true); image.onerror = () => resolve(false); image.src = (node as HTMLImageElement).src; });
      if (loaded) {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth || image.width; canvas.height = image.naturalHeight || image.height;
        const ctx = canvas.getContext('2d'); if (ctx) { ctx.drawImage(image, 0, 0); (node as HTMLImageElement).src = canvas.toDataURL('image/png'); node.setAttribute('width', String(canvas.width)); node.setAttribute('height', String(canvas.height)); }
      }
    }
    const imageParts: { id: string; fileName: string; bytes: Uint8Array; cx: number; cy: number }[] = [];
    const imageXml = (el: Element) => {
      const src = el.getAttribute('src') || '';
      const match = src.match(/^data:image\/png;base64,(.+)$/i); if (!match) return '';
      const fileName = `image${imageParts.length + 1}.png`; const id = `rId${imageParts.length + 2}`;
      const bytes = Uint8Array.from(atob(match[1]), (c) => c.charCodeAt(0));
      const width = Math.max(1, Number(el.getAttribute('width')) || 480), height = Math.max(1, Number(el.getAttribute('height')) || 320);
      const scale = Math.min(1, 5486400 / (width * 9525), 7315200 / (height * 9525));
      const cx = Math.round(width * 9525 * scale), cy = Math.round(height * 9525 * scale);
      imageParts.push({ id, fileName, bytes, cx, cy });
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${imageParts.length}" name="${fileName}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${imageParts.length}" name="${fileName}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    };
    type Style = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; color?: string; font?: string; size?: number; sup?: boolean; sub?: boolean };
    const runs = (node: Node, style: Style = {}): string => {
      if (node.nodeType === Node.TEXT_NODE) {
        const value = node.textContent || ''; if (!value) return '';
        const rpr = [style.bold ? '<w:b/>' : '', style.italic ? '<w:i/>' : '', style.underline ? '<w:u w:val="single"/>' : '', style.strike ? '<w:strike/>' : '', style.sup ? '<w:vertAlign w:val="superscript"/>' : '', style.sub ? '<w:vertAlign w:val="subscript"/>' : '', style.color ? `<w:color w:val="${style.color.replace('#', '')}"/>` : '', style.font ? `<w:rFonts w:ascii="${escXml(style.font)}" w:hAnsi="${escXml(style.font)}"/>` : '', style.size ? `<w:sz w:val="${Math.round(style.size * 1.5)}"/>` : ''].join('');
        return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${escXml(value)}</w:t></w:r>`;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'br') return '<w:r><w:br/></w:r>';
      if (tag === 'img') return imageXml(el);
      const next = {
        ...style,
        bold: style.bold || tag === 'b' || tag === 'strong',
        italic: style.italic || tag === 'i' || tag === 'em',
        underline: style.underline || tag === 'u',
        strike: style.strike || tag === 's' || tag === 'del' || tag === 'strike',
        sup: style.sup || tag === 'sup',
        sub: style.sub || tag === 'sub',
        color: el.style.color?.startsWith('#') ? el.style.color : style.color,
        font: el.style.fontFamily?.replace(/['"]/g, '') || style.font,
        size: parseFloat(el.style.fontSize) || style.size,
      };
      return Array.from(el.childNodes).map((n) => runs(n, next)).join('');
    };
    const paragraph = (el: Element, styleName?: string) => {
      const tag = el.tagName.toLowerCase();
      const align = (el as HTMLElement).style.textAlign;
      const ppr = [styleName ? `<w:pStyle w:val="${styleName}"/>` : '', align ? `<w:jc w:val="${align === 'justify' ? 'both' : align}"/>` : ''].join('');
      const content = runs(el);
      return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${content || '<w:r><w:t></w:t></w:r>'}</w:p>`;
    };
    const tableXml = (el: Element) => `<w:tbl><w:tblPr><w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map((k) => `<w:${k} w:val="single" w:sz="4" w:color="A0A0A0"/>`).join('')}</w:tblBorders></w:tblPr>${Array.from(el.querySelectorAll(':scope > tbody > tr, :scope > tr')).map((tr) => `<w:tr>${Array.from(tr.children).map((td) => `<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${paragraph(td)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
    const blocks = (root: ParentNode): string => Array.from(root.childNodes).map((node) => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent?.trim() ? `<w:p><w:r><w:t>${escXml(node.textContent.trim())}</w:t></w:r></w:p>` : '';
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const el = node as Element, tag = el.tagName.toLowerCase();
      if (tag === 'table') return tableXml(el);
      if (tag === 'ul' || tag === 'ol') return Array.from(el.children).map((li) => `<w:p><w:pPr><w:ind w:left="360"/></w:pPr><w:r><w:t>${tag === 'ul' ? '•' : '1.'} </w:t></w:r>${runs(li)}</w:p>`).join('');
      if (tag === 'h1' || tag === 'h2' || tag === 'h3') return paragraph(el, tag === 'h1' ? 'Heading1' : tag === 'h2' ? 'Heading2' : 'Heading3');
      if (tag === 'p') return paragraph(el);
      if (tag === 'img') return `<w:p>${imageXml(el)}</w:p>`;
      if (tag === 'nav') return '';
      return blocks(el);
    }).join('');

    const pageSizes: Record<PageSize, [number, number]> = { A4: [11906, 16838], A3: [16838, 23811], A5: [8391, 11906], Letter: [12240, 15840], Legal: [12240, 20160] };
    let [pw, ph] = pageSizes[page]; if (orientation === 'landscape') [pw, ph] = [ph, pw];
    const m = margin === 'narrow' ? 680 : margin === 'wide' ? 1587 : 1247;

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${blocks(source)}<w:sectPr><w:pgSz w:w="${pw}" w:h="${ph}"/><w:pgMar w:top="${m}" w:right="${m}" w:bottom="${m}" w:left="${m}"/></w:sectPr></w:body></w:document>`;
    const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escXml(title)}</dc:title><dc:creator>${escXml(author || 'Picses')}</dc:creator><dc:subject>${escXml(subject)}</dc:subject><cp:keywords>${escXml(keywords)}</cp:keywords><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString()}</dcterms:created></cp:coreProperties>`;
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
    zip.folder('_rels')!.file('.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
    zip.folder('docProps')!.file('core.xml', coreXml);
    zip.folder('word')!.file('document.xml', documentXml);
    zip.folder('word')!.folder('_rels')!.file('document.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${imageParts.map((part) => `<Relationship Id="${part.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${part.fileName}"/>`).join('')}</Relationships>`);
    imageParts.forEach((part) => zip.folder('word')!.folder('media')!.file(part.fileName, part.bytes));
    zip.folder('word')!.file('styles.xml', '<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style></w:styles>');
    const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    downloadBlob(blob, `${title.replace(/[^a-z0-9]+/gi, '-') || 'document'}.docx`);
  };

  /* ---------- render ---------- */
  const pageDims = dimensions;
  const marginPx = MARGIN_PX[margin];

  return <StudioFrame id="documents" title="Document Studio" subtitle="Write, format, insert rich blocks, find, and export — with a More tools panel for everything else." onBack={onBack} onSave={save} actions={<>
    <button className="button button-ghost button-small" onClick={exportHtml}><Download size={15}/> HTML</button>
    <button className="button button-ghost button-small" onClick={exportDocx}><Download size={15}/> DOCX</button>
    <button className="button button-ghost button-small" onClick={exportTxt}>TXT</button>
    <button className="button button-ghost button-small" onClick={exportRtf}>RTF</button>
    <button className="button button-primary button-small" onClick={printPdf}><Printer size={15}/> Print / PDF</button>
  </>}>
    <div className="document-modern-workspace">
      {/* topline */}
      <div className="document-workspace-topline">
        <div>
          <input aria-label="Document title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <span>{page} · {orientation} · {margin} margins</span>
        </div>
        <div className="document-topline-actions">
          <button className={`tool-chip ${showRulers ? 'active' : ''}`} onClick={() => setShowRulers((v) => !v)} title="Toggle rulers"><Ruler size={15}/> Rulers</button>
          <button className={`tool-chip ${focusMode ? 'active' : ''}`} onClick={() => setFocusMode((v) => !v)} title="Focus mode"><FileText size={15}/> Focus</button>
          <button className={`tool-chip ${panel === 'more' ? 'active' : ''}`} onClick={() => setPanel(panel === 'more' ? null : 'more')} title="More tools"><MoreHorizontal size={15}/> More</button>
        </div>
      </div>

      {/* More tools modal */}
      {panel === 'more' && <div className="document-more-modal" onClick={(e) => { if (e.target === e.currentTarget) setPanel(null); }}>
        <div className="document-more-dialog" role="dialog" aria-modal="true" aria-label="More tools">
          <div className="document-more-head">
            <div><span className="eyebrow">MORE TOOLS</span><strong>Everything else</strong></div>
            <button className="mini-icon" onClick={() => setPanel(null)} aria-label="Close"><X size={18}/></button>
          </div>
          <div className="document-more-tabs">
            {(['insert','format','document','view'] as MoreTab[]).map((t) => <button key={t} className={moreTab === t ? 'active' : ''} onClick={() => setMoreTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
          </div>
          {moreTab === 'insert' && <div className="document-more-grid">
            <button onClick={() => { setPanel('insert'); setMoreTab('insert'); }}><ImagePlus size={20}/> <span>Image</span></button>
            <button onClick={() => imageInput.current?.click()}><ImagePlus size={20}/> <span>From library</span></button>
            <button onClick={() => { setTableRows(3); setTableCols(3); setPanel('insert'); }}><Table2 size={20}/> <span>Table</span></button>
            <button onClick={insertDivider}><Minus size={20}/> <span>Divider</span></button>
            <button onClick={insertPageBreak}><FileText size={20}/> <span>Page break</span></button>
            <button onClick={() => { const url = prompt('Enter link URL'); if (url) command('createLink', url); }}><Link2 size={20}/> <span>Link</span></button>
            <button onClick={insertCallout}><MessageSquare size={20}/> <span>Callout</span></button>
            <button onClick={insertChecklist}><ListChecks size={20}/> <span>Checklist</span></button>
            <button onClick={insertToc}><ListTree size={20}/> <span>Table of contents</span></button>
            <button onClick={refreshToc}><ListTree size={20}/> <span>Refresh TOC</span></button>
            <button onClick={addHeader}><Type size={20}/> <span>Header</span></button>
            <button onClick={addFooter}><Type size={20}/> <span>Footer</span></button>
          </div>}
          {moreTab === 'format' && <div className="document-more-grid">
            <button onClick={() => { editor.current?.focus(); document.execCommand('selectAll'); }}><Type size={20}/> <span>Select all</span></button>
            <button onClick={clearFormatting}><Eraser size={20}/> <span>Clear formatting</span></button>
            <button onClick={() => { setPanel('find'); setTimeout(() => findInputRef.current?.focus(), 50); }}><Search size={20}/> <span>Find</span></button>
            <button onClick={() => { setPanel('find'); setTimeout(() => findInputRef.current?.focus(), 50); }}><Replace size={20}/> <span>Find & replace</span></button>
            <button onClick={() => changeLineHeight(1)}>1.0</button>
            <button onClick={() => changeLineHeight(1.15)}>1.15</button>
            <button onClick={() => changeLineHeight(1.5)}>1.5</button>
            <button onClick={() => changeLineHeight(2)}>2.0</button>
            <button onClick={() => command('superscript')}><Superscript size={20}/> <span>Superscript</span></button>
            <button onClick={() => command('subscript')}><Subscript size={20}/> <span>Subscript</span></button>
          </div>}
          {moreTab === 'document' && <div className="document-more-grid">
            <button onClick={() => setPanel('page')}><Settings size={20}/> <span>Page setup</span></button>
            <button onClick={() => setPanel('metadata')}><FileText size={20}/> <span>Metadata</span></button>
            <button onClick={exportDocx}><Download size={20}/> <span>Export DOCX</span></button>
            <button onClick={exportHtml}><Download size={20}/> <span>Export HTML</span></button>
            <button onClick={printPdf}><Printer size={20}/> <span>Print / PDF</span></button>
          </div>}
          {moreTab === 'view' && <div className="document-more-grid">
            <button className={showRulers ? 'active' : ''} onClick={() => setShowRulers((v) => !v)}><Ruler size={20}/> <span>Rulers {showRulers ? 'on' : 'off'}</span></button>
            <button className={focusMode ? 'active' : ''} onClick={() => setFocusMode((v) => !v)}><FileText size={20}/> <span>Focus mode {focusMode ? 'on' : 'off'}</span></button>
            <button className={pasteClean ? 'active' : ''} onClick={() => setPasteClean((v) => !v)}><Eraser size={20}/> <span>Clean paste {pasteClean ? 'on' : 'off'}</span></button>
            <button onClick={() => setShowRulers((v) => !v)}><Ruler size={20}/> <span>Toggle rulers</span></button>
          </div>}
        </div>
      </div>}

      {/* Page setup drawer */}
      {panel === 'page' && <div className="document-control-drawer">
        <div className="two-fields">
          <Field label="Page size"><Select value={page} onChange={(e) => setPage(e.target.value as PageSize)}><option>A4</option><option>A3</option><option>A5</option><option>Letter</option><option>Legal</option></Select></Field>
          <Field label="Orientation"><Select value={orientation} onChange={(e) => setOrientation(e.target.value as Orientation)}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></Select></Field>
          <Field label="Margins"><Select value={margin} onChange={(e) => setMargin(e.target.value as MarginSize)}><option value="narrow">Narrow</option><option value="normal">Normal</option><option value="wide">Wide</option></Select></Field>
          <Field label="Page background"><TextInput type="color" value={pageColor} onChange={(e) => setPageColor(e.target.value)} /></Field>
        </div>
        <button className="button button-ghost button-small" onClick={() => setPanel(null)}>Close</button>
      </div>}

      {/* Insert drawer */}
      {panel === 'insert' && <div className="document-control-drawer document-insert-drawer">
        <div className="document-table-insert">
          <Field label="Rows"><TextInput type="number" min="1" max="20" value={tableRows} onChange={(e) => setTableRows(Math.max(1, Math.min(20, +e.target.value || 1)))} /></Field>
          <Field label="Columns"><TextInput type="number" min="1" max="12" value={tableCols} onChange={(e) => setTableCols(Math.max(1, Math.min(12, +e.target.value || 1)))} /></Field>
          <button className="tool-chip" onClick={insertTable}><Table2 size={16}/> Insert table</button>
        </div>
        <button className="tool-chip" onClick={() => imageInput.current?.click()}><ImagePlus size={16}/> Image</button>
        <button className="tool-chip" onClick={insertDivider}>Divider</button>
        <button className="tool-chip" onClick={insertPageBreak}>Page break</button>
        <button className="tool-chip" onClick={() => { const url = prompt('Enter link URL'); if (url) command('createLink', url); }}><Link2 size={16}/> Link</button>
        <button className="tool-chip" onClick={addHeader}>Header</button>
        <button className="tool-chip" onClick={addFooter}>Footer</button>
        <input ref={imageInput} type="file" accept="image/*" hidden onChange={addImage} />
      </div>}

      {/* Metadata drawer */}
      {panel === 'metadata' && <div className="document-control-drawer">
        <div className="two-fields">
          <Field label="Title"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Author"><TextInput value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Your name" /></Field>
          <Field label="Subject"><TextInput value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Short description" /></Field>
          <Field label="Keywords"><TextInput value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="comma, separated" /></Field>
        </div>
        <button className="button button-ghost button-small" onClick={() => setPanel(null)}>Close</button>
      </div>}

      {/* Find & replace drawer */}
      {panel === 'find' && <div className="document-control-drawer document-find-drawer">
        <div className="document-find-row">
          <Search size={15}/>
          <input ref={findInputRef} className="input" value={findQuery} onChange={(e) => { setFindQuery(e.target.value); setMatchCount({ found: 0, current: -1 }); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); doFind(findQuery, e.shiftKey ? -1 : 1); } }} placeholder="Find" />
          <button className="tool-chip" onClick={() => doFind(findQuery, -1)} disabled={!findQuery}>Prev</button>
          <button className="tool-chip" onClick={() => doFind(findQuery, 1)} disabled={!findQuery}>Next</button>
          <span className="document-find-count">{matchCount.found ? `${matchCount.current + 1} / ${matchCount.found}` : 'No matches'}</span>
          <label className="check-row" style={{ margin: 0 }}><input type="checkbox" checked={findCaseSensitive} onChange={(e) => setFindCaseSensitive(e.target.checked)} /> Case</label>
          <button className="mini-icon" onClick={() => setPanel(null)} aria-label="Close"><X size={16}/></button>
        </div>
        <div className="document-find-row">
          <Replace size={15}/>
          <input className="input" value={replaceQuery} onChange={(e) => setReplaceQuery(e.target.value)} placeholder="Replace with" />
          <button className="tool-chip" onClick={replaceAll} disabled={!findQuery}>Replace all</button>
        </div>
      </div>}

      {/* Format bar */}
      <div className="document-format-bar">
        <div className="document-format-group">
          <button title="Undo" aria-label="Undo" onClick={undo}><Undo2 size={16}/></button>
          <button title="Redo" aria-label="Redo" onClick={redo}><Redo2 size={16}/></button>
        </div><i/>
        <div className="document-format-group">
          <button title="Bold" aria-label="Bold" onClick={() => command('bold')}><Bold size={16}/></button>
          <button title="Italic" aria-label="Italic" onClick={() => command('italic')}><Italic size={16}/></button>
          <button title="Underline" aria-label="Underline" onClick={() => command('underline')}><Underline size={16}/></button>
          <button title="Strikethrough" aria-label="Strikethrough" onClick={() => command('strikeThrough')}><Strikethrough size={16}/></button>
          <button title="Highlight" aria-label="Highlight" onClick={() => command('hiliteColor', '#fff19a')}><Highlighter size={16}/></button>
        </div><i/>
        <div className="document-format-group">
          <button title="Heading 1" aria-label="Heading 1" onClick={() => command('formatBlock', 'h1')}><Heading1 size={16}/></button>
          <button title="Heading 2" aria-label="Heading 2" onClick={() => command('formatBlock', 'h2')}><Heading2 size={16}/></button>
          <button title="Bullet list" aria-label="Bullet list" onClick={() => command('insertUnorderedList')}><List size={16}/></button>
          <button title="Numbered list" aria-label="Numbered list" onClick={() => command('insertOrderedList')}><ListOrdered size={16}/></button>
          <button title="Table" aria-label="Insert table" onClick={() => setPanel('insert')}><Table2 size={16}/></button>
        </div><i/>
        <div className="document-format-group">
          <button title="Align left" aria-label="Align left" onClick={() => command('justifyLeft')}><AlignLeft size={16}/></button>
          <button title="Center" aria-label="Center" onClick={() => command('justifyCenter')}><AlignCenter size={16}/></button>
          <button title="Align right" aria-label="Align right" onClick={() => command('justifyRight')}><AlignRight size={16}/></button>
        </div>
        <input aria-label="Text color" type="color" value={textColor} onChange={(e) => { setTextColor(e.target.value); command('foreColor', e.target.value); }} />
        <select aria-label="Typeface" value={font} onChange={(e) => { setFont(e.target.value); command('fontName', e.target.value); }}>
          {!['Arial','Georgia','Times New Roman','Verdana','Tahoma','Courier New'].includes(font) && <option>{font}</option>}
          <option>Arial</option><option>Georgia</option><option>Times New Roman</option><option>Verdana</option><option>Tahoma</option><option>Courier New</option>
        </select>
        <select aria-label="Text size" value={fontSize} onChange={(e) => changeFontSize(e.target.value)}>
          {['10','12','14','16','18','20','24','28','32','40','48'].map((v) => <option key={v}>{v}</option>)}
        </select>
      </div>

      {hasSelection && <div className="document-context-bar">
        <strong>Text selection</strong>
        <span>Formatting applies to the selected text.</span>
        <button onClick={() => command('bold')}>Bold</button>
        <button onClick={() => command('italic')}>Italic</button>
        <button onClick={() => command('underline')}>Underline</button>
      </div>}

      {tableSelected && <div className="document-context-bar">
        <strong>Table selection</strong>
        <button onClick={() => tableAction('row-add')}>Add row</button>
        <button onClick={() => tableAction('row-remove')}>Remove row</button>
        <button onClick={() => tableAction('column-add')}>Add column</button>
        <button onClick={() => tableAction('column-remove')}>Remove column</button>
        <button className="danger" onClick={() => tableAction('delete')}>Delete table</button>
      </div>}

      {/* Page stage */}
      <div className="document-page-stage">
        {showRulers && <div className="doc-ruler-horizontal" style={{ width: pageDims[0], marginLeft: marginPx, marginRight: marginPx }} />}
        <div className="doc-page-wrap" style={{ width: pageDims[0], maxWidth: '100%' }}>
          {showRulers && <div className="doc-ruler-vertical" style={{ height: pageDims[1] }} />}
          <div className={`paper ${orientation}`} style={{ width: pageDims[0], minHeight: pageDims[1], padding: marginPx, background: pageColor }}>
            <div ref={editor} className="rich-editor" contentEditable suppressContentEditableWarning
              style={{ fontFamily: font, fontSize: `${fontSize}px`, lineHeight: lineHeight, color: textColor }}
              onMouseUp={refreshSelection} onKeyUp={refreshSelection}
              onInput={onEditorInput}
              onClick={(e) => {
                const target = e.target as HTMLElement;
                if (target.matches('[data-checked]') || target.closest('[data-checked]')) {
                  const li = target.closest('[data-checked]') as HTMLElement | null;
                  if (li) { const checked = li.getAttribute('data-checked') === 'true'; li.setAttribute('data-checked', checked ? 'false' : 'true'); }
                }
                const tocLink = target.closest('[data-toc] a') as HTMLAnchorElement | null;
                if (tocLink) {
                  e.preventDefault();
                  const id = tocLink.getAttribute('href')?.slice(1);
                  if (id) editor.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              }}
            />
          </div>
        </div>
        <div className="paper-caption">
          {page} · {orientation} · {margin} margins · {docCounts.words} words · {docCounts.chars} chars · ~{docCounts.readingMin} min read
        </div>
      </div>

      <div className="document-format-note">
        <span>Exports: browser-print PDF, DOCX (with core metadata), HTML, RTF, TXT.</span>
      </div>
    </div>
  </StudioFrame>;
                                   }
