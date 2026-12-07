export type StudioId =
  | 'image' | 'resize' | 'svg' | 'android' | 'ios' | 'documents' | 'crop'
  | 'dev' | 'logo' | 'qr' | 'color' | 'web-assets' | 'sprite' | 'background' | 'mockup'
  | 'projects' | 'assets' | 'templates' | 'exports' | 'utilities';

export interface ProjectRecord {
  id: string;
  name: string;
  studio: StudioId;
  updatedAt: number;
  createdAt?: number;
  lastVersionAt?: number;
  preview?: string;
  data?: string;
}

export interface AssetRecord {
  id: string;
  name: string;
  type: string;
  blob: Blob;
  createdAt: number;
  collection?: string;
  tags?: string[];
  favorite?: boolean;
}

export interface BrandKitRecord {
  id: string; name: string; colors: string[]; logoAssetId?: string; fontAssetIds: string[]; assetIds: string[]; createdAt: number; updatedAt: number;
}

export interface TemplateRecord {
  id: string; name: string; description: string; studio: StudioId; data?: string; createdAt: number; updatedAt: number;
}
