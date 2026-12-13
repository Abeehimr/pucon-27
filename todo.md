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

The workstream split is proposed in [D-001](decisions.md#d-001-v2-workstream-split). Dependencies below describe integration. Workstreams can be developed and tested against approved contracts and fixtures while their prerequisites are in progress.

| ID | Workstream | Integration prerequisites | Completion check |
|---|---|---|---|
| V2-A | Hosting and API foundation | None | Verify FastAPI on Workers, Hyperdrive with asyncpg, private Supabase Storage and SMTP on port 465 within free-tier limits. |
| V2-B | Module rules and availability | A | Seed the 17 module slugs as closed. Validate team size, semester eligibility, deadlines and caps. |
| V2-C | Participant cards | A | Test normalized ID lookup, masked read-only reuse and validation of new cards. |
| V2-D | Pricing and discounts | A, B, C | Test the fixed fee, captain’s FCIT eligibility, discount codes and positive server-calculated totals. |
| V2-E | Private receipt storage | A | Test upload type and size validation, private access and cleanup after failure. |
| V2-F | Registration submission | B, C, D, E | Verify atomic creation of pending entries, duplicate roster handling, retries and concurrent capacity enforcement. |
| V2-G | Public registration frontend | B, C, D, E, F | Test the three-step mobile and desktop flow, module links, closed state and submission summary. Develop against fixtures. |
| V2-H | Admin sign-in and audit | A | Verify Google allowlist enforcement and audit recording. Develop independently of the public form. |
| V2-I | Admin module and discount settings | B, D, H | Verify authorized staff can manage rules, availability, pricing and codes. |
| V2-J | Admin registration and payment management | E, F, H | Verify private receipt review, duplicate transfer review, corrections, confirmation, reversal and cancellation. |
| V2-K | Email notifications | A, F, J | Test captain submission email and per-participant confirmation, with delivery deduplication, retry and manual resend. The delivery worker can be tested with fixture events. |
| V2-L | Analytics, filters and exports | F, H | Verify counts, capacity, financial metrics, filters and the separately audited full-CNIC export against seeded data. |
| V2-M | Integration and launch | A–L | Verify end-to-end flows and existing public pages, configure production inputs and keep registration closed until approved for launch. |

### Workflow for each V2 module

1. Review the module scope and prerequisites with the user. Record new decisions in [decisions.md](decisions.md) and get explicit approval before adopting them.
2. Create a dedicated branch from the integration branch for the module, such as `v2/a-hosting-foundation`. Use approved contracts and fixtures if the module can be built before its integration prerequisites land.
3. Commit each completed checklist point as it is finished. Include any related schema documentation with its migration.
4. Run the module checks and provide the branch name, commit IDs, setup and test steps, and any required test credentials or configuration through appropriate private channels. Provide a preview when the module needs one and report what was verified.
5. Wait for the user's explicit approval of that module before merging its branch into the integration branch. Record any feedback and commit fixes on the same module branch for review.

The current integration branch is named `master` in this checkout. Confirm the target before any merge if it changes.

### Implementation checklist

- [x] Document the agreed product scope and technical baseline.
- [x] Create [decisions.md](decisions.md) and the [schema.md](schema.md) scaffold.
- [ ] Review and approve the workstream split and upcoming decisions.
- [ ] V2-A hosting and API foundation.
- [ ] V2-B module rules and availability.
- [ ] V2-C participant cards.
- [ ] V2-D pricing and discounts.
- [ ] V2-E private receipt storage.
- [ ] V2-F registration submission.
- [ ] V2-G public registration frontend.
- [ ] V2-H admin sign-in and audit.
- [ ] V2-I admin module and discount settings.
- [ ] V2-J admin registration and payment management.
- [ ] V2-K email notifications.
- [ ] V2-L analytics, filters and exports.
- [ ] V2-M integration and launch. Confirm organizer emails, SMTP, payment instructions, support contact, FCIT domains and module settings.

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
