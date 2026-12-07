import type { StudioId } from '../types';
import {
  Image, Scaling, Code2, Smartphone, Apple, FileText, Crop, MonitorSmartphone,
  Palette, QrCode, Pipette, Globe, Film, Eraser, Box, FolderOpen, Layers3,
  LayoutTemplate, Download, Wrench,
} from 'lucide-react';

export const studios: { id: StudioId; name: string; description: string; category: string; icon: typeof Image; color: string }[] = [
  { id: 'image', name: 'Image Editor', description: 'Compose images, typography, shapes and layered designs.', category: 'Design', icon: Image, color: 'violet' },
  { id: 'resize', name: 'Resize Studio', description: 'Resize and convert single images or entire batches.', category: 'Design', icon: Scaling, color: 'blue' },
  { id: 'svg', name: 'SVG Studio', description: 'Edit vector markup, preview and convert SVG artwork.', category: 'Design', icon: Code2, color: 'orange' },
  { id: 'android', name: 'Android Studio', description: 'Generate Android launcher and adaptive icon resources.', category: 'App assets', icon: Smartphone, color: 'green' },
  { id: 'ios', name: 'iOS Studio', description: 'Create iOS app icon asset catalogs and variants.', category: 'App assets', icon: Apple, color: 'slate' },
  { id: 'documents', name: 'Document Studio', description: 'Write, format, lay out and export professional documents.', category: 'Documents', icon: FileText, color: 'cyan' },
  { id: 'crop', name: 'Quick Crop', description: 'Crop images to precise ratios and device dimensions.', category: 'Design', icon: Crop, color: 'pink' },
  { id: 'dev', name: 'Dev Preview', description: 'Inspect component projects across responsive viewports.', category: 'Development', icon: MonitorSmartphone, color: 'blue' },
  { id: 'logo', name: 'Logo & Branding', description: 'Build a logo, palette and simple brand identity.', category: 'Design', icon: Palette, color: 'amber' },
  { id: 'qr', name: 'QR & Barcode', description: 'Create custom QR codes and barcodes.', category: 'Utilities', icon: QrCode, color: 'teal' },
  { id: 'color', name: 'Color Studio', description: 'Extract palettes and explore color relationships.', category: 'Design', icon: Pipette, color: 'pink' },
  { id: 'web-assets', name: 'Web Asset Studio', description: 'Generate favicons, PWA icons and web manifests.', category: 'App assets', icon: Globe, color: 'cyan' },
  { id: 'sprite', name: 'Sprite & Animation', description: 'Assemble sprite sheets and export CSS animation data.', category: 'Design', icon: Film, color: 'orange' },
  { id: 'background', name: 'Background & Object', description: 'Create transparent cutouts with color-key removal.', category: 'Design', icon: Eraser, color: 'green' },
  { id: 'mockup', name: '3D Mockup', description: 'Present designs on device and product-style frames.', category: 'Design', icon: Box, color: 'violet' },
];

export const navItems: { id: StudioId; name: string; icon: typeof Image }[] = [
  { id: 'projects', name: 'Projects', icon: FolderOpen },
  { id: 'assets', name: 'Asset Library', icon: Layers3 },
  { id: 'templates', name: 'Templates', icon: LayoutTemplate },
  { id: 'exports', name: 'Export Center', icon: Download },
  { id: 'utilities', name: 'Utilities', icon: Wrench },
];
