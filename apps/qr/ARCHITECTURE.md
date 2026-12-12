# QR architecture

- `app/routes/qr/` contains the registered root screen (`home.tsx`), route metadata, and query
  parameter loader (`?text=`, `?title=`, `?tab=`).
- `app/features/qr/` owns all QR domain logic and widgets:
  - `types.ts` defines Wi-Fi, text, appearance, and persisted settings types.
  - `wifi-formatter.ts` encodes `WIFI:` payloads with AOSP-compatible escaping.
  - `query-params.ts` parses shareable URL query parameters from external apps such as TinyURL.
  - `m3-theme.ts` computes Material Design 3 (2025 spec) Dynamic Color tokens and high-contrast QR
    palettes via `@material/material-color-utilities`.
  - `motion.ts`, `shapes.ts`, and `engine.ts` implement greedy Material shape grouping, spring and
    emphasized entrance animations, Canvas 2D rendering, and PNG/SVG export.
  - `settings.ts` persists non-sensitive UI preferences in `localStorage` via
    `useSyncExternalStore`.
  - `components/` holds the QR canvas stage, Wi-Fi/text forms, appearance controls, icons, and
    printable card layout.
- `app/root.tsx` owns the document shell, fonts, and stylesheet links.
- `workers/app.ts` forwards requests to the React Router server build on Cloudflare Workers.

Routes may import from `app/features/qr/`; feature modules never import routes. Wi-Fi credentials
stay strictly in client memory and are never read from URL parameters or written to `localStorage`.
