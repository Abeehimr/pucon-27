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

The workstream split was approved in [D-001](decisions.md#d-001-v2-workstream-split). Dependencies below describe integration. Workstreams can be developed and tested against approved contracts and fixtures while their prerequisites are in progress.

### Workflow for each V2 module

1. Review the module scope and prerequisites with the user. Record new decisions in [decisions.md](decisions.md) and get explicit approval before adopting them.
2. Create a dedicated branch from the integration branch for the module, such as `v2/a-hosting-foundation`. Use approved contracts and fixtures if the module can be built before its integration prerequisites land.
3. Commit each completed checklist point as it is finished. Include any related schema documentation with its migration.
4. Run the module checks and provide the branch name, commit IDs, setup and test steps, and any required test credentials or configuration through appropriate private channels. Provide a preview when the module needs one and report what was verified.
5. Wait for the user's explicit approval of that module before merging its branch into the integration branch. Record any feedback and commit fixes on the same module branch for review.

The current integration branch is named `master` in this checkout. Confirm the target before any merge if it changes.

### V2 planning

- [x] Document the agreed product scope and technical baseline.
- [x] Create [decisions.md](decisions.md) and the [schema.md](schema.md) scaffold.
- [x] Get approval for the workstream split in D-001.
- [x] Record Docker hosting and the move of email notifications to V3-D.

### V2-A · Docker and API foundation

- [ ] Scaffold FastAPI, add its Dockerfile and verify the health endpoint in Docker.
- [ ] Add development Compose with local PostgreSQL and verify API connectivity.
- [x] Add isolated test Compose configuration with its own database and receipt volumes.
- [x] Add production Compose configuration using the same API image, persistent volumes and runtime secrets.
- [ ] Verify private receipt volume access and cleanup, persistence across restarts and isolation when resetting test data.
- [x] Document build, start, test and image update commands.

The remaining checks require a working Docker daemon. Their implementation is on the module branch and runtime verification is pending.

### V2-B · Module rules and availability

Requires V2-A for integration.

- [x] Add the module settings migration and update schema.md.
- [x] Seed the 17 existing module slugs as closed.
- [x] Set and validate team size and semester rules, including Quiz and Junior CP.
- [x] Evaluate availability from opening status, deadline and capacity.
- [x] Add the read-only module settings API.
- [x] Test eligible and ineligible entries and open, closed, expired and full modules using rule fixtures.
- [ ] Run the PostgreSQL migration and API check with `./scripts/check-module-settings.sh`.

### V2-C · Participant cards

Requires V2-A and V2-B for integration.

- [x] Add the participant card migration and update schema.md.
- [x] Validate card fields and normalize CNIC and B-form numbers.
- [x] Store IDs securely and implement full read-only lookup for an open module with rate limiting.
- [x] Add automated checks for new-card validation, formatted ID matching, and read-only card responses.
- [ ] Run the isolated PostgreSQL participant-card checks with `./scripts/check-participant-cards.sh`.
- [x] Add module selection and the participant card step to the real registration page.
- [ ] Verify the real registration page with synthetic cards in the isolated local stack.

### V2-D · Pricing and discounts

Requires V2-A, V2-B and V2-C for integration.

- [x] Add fee and discount storage and update schema.md.
- [x] Calculate the fixed entry fee and captain’s FCIT discount on the server.
- [x] Validate the discount code and apply the larger eligible saving.
- [x] Show and refresh the bill on the real registration page.
- [x] Test percentage and fixed discounts, disabled codes and positive final totals with fixtures.
- [ ] Verify the live bill and invalid-code behavior in the isolated Docker and browser test stack.

### V2-E · Private receipt storage

Requires V2-A for integration.

- [x] Add the private-volume storage helper for final submission.
- [x] Validate receipt image format and size without storing uploads.
- [x] Add transfer fields, resize, validation and receipt preview to the real registration page.
- [x] Add the cleanup helper for V2-F to call when submission fails.
- [x] Test supported and invalid images, byte and pixel limits, storage permissions and cleanup.
- [ ] Run `./scripts/check-receipts.sh` and verify the upload flow on the real registration page.

### V2-F · Registration submission

Requires V2-B through V2-E for integration.

- [x] Add registration, roster and payment migrations and update schema.md.
- [x] Validate participant cards, the roster and the quoted bill against current rules.
- [x] Save pending entries, new cards, bill and payment evidence in one database transaction.
- [x] Enforce the roster and capacity rules under concurrent submissions.
- [x] Add checks for duplicate rosters, overlapping teams, safe retries, rollback and concurrent capacity.
- [x] Connect the real registration page to submission and pending confirmation.
- [ ] Run `./scripts/check-registrations.sh` and verify a complete entry in the browser.

### V2-G · Public registration frontend

V2-F is approved for merge. The current registration design still needs a separate redesign and user review when requested.

Requires V2-B through V2-F for integration. Develop against approved fixtures while those modules are in progress.

- [ ] Build module selection, module-page links and the closed state.
- [ ] Extend the V2-C participant card step for complete rosters and carry it into payment review.
- [ ] Show the bill and collect transfer details and a readable receipt preview.
- [ ] Polish the existing confirmation layout for the registration ID, pending status and support details.
- [ ] Test the three-step flow on mobile and desktop, including validation errors.

### V2-H · Local admin and audit

Requires V2-A for integration.

- [x] Add restricted runtime roles and the audit migration. Update schema.md.
- [x] Connect registration to the narrow public operations and separate production credentials.
- [x] Add a standalone local admin app with a system keychain and one-time browser session.
- [x] Document development and SSH tunnel access and add a privilege-isolation test.
- [ ] Verify the restricted API and admin audit in Docker and test local keychain launch on the organizer's computer.

### V2-I · Admin module and discount settings

Requires V2-B, V2-D and V2-H for integration.

- [x] Add settings permissions, fixed-rule constraints and settings audit records.
- [x] Add admin controls for module rules, availability, deadlines and caps.
- [x] Add admin controls for fees, FCIT discounts and discount codes.
- [x] Add authorization, validation, audit, and public availability and pricing checks.
- [ ] Run the isolated Docker checks and verify the local admin controls in the browser.

### V2-J · Admin registration and payment management

Requires V2-E, V2-F and V2-H for integration.

- [x] Run the production admin in a private Docker service with an SSH tunnel and one-time browser links.
- [x] Build registration details, duplicate transfer review and authenticated receipt viewing on a read-only mount.
- [x] Add participant card, payment, roster and captain corrections with original bills and receipts preserved.
- [x] Add payment confirmation, reversal and cancellation with audit records.
- [x] Add isolated integration checks for session, receipts, statuses and corrections.
- [ ] Run the Docker integration checks and verify the admin app through the server’s SSH tunnel.

### V2-L · Analytics, filters and exports

Requires V2-F and V2-H for integration.

- [x] Build the searchable, paginated list with shared filters.
- [x] Show filtered participation, capacity, status, financial, discount and institution metrics and trends.
- [x] Add one-row-per-registration CSV with the same filters.
- [x] Add tests for shared filters, totals, authenticated downloads and CSV content.
- [ ] Run the isolated Docker checks and verify filters and downloads in the admin browser.

### V2-M · Integration and launch

Requires V2-A through V2-J and V2-L. V2-K moved to V3-D.

- [ ] Test registration through admin confirmation and verify the payment status is saved.
- [ ] Recheck existing public routes, mobile layout and accessibility.
- [ ] Configure approved module rules, fees, caps, deadlines, FCIT domains and payment instructions.
- [ ] Configure the organizer’s local admin role, SSH access, support contact and production runtime credentials.
- [ ] Build and verify the static frontend Docker image and add it to production Compose.
- [ ] Confirm how Caddy runs on the server and reserve free loopback ports or a shared Docker network for the PUCON upstreams. Keep the existing port-80 app working.
- [ ] Add the PUCON hostname to Caddy and route the public pages and `/api/*` over the same HTTPS origin. Carry over response headers and upload limits. Verify HTTPS and the existing app before launch.
- [ ] Verify the SSH tunnel reaches the private admin service and that both apps use the same production database. With registration closed, run smoke tests and verify that a module setting saved in admin is visible through the public API.
- [ ] Get launch approval and verify registration opens for the intended modules.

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

### V3-D · Email notifications

Requires V2-F and V2-J.

- [ ] Add the delivery queue migration and update schema.md.
- [ ] Queue the captain’s submission email and each participant’s confirmation email alongside the corresponding state change.
- [ ] Add a local test inbox to Compose and verify delivery using synthetic recipients.
- [ ] Record delivery results and implement bounded automatic retries and manual resend.
- [ ] Verify repeated confirmation does not create duplicate delivery jobs.
- [ ] Configure organization SMTP over TLS on port 465 and verify production delivery.

## Deferred admin exports

- [ ] Design and implement a separate audited full-CNIC export when requested.
