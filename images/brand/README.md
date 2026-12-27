# Hex-Compass Brand Kit (`images/brand/`)

All assets in this folder share the **Hex-Compass** geometry (pointy-top benzene/R-hex frame, three alternating aromatic bond bars in pine/lake/ochre, and a faceted copper North compass needle) in both **Daylight Survey (Light)** and **Star Chart Night (Dark)** palettes.

## Files

| Asset | Role | Formats |
| --- | --- | --- |
| `hex-compass-small-{light,dark}` | Tier 1 (`_brand.yml` `logo.small`): navbar & compact icons | `.svg`, `.png` |
| `hex-compass-medium-{light,dark}` | Tier 2 (`_brand.yml` `logo.medium`): RevealJS slides, Typst PDFs, print seals | `.svg`, `.png` |
| `hex-compass-crest-{light,dark}` | Tier 3 (`_brand.yml` `logo.large`): About crest, GitHub profile, hex stickers | `.svg`, `.png` |
| `hex-compass-lockup-{light,dark}` | Horizontal wordmark lockup (`James H. Wade · CHEMISTRY · CODE · AI TOOLS`) | `.svg` |
| `og-card-source.svg` | Earlier share card, kept for reference. `images/og-card.png` is now photographed from the homepage map by `scripts/capture-map.py` | `.svg` |
| `pines-near.svg`, `pines-far.svg` | Tree line above the footer, used as CSS masks | `.svg` |
| `../favicon.svg`, `../favicon.ico`, `../apple-touch-icon.png` | Adaptive dark/light browser favicon + iOS touch icon | `.svg`, `.ico`, `.png` |

## Re-rasterizing after SVG edits

```bash
rsvg-convert -w 600 images/brand/hex-compass-crest-light.svg -o images/brand/hex-compass-crest-light.png
```
