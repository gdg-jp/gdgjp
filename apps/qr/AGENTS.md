# qr

`apps/qr/` is the URL and Wi-Fi QR code generator (`qr.gdgs.jp`) on Cloudflare Workers with React
Router v7. It draws standard QR codes by default and offers Material Design 3 Expressive as an
optional style. It requires no login, no D1 database, and performs all QR generation and export
client-side.

Read `ARCHITECTURE.md` before changing module ownership or dependencies.
