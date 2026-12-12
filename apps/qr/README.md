# @gdgjp/qr (`qr.gdgs.jp`)

URL / text and Wi-Fi QR code generator for GDG Japan events and everyday sharing, with an optional
Material Design 3 Expressive style.

## Features

- Standard black-and-white QR codes by default; tap the QR code or the `Material 3` chip to switch
  to Android's Material Design 3 Expressive animated shape style (greedy block grouping, spring and
  emphasized motion curves, continuously rotating finder centers).
- Text / URL (the default tab) and Wi-Fi sharing (`WPA / WPA2`, `WPA3 (SAE)`, `WEP`, Open, hidden
  SSID) modes.
- Direct deep-link support from TinyURL (`?text=<encodedUrl>&title=<optionalLabel>`).
- Dynamic Color seed customization (`Tonal`, `Expressive`, `Vibrant`) + Light / Dark / System UI theme.
- PNG / SVG download and dedicated printable Wi-Fi / URL card layout.
- Non-sensitive appearance settings persisted in `localStorage`; Wi-Fi credentials stay strictly
  in-memory and never leave the browser.

## Development

```sh
pnpm --filter @gdgjp/qr dev
pnpm --filter @gdgjp/qr typecheck
pnpm --filter @gdgjp/qr test
```
