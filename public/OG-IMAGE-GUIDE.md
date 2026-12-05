# Social Preview Images

The approved QX icon and QuoteXbert wordmark are rendered into
`public/og-image.png` (1200 × 630) and `public/twitter-image.png` (1200 × 675).
Next.js metadata uses these PNGs for Open Graph and Twitter previews.

Regenerate the derived web and native icons, lockup, social images, and splash
screens from the approved artwork with:

```sh
node scripts/generate-favicons.mjs
```

The icon and wordmark masters live in `public/branding`. Do not replace them,
redesign the logo, or create a separate social-image identity. The shared brand
colors are defined in `app/globals.css`.
