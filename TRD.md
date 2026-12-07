# PUCON ’27 — Technical requirements

## Architecture

Generate static HTML using a dependency-free Node build script. Astro was initially planned but the npm registry is inaccessible in this environment. The static generator maintains the same page and content architecture without installation.

- Routes: /, /modules/<stable-slug>/, /highlights/, /timeline/, /registration/.
- Shared page template and a single module collection containing name, slug, introduction and category.
- Shared CSS and brand assets vendored from ../pucon-kit into brand/ for standalone deployment.
- Vendor 20 Figma AI-generated SVG emblems in brand/assets/modules, exported from the editable [PUCON competition emblems file](https://www.figma.com/design/rInMOCusU8yRbGxuIBXHyF). The homepage uses requestAnimationFrame-driven staggered orbits, depth scaling and pointer drift, plus CSS animated trails. Orbit emblems are native module links; two separated orbital tracks keep stable angular spacing while emblems drift and scale independently. Tracks extend beyond the hero boundary and accelerate together with their colored trail in response to wheel input and measured scroll velocity, then ease back to normal; hovered or focused emblems ease into a small lag while the others continue moving. On narrow screens, the emblems drift in two accessible rows. A single WebGL renderer supplies Bayer-dithered pixel fields to visible artwork panels using the four original brand mesh textures, subtle animated sampling offsets, the exact Bayer matrix, four RGB levels, three-pixel pitch and nearest-neighbor scaling. Matching original dithered exports serve as per-panel fallbacks; panels update at up to 30 FPS and the hero at display refresh rate. Static brand imagery and stepped background motion provide fallback. Shared JavaScript implements category filters, section reveals, continuous scroll progress, global pause and reduced-motion handling. The hero opens with a slower staged reveal with a large persistent, pointer-responsive brand mark and wordmark, emblems respond to pointer position with subtle tilt and shadow, and the desktop scroll rail shows the moving section caption, progress percentage and clickable section ticks. All routes remain static.
- Build command: npm run build. Output: dist/.
- Preview command: npm run preview.

## Cloudflare hosting

Deploy dist/ as Workers Static Assets, using directory index HTML handling and a 404 page. Add restrictive security headers in the static output. Only public assets enter the build. Production deployment requires a Cloudflare account and domain decision.

## Future backend

FastAPI can serve registration and other dynamic APIs independently. Keep public routes stable. Define endpoint contracts, authentication and origin policy when the backend is implemented. V1 uses no database, API calls, accounts or form submissions.

## Verification

Check generated page count and links, direct routes, responsive layout, keyboard focus, reduced motion and content accuracy. Keep the generated output out of Git.
