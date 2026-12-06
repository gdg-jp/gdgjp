# @gdgjp/qr (`qr.gdgs.jp`)

Material Design 3 Expressive Wi-Fi & URL QR code generator for GDG Japan events and everyday sharing.

## Features

- Android Material Design 3 Expressive style animated shape QR codes (greedy block grouping, spring
  and emphasized motion curves, continuously rotating finder centers).
- Tap/click QR code to toggle immediately between stylized M3 QR and classic high-compatibility
  black-and-white QR.
- Wi-Fi sharing (`WPA / WPA2`, `WPA3 (SAE)`, `WEP`, Open, hidden SSID) and general Text / URL modes.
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
