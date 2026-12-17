# PUCON ’27 product requirements

PUCON is the FCIT, University of the Punjab computing convention. The responsive, English-language site uses the PUCON brand kit and provides a home page, 17 module pages, Highlights, Event Timeline and Registration. The module catalog lives in [src/modules.mjs](src/modules.mjs). Keep unconfirmed event details pending and support keyboard navigation and reduced motion.

## Registration

- Use an account-free flow for module selection, team setup, one screen per participant, optional discount and payment. The first participant is the captain. Require a team name whenever the module allows teams, even for one member. Permit one active captain entry per module and allow participants to join other rosters. Reject repeated members and identical rosters regardless of order.
- Look up reusable cards by a 13-digit CNIC or B-form number during open registration. Show saved name, email, phone and academic details as read-only. Collect those details for new cards and save them on successful submission. Students supply institution, degree and semester 1–8. Organizers handle corrections.
- Organizers set team sizes for each module, including Quiz Competition, and manage eligibility, fees, deadlines, caps and availability. Junior Competitive Programming requires semesters 1–4 for every participant. Pending and confirmed entries count against capacity. Active entries lock team size and semester rules.
- Charge a positive fee per entry after applying the larger of the captain’s FCIT saving and one valid code. Collect transfer reference, sender, amount and a readable JPG, PNG or WebP receipt under 1 MB. Save the entry as pending and show its ID and support details. Registration has no draft or slot hold.

## Admin

Analytics is the private admin landing page. Dedicated pages support module and discount settings, registration and receipt review, payment confirmation, participant and roster corrections, audit history, and filtered analytics and CSV. Preserve original bills and receipts. Record reasons for reversals and cancellations. The standard CSV has one row per registration and excludes CNIC and receipt references.

Email the captain automatically after submission and payment confirmation. From a pending registration, an organizer can send a standard payment rejection email that asks the captain to contact PUCON support. This leaves the entry pending. Registration review shows email delivery status and allows a failed message to be retried.

## Release

Keep registration closed until organizers approve launch. Check the public flow on mobile and desktop and verify that admin changes reach public registration. See [todo.md](todo.md) for remaining verification, V3 workstreams and full-CNIC export.
