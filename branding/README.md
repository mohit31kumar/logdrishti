# LogDrishti brand artwork

The source SVG and its metadata are copied verbatim from the owner's Shaitanishakti Icons library:

- [Canonical SVG at commit d9f21bc](https://github.com/mohit31kumar/shaitanishakti-icons/blob/d9f21bc9c88b429deeacd1dbd43cb5e77c3d40d8/brands/log-drishti.svg)
- [Brand metadata, attribution, and usage terms](log-drishti.json)
- [Library color-slot example](https://github.com/mohit31kumar/shaitanishakti-icons/blob/d9f21bc9c88b429deeacd1dbd43cb5e77c3d40d8/README.md#multicolor-brand-artwork)

Credit: Mohit Kumar. Original AI-assisted vector design for LogDrishti. The artwork has individual brand permission terms; it is not automatically covered by this repository's MIT software license. Use it only to identify LogDrishti.

Run `python3 scripts/brand-assets.py` to regenerate the deployable full and compact marks in `apps/dashboard/public/brand/`, or `python3 scripts/brand-assets.py --check` to verify that generated variants match the source.

The default full asset is byte-for-byte the library SVG. The dark asset uses the palette illustrated by the library's README. The compact version retains only the eye, prompt and cursor groups and adjusts the viewport. No paths are redrawn or modified. GitHub Pages copies the same generated artwork, which is also used by the application and the repository README.
