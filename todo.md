# V1 tasks

- [x] Confirm page scope, module names and pending-content policy.
- [x] Record product and technical requirements.
- [x] Implement static generator and shared navigation.
- [x] Build homepage and 17 module pages.
- [x] Build registration, timeline and highlights pages.
- [x] Integrate brand artwork, typography and motion.
- [x] Add Cloudflare static hosting configuration.
- [x] Verify static build, 21 routes, module links and local assets.
- [ ] Verify desktop/mobile rendering, direct HTTP navigation, keyboard focus and reduced motion in a browser. Sandbox blocks local server sockets and Chromium.
- [ ] Verify Cloudflare deployment and response headers on the hosted site.

## Visual redesign

- [x] Centered orbital hero with scalable vector artwork.
- [x] Illustrated module lineup and hybrid typography.
- [x] Refreshed detail pages, highlights and footer.
- [x] Add pause control and reduced-motion styles.
- [x] Verify static build, unique illustrations and routes.
- [ ] Review desktop/mobile screenshots against recording and measure animation FPS on real hardware.

## Art direction and motion redesign

- [x] Generate and export 17 competition and three supporting page emblems using Figma.
- [x] Inspect all 20 exported artwork assets as a contact sheet.
- [x] Implement kinetic hero with multiple paths, depth, pointer movement and colored trails.
- [x] Animate Bayer-dithered pixel fields in hero and visible artwork panels.
- [x] Add editorial card sizes, category filters and scroll-responsive right rail.
- [x] Add section entrances, hover interactions and global motion pause.
- [x] Validate shader syntax, build output, asset links, filtering and motion control handlers.
- [x] Add hero opening sequence, scroll acceleration, responsive emblem tilt and revised scroll ruler.
- [x] Verify scroll progress, acceleration and orbital spacing with simulated frames.
- [x] Add a large interactive official hero logo, slower opening and remove duplicate scroll navigation labels.
- [x] Remove per-card canvas and framebuffer copies; use composited desktop textures and static mobile artwork.
- [x] Optimize image payload with verified lossless WebP, throttle hero shader and stop animation when offscreen.
- [x] Normalize fine-dither module banners and adopt profile-style card layouts.
- [x] Generate, export and inspect 17 unique Figma technical banner illustrations.
- [ ] Review full-page browser screenshots and measure animation FPS; local HTTP server blocked by sandbox permissions.

## Future content

- [ ] Confirm event date and schedule.
- [ ] Confirm module rules, fees, eligibility and prizes.
- [x] Build ten-panel comic-style Highlights grid using a shared temporary illustration.
- [x] Replace highlights placeholders with all 17 supplied event photos.
- [ ] Confirm production domain and deploy.

## V2 registration

- [x] Confirm v2 scope and document the product requirements, architecture and milestones.
- [ ] Verify free-tier FastAPI deployment, Hyperdrive with asyncpg, private Supabase uploads and SMTP over TLS on port 465.
- [ ] Add PostgreSQL migrations, closed-by-default module settings and masked participant lookup.
- [ ] Build the mobile-friendly registration form, module links, roster validation and discount calculations.
- [ ] Implement private receipt handling, atomic submission, payment review and email delivery with retries.
- [ ] Add Google admin sign-in, payment confirmation, card and roster corrections, and module and discount settings.
- [ ] Add dashboard analytics, filters, CSV exports and audit history.
- [ ] Test registration rules, concurrent submissions, admin authorization, receipt privacy and email retries. Recheck existing routes and responsive behavior.
- [ ] Document deployment and configure organizer emails, SMTP, bank instructions, support contact, FCIT domains and module rules, fees, deadlines and caps before opening registration.

## V3 backlog

Each workstream can ship independently once its V2 dependencies are ready.

### V3-A Payment gateway

- [ ] Compare provider fees, settlement and onboarding requirements, then select a provider.
- [ ] Integrate checkout and verified callbacks with V2 billing and confirmation.
- [ ] Test successful, failed and repeated callbacks, and verify manual transfer still works.

### V3-B Participant status

- [ ] Confirm the account-free verification method and summary fields.
- [ ] Build the status page and read-only access to the participant’s entries across modules.
- [ ] Test privacy, expired or invalid verification, and entries in each V2 status.

### V3-C Admin roles

- [ ] Confirm the staff permission matrix and module lead scope.
- [ ] Enforce role and module permissions in the API and reflect them in the dashboard.
- [ ] Test cross-module access denial and verify existing admin access.
