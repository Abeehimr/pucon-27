# PUCON ’27 product requirements

PUCON is the FCIT, University of the Punjab computing convention. The responsive, English-language site uses the PUCON brand kit and provides a home page, 19 module pages, Highlights, Event Timeline and Registration. The module catalog lives in [src/modules.mjs](src/modules.mjs). Keep unconfirmed event details pending and support keyboard navigation and reduced motion.

Maze Solver belongs to Robotics and Innovate and Pitch to Creative. Both start closed to registration and students-only, with fees and team sizes unset.

## Registration

- Center every step at the same width. Use paired fields on desktop and one column on mobile. Keep the upload control, receipt preview, validation and replacement actions together.

- Use an account-free flow for module selection, team setup, one screen per participant, optional discount and payment. The first participant is the captain. Require a team name whenever the module allows teams, even for one member. By default each participant may have one pending or confirmed entry per module. Admins can allow repeat participation, including identical teams and repeat captains. Each active team needs a unique name within its module, ignoring case and extra whitespace. Solo-only entries remain unnamed. Each participant appears once per entry. Cancellation releases the name and participation slot.
- Look up reusable cards by a 13-digit CNIC or B-form number during open registration. Show saved name, email, phone and academic details as read-only. Collect those details for new cards and save them on successful submission. Students supply institution, degree and semester 1–8. Organizers handle corrections.
- Organizers set team sizes and optional semester ranges for each module, along with fees, deadlines, caps and availability. Pending and confirmed entries count against capacity. Organizers can allow non-students independently of semester limits, which apply only to students. Active entries lock team size and eligibility. Enable repeats anytime. Disable them only when no participant has multiple active entries.
- Charge a positive fee per entry after applying the larger of the captain’s FCIT saving and one valid code. Collect transfer reference, sender, amount and a readable JPG, PNG or WebP receipt under 1 MB. Save the entry as pending and show the payment status and organizer contact without the registration ID. Preserve progress in the current tab. Reloading requires selecting the receipt again. No slot is held.

## Admin

Analytics is the private admin landing page. Dedicated pages support module and discount settings, registration and receipt review, payment confirmation, participant and roster corrections, audit history, and filtered analytics and CSV. Preserve original bills and receipts. Record reasons for reversals and cancellations. The standard CSV has one row per registration and excludes CNIC and receipt references.

Email the captain automatically after submission and payment confirmation. From a pending registration, an organizer can send a standard payment rejection email that asks the captain to contact PUCON support. This leaves the entry pending. Registration review shows email delivery status and allows a failed message to be retried.

## Release

Keep registration closed until organizers approve launch. Check the public flow on mobile and desktop and verify that admin changes reach public registration. See [todo.md](todo.md) for remaining verification, V3 workstreams and full-CNIC export.
