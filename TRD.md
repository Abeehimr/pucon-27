# PUCON ’27 — Technical requirements

## Architecture

Generate static HTML using a dependency-free Node build script. Astro was initially planned but the npm registry is inaccessible in this environment. The static generator maintains the same page and content architecture without installation.

- Routes: /, /modules/<stable-slug>/, /highlights/, /timeline/, /registration/.
- Shared page template and a single module collection containing name, slug, introduction and category.
- Shared CSS and brand assets vendored from ../pucon-kit into brand/ for standalone deployment.
- Vendor 20 Figma AI-generated SVG emblems in brand/assets/modules, exported from the editable [PUCON competition emblems file](https://www.figma.com/design/rInMOCusU8yRbGxuIBXHyF). The homepage uses requestAnimationFrame-driven staggered orbits, depth scaling and pointer drift. Orbit emblems are native module links; two separated orbital tracks keep stable angular spacing while emblems drift and scale independently. Tracks extend beyond the hero boundary and accelerate together in response to wheel input and measured scroll velocity, then ease back to normal; hovered or focused emblems ease into a small lag while the others continue moving. The ellipse routes avoid the official logo. The emblem orbit is hidden and skips calculations on narrow screens; every module remains available in the lineup. Only the hero uses WebGL, rendering directly into its canvas without framebuffer copies. The shader animates the original panoramic mesh with Bayer quantization, a three-pixel desktop and four-pixel mobile pitch, throttled to approximately 30/24 FPS. The homepage module and supporting-page cards share a single profile-card template with dark banners with a separate foreground vector emblem and an individual technical line illustration. The 17 module drawings are Figma-generated and exported from the [module banner sheet](https://www.figma.com/design/rInMOCusU8yRbGxuIBXHyF?node-id=5-2). Desktop artwork panels use composited movement of pre-dithered textures only while visible; mobile cards use static brand textures. Lossless WebP assets retain original pixel values while reducing transfer size. The animation loop runs only while the hero intersects the viewport, and geometry is cached until resize. Shared JavaScript implements category filters, section reveals, continuous scroll progress, global pause and reduced-motion handling. The hero opens with a slower staged reveal with a large persistent, pointer-responsive brand mark and wordmark, emblems respond to pointer position with subtle tilt and shadow, and the desktop scroll rail shows the moving section caption, progress percentage and clickable section ticks. Timeline and Registration share the Highlights heading layout with text status labels, unframed technical illustrations and existing hero button styles. Highlights uses a responsive 17-photo comic grid with landscape and tall portrait panels, resized WebP photos and lazy loading. All routes remain static.
- Build command: npm run build. Output: dist/.
- Preview command: npm run preview.

## Cloudflare hosting

Deploy dist/ as Workers Static Assets, using directory index HTML handling and a 404 page. Add restrictive security headers in the static output. Only public assets enter the build. Production deployment requires a Cloudflare account and domain decision.

## Future backend

FastAPI can serve registration and other dynamic APIs independently. Keep public routes stable. Define endpoint contracts, authentication and origin policy when the backend is implemented. V1 uses no database, API calls, accounts or form submissions.

## Verification

Check generated page count and links, direct routes, responsive layout, keyboard focus, reduced motion and content accuracy. Keep the generated output out of Git.
