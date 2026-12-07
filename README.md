# Picses V1 — Creative & Developer Studio

Picses is an offline-first, browser-based toolbox for creative work and front-end development. This first source release contains 15 independent studio workspaces, shared local project/asset storage, and a responsive application shell. AI features and video editing are intentionally excluded from V1.

## Run locally

Requirements: Node.js 20 or newer and npm.

```bash
npm install
npm run dev
```

Create a production bundle:

```bash
npm run build
npm run preview
```

The app is a static web application and can be hosted on any static web host that supports SPA fallback. The PWA service worker is configured through Vite PWA. The app shell is cached after the first successful visit; browser support and storage limits determine how much user data remains available offline.

## Included studios

1. **Image Editor** — image objects, text and shape layers, freehand paths, direct canvas dragging, editable dimensions, typography, opacity, undo and PNG export.
2. **Resize Studio** — multi-image upload, fixed or aspect-locked dimensions, PNG/JPEG/WebP conversion and ZIP output.
3. **SVG Studio** — SVG upload/source editor, sanitized live preview, SVG download and PNG/WebP conversion.
4. **Android Studio** — density icon outputs, foreground artwork, starter adaptive icon XML, background color resource and Play Store-size image.
5. **iOS Studio** — modern 1024px universal AppIcon asset catalog output with `Contents.json`.
6. **Document Studio** — rich-text formatting, headings, lists, tables, inserted images, hyperlinks, page sizes/orientation/margins, page breaks, HTML and DOCX export, plus browser print-to-PDF. DOCX currently preserves text formatting and tables; embedded images are not included in DOCX output.
7. **Crop Studio** — draggable rectangular crop frame with corner handles, aspect-ratio presets, zoom, custom output dimensions, editable polygon points and freehand transparent cutouts. Device mockup presets live in Mockup Studio.
8. **Dev Preview** — editable multi-file HTML/CSS/JS projects, component-file list, local preview in a sandboxed iframe, responsive viewport presets and ZIP export.
9. **Logo & Branding** — editable vector shapes, freehand paths with draggable anchor points, text objects, font families/weights/sizes, letter spacing, brand name/tagline editing, layers, SVG and JSON brand-kit export.
10. **QR & Barcode** — QR and common barcode generation with color controls and PNG export.
11. **Color Studio** — create and save custom HEX colors, inspect RGB/HSL, build palettes, generate complementary/analogous/triadic/split harmonies, edit multi-stop gradients and extract approximate colors from images.
12. **Web Asset Studio** — favicon/PWA PNG sizes, web manifest and integration snippet in a ZIP.
13. **Sprite & Animation** — image frame sheet, CSS starter and JSON frame map.
14. **Background & Object** — color-key transparency removal with tolerance control.
15. **3D Mockup** — iPhone 11/15, Android, iPad, laptop, desktop and smartwatch frame presets, editable frame/scene colors, perspective preview and PNG mockup export.

Shared areas include Projects, Asset Library, Templates, Export Center and Utilities (OCR, file metadata, batch rename package, text comparison, font preview and design measurement). Color Studio palettes are shared with Image Editor and Logo & Branding. Image and Logo studios can exchange `.picses.json` editable projects so vector paths, text, shapes and embedded image layers are retained rather than flattened.

## Data and privacy

- Project and asset records use IndexedDB through Dexie.
- Image and document processing happens in the browser where supported.
- There is no Picses application backend in this source release.
- Exported files are created locally and downloaded by the browser.
- The Dev Preview iframe is sandboxed and does not receive same-origin access to Picses.

## Important V1 capability boundaries

This is the first complete application foundation and a usable prototype, not a replacement for every specialist desktop application.

- **Dev Preview:** HTML, CSS and browser JavaScript are assembled for live preview. JSX/TSX, TypeScript build pipelines, Next.js server functions, PHP, Python, Flutter, React Native, native Android/iOS projects and database-backed services are not executed by this browser preview yet. Some can be imported and inspected as source files; execution needs dedicated compilers/runtimes and stronger isolation.
- **OCR:** uses Tesseract.js. The OCR worker and English language data are fetched on first use; first-time OCR setup therefore needs an internet connection. Offline OCR depends on the browser retaining its cached worker/language assets.
- **Documents:** HTML, browser print-to-PDF and basic DOCX export are included. DOCX image embedding/import, ODT round-trip editing and exact cross-office page fidelity are not included yet.
- **Image Editor:** direct object dragging and editable layers are included, but advanced selections, masks, brush/eraser systems, blend modes, nondestructive filters and transform handles are still future work.
- **SVG:** sanitization is defensive but should not be treated as a substitute for a full SVG security audit.
- **Background removal:** the included tool uses color-key removal; it does not identify complex foreground objects automatically.
- **Sprite & Animation:** exports a sprite sheet and CSS/JSON starter; GIF encoding is not included yet.
- **Mockups:** exports functional flat device-frame compositions and provides a perspective preview. Arbitrary 3D product models, physically based lighting and editable 3D scene controls are future work.
- Some browsers restrict canvas export for unsupported formats, large images, or memory-heavy batches.

## Project structure

```text
src/
  components/    Shared layout, panels, upload controls and library views
  data/          Studio metadata and navigation
  lib/           IndexedDB, file and canvas helpers
  studios/       Independent workspace implementations
  App.tsx        Application shell and studio routing
  styles.css     Responsive visual system
```

## Suggested next engineering pass

1. Extend the editable project handoff to the remaining studios so documents, mockups, crops and reusable assets can move between workspaces without flattening.
2. Add Bézier handles, transform handles, layer ordering/grouping and more complete vector path editing.
3. Expand Image Editor selections, masks, brush/eraser tools, blend modes and nondestructive adjustments.
4. Add DOCX image embedding/import, ODT support and a more complete paginated document layout engine.
5. Extend mockups with perspective screen mapping, more frame models and richer product scenes.
6. Add visual regression tests and browser/device QA, especially on mid-range Android phones.

## License

No license has been assigned yet. Add a license before distributing Picses publicly.
