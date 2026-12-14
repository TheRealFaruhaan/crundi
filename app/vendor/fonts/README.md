# Geist and Geist Mono

The two typefaces of the Crundi design system (`docs/design-system.md`), bundled so Crundi never loads a font from a CDN.

| File here | In the release archive | Bytes |
| --- | --- | --- |
| `Geist-Variable.woff2` | `geist-font/Geist/webfonts/Geist[wght].woff2` | 69,764 |
| `GeistMono-Variable.woff2` | `geist-font/GeistMono/webfonts/GeistMono[wght].woff2` | 71,196 |
| `Geist-OFL.txt` | `geist-font/OFL.txt` | 4,384 |

- Source: <https://github.com/vercel/geist-font>, release `v1.10.0`, `geist-font-v1.10.0.zip`
- SHA-256 of the archive: `d1d0044f445342e257e83689207d38c0ebb027906b37f353d31ffb773af13232`
- Licence: SIL Open Font License 1.1 (`Geist-OFL.txt`)
- The files are unmodified: copied byte for byte and only renamed, because square brackets do not suit URLs.

Both are variable fonts covering weights 100 to 900. Crundi serves the two `.woff2` files at `/vendor/fonts/<name>`; the licence and this file are not served. The Android app carries its own static copies from the same archive in `android/app/src/main/res/font/`.

To update: download the new release archive, check its SHA-256, copy the same three files over these, and change the tag and the hash above.
