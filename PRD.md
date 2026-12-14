# PUCON ’27 — Product requirements

## Goal

Introduce the FCIT, University of the Punjab computing convention and help prospective participants discover competitions. V1 is an English-language, responsive, frontend-only site.

## V1 pages

- Home: PUCON ’27 / Code the Chaos, overview, 17-module lineup, links to Highlights, Event Timeline and Registration.
- Module details: individual URLs, short activity introductions, forthcoming-details notice and return to lineup.
- Highlights: 17-photo comic-style gallery using authentic photographs from previous editions.
- Event Timeline: event date and schedule announcement pending; simple text page matching the Highlights heading layout.
- Registration: registration is not open yet; simple text page with links to modules and timeline.

## Module lineup

1. Competitive Programming
2. Junior Competitive Programming
3. Web Hackathon
4. AI/ML Hackathon
5. Data Analytics
6. Capture The Flag
7. Quiz Competition
8. Line following robot contest
9. SumoWars
10. RC car contest
11. Robo Futsal
12. UI/UX Contest
13. Game Design Contest
14. Reel Deal contest
15. Esports FIFA
16. Esports Tekken
17. Esports Pubg

## Content and design

Use the PUCON brand kit as the identity source. The supplied ArtCraft recording inspires a centered kinetic hero with 12 interactive orbiting competition emblems linking to module pages, live Bayer-dithered pixel color, a consistent profile-style module lineup with wide dark banners with 17 distinct module-specific technical illustrations, foreground module emblems and category filters; the three supporting-page cards use the same design, compact persistent navigation and a continuous right-side scroll rail with a moving active section caption. A large persistent official logo leads the slower opening animation and responds to the pointer; scroll velocity accelerates emblems and pointer interactions add responsive tilt and shadows. All 17 modules and the three supporting pages have custom AI-assisted vector emblems that use the brand palette and cybernetic forms. Use pixel display typography for the wordmark, Inter for headings and body text, and JetBrains Mono for metadata. Module pages reuse competition artwork. Highlights uses an editorial gallery. The 2025 site is historical context. Keep event date, rules, eligibility, fees and prizes pending until organizers confirm them.

## V1 acceptance

All 21 pages work via direct URL and refresh. Home lists every module once with its correct link. Mobile uses a hamburger navigation menu and a single-column module lineup. Navigation works on small screens and without JavaScript. Images have appropriate alternatives; keyboard focus and reduced motion are supported. Registration collects no data.

## V2 registration

- Offer an account-free, mobile-friendly flow in three steps. Select a module, enter participants, then review the bill and submit payment proof. Module links preselect the module. Show the closed state until an admin opens a configured module.
- The first participant is the captain and submits one entry per module. Teams require a team name. Each participant can enter other modules or join different rosters in the same module. Reject duplicate members, repeated solo entries and identical rosters regardless of member order.
- Start each card with a 13-digit CNIC or B-form number. Autofill a matching card with full, read-only details during open registration. For new cards collect name, email, Pakistani mobile number, semester 1–8 or nonstudent status, and institution and degree for students. Save new cards on successful submission without email verification. Direct corrections to organizers.
- Quiz Competition requires exactly three participants. Junior Competitive Programming requires every member to be in semesters 1–4. Organizers configure team sizes, eligibility, fees, capacity, deadlines and availability for each module. Opening requires team sizes and a positive fee. Pending and confirmed entries count toward capacity and lock the module’s roster rules.
- Charge a fixed fee per entry. Compare the captain’s FCIT email-domain discount with one valid discount code and apply the larger saving. Discounts can be percentages or fixed PKR amounts. Each code applies across modules until disabled. Its value stays fixed after creation. Every entry has a positive total.
- Collect a transfer reference, sender name, amount and a readable JPG, PNG or WebP receipt under 1 MB. Save the entry as pending, show its ID, pending status, summary and support details to the captain. There are no drafts or slot holds. If registration fills or closes during payment, direct the captain to organizers.
- Provide a separate private dashboard for the organizer. In production the dashboard runs on the Docker server and is accessed over an SSH tunnel using a one-time browser link. It connects to PostgreSQL through a dedicated admin role. Include searchable, paginated filters and analytics for entries, unique participants, status, module capacity, revenue, discounts, institutions and trends. Provide a filtered CSV with one row per registration. A separate audited full-CNIC export is deferred.
- Admins review reused transfer references, confirm payments, correct participant cards and payments, edit rosters and captains, cancel entries and reverse confirmations. Keep the submitted bill after corrections and flag any eligibility changes for review. Record reasons for cancellation and reversal, with organizer follow-up handled offline.

See the [V2 workstreams](todo.md#v2-registration) for scope and dependencies. Product decisions require organizer approval in the [decision log](decisions.md).

## V2 acceptance

Verify the three steps on mobile and desktop, read-only card reuse, module rules, duplicate handling, pricing and capacity under concurrent submission. Verify private dashboard and receipt access, payment confirmation and persisted status, and preservation of the existing public routes and motion controls. Keep registration closed until launch settings are confirmed.

## V3 scope

Each workstream builds on V2 and can be released independently. The labels are for tracking and do not set release order.

| Workstream | User outcome | Release dependency |
|---|---|---|
| V3-A Payment gateway | Captains pay online and registrations reflect verified payments. | V2 billing and confirmation, plus a provider approved by organizers. |
| V3-B Participant status | Participants check their entries across modules without creating an account. | V2 participant cards and registration records, plus an approved method for verifying access. |
| V3-C Admin roles | Organizers give staff and module leads access appropriate to their duties. | V2 admin sign-in and dashboard, plus an approved permission matrix. |
| V3-D Email notifications | Captains receive submission emails and each participant receives a payment confirmation. Staff can retry failed deliveries. | V2 registration and payment confirmation, plus organization SMTP. |
