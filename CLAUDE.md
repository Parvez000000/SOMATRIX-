# SOMATRIX: project brief
## Product
SOMATRIX ("Care That Comes to You.") is a website for requesting qualified therapy and rehabilitation professionals to visit customers at home in Delhi and Delhi NCR. The website collects the service request, home address and preferred visit time. The SOMATRIX operations team (representatives) contacts the customer, checks coverage and availability, assigns a verified practitioner, and confirms the visit. Founders: Bhavesh Kumar and Parvez Musharaff.
This is an IN-PERSON home-visit platform. NEVER build or mention online doctor consultation, video calls, meeting links, remote or teleconsultation pages, or e-prescriptions. There is NO online payment gateway in v1.
## Services and concerns (keep these two ideas separate everywhere: a "service" is what a practitioner provides; a "concern" is why the customer is asking)
Services:
- Physiotherapy home visit: core service. Assessment and therapy within the practitioner's verified qualifications and scope. Always listed.
- Chiropractic care: listed publicly ONLY when at least one verified practitioner approved for it exists and it is within their lawful scope.
- Dry cupping therapy: listed publicly ONLY when at least one verified practitioner approved for it (training, suitability checks and applicable requirements verified) exists.
- Wet cupping (also known as hijama): NOT IN MVP. It must never be published, bookable or selectable. Enforce this in code (see "Hard rules"). Do not seed it and do not mention it anywhere on the site.
Concerns (separate admin-editable list; a reason for an assessment, never a promise of treatment): Long-term body pain, Cervical / neck pain, Back pain, Shoulder pain, Knee pain, Mobility or stiffness, Rehabilitation after injury or surgery, Other physiotherapy-related concern (subject to screening). For long-term body pain the practitioner decides whether a home visit is appropriate.
## Roles
- CUSTOMER: can have an account (optional). Guests (no account) can also request a visit.
- PRACTITIONER: sees only assigned visits and only the customer details needed for the booked service, only within the visibility window below. Updates visit status. Visit notes only if VISIT_NOTES_ENABLED is on.
- REPRESENTATIVE: contacts customers, clarifies requests, checks coverage and availability, quotes the fee, assigns practitioners, confirms bookings, coordinates visits. Cannot manage services, areas, practitioner verification, roles or settings, and cannot waive charges.
- ADMIN: manages services, concerns, service areas, practitioner verification, fees guidance, bookings, representatives, access (roles, activate/deactivate), settings, charge waivers, and sees the audit log. There is NO public admin registration. Staff accounts (ADMIN, REPRESENTATIVE, PRACTITIONER) are created only by invitation from an ADMIN. The first ADMIN is created by a terminal script.
## Booking flow
1. Customer browses services, selects a service or a concern (or "Not sure, help me choose").
2. Customer enters: name, mobile number, who the visit is for (self or someone else, with that person's name and age group: Under 18, 18 to 59, 60 or above), full home address, locality, pin code, preferred date and time, and consents. Optional: landmark, access instructions, short concern description, relevant existing condition or injury, accessibility needs.
3. The pin code is checked against the admin-managed coverage list. Pin codes not on the list are not accepted; the customer sees a polite "we do not cover this area yet" message with the contact page. Never promise a visit outside the confirmed coverage.
4. The request page says "Request received" and that a SOMATRIX representative will contact them. It must NOT say confirmed until the team confirms. Do not promise a callback time.
5. Representative contacts the customer, clarifies, explains the estimated fee, checks coverage and availability.
6. Operations assigns a suitable verified practitioner. The customer is shown the practitioner's name and verified credentials BEFORE the visit is Confirmed, and must accept (recorded by the representative).
7. Customer receives confirmed details: practitioner identity, expected arrival window, fee and payment instructions (pay the practitioner after the visit).
8. Practitioner visits, checks suitability, and provides only services within their verified scope.
9. Visit is marked Completed. Customer can get a receipt, give feedback, or request a follow-up.
Statuses (use these exact labels): Request received -> Awaiting customer call -> Availability checked -> Practitioner assigned -> Confirmed -> Visit in progress -> Completed. Also Cancelled and Rescheduled.
Enum names: REQUEST_RECEIVED, AWAITING_CUSTOMER_CALL, AVAILABILITY_CHECKED, PRACTITIONER_ASSIGNED, CONFIRMED, VISIT_IN_PROGRESS, COMPLETED, CANCELLED, RESCHEDULED.
Allowed transitions live in ONE transition table with guards: reject anything not in the table. CANCELLED is reachable from any non-final status with a reason code (CUSTOMER_REQUEST, OUT_OF_AREA, NO_PRACTITIONER, UNREACHABLE, SPAM_OR_INVALID, NOT_SUITABLE, OTHER). RESCHEDULED is reachable from AVAILABILITY_CHECKED, PRACTITIONER_ASSIGNED and CONFIRMED and returns to AVAILABILITY_CHECKED once a new time is proposed. Re-assigning a practitioner returns the booking to PRACTITIONER_ASSIGNED and needs the customer's acceptance again. Guards for CONFIRMED: practitioner assigned, practitioner-sharing consent recorded, quoted fee set, arrival window set, customer acceptance recorded.
## Money and policies
- Customers pay the practitioner after the visit (cash/UPI recorded by the practitioner). No online payment.
- Fees are quoted by the representative after checking the request. Travel is included in the service fee and is never shown as a separate line. Money is stored as integer paise.
- Cancellation charge: 10000 paise (Rs. 100). Rescheduling charge: 5000 paise (Rs. 50). Fixed. Stored in the settings table, not hard-coded. Charges apply only when the customer cancels or reschedules after the booking reached CONFIRMED (setting CHARGE_FROM_STATUS, default CONFIRMED), never when SOMATRIX cancels or reschedules, and an ADMIN can waive a charge with a reason. A charge is recorded as PENDING (collection is manual). The charge rules must be shown to the customer before they submit a request and again in their confirmed details. These rules are marked NEEDS CONFIRMATION by the founders.
- Customers (guest or account) can only REQUEST cancellation or rescheduling; a representative applies it. The charge is decided by the booking status at the time of the request.
## Visibility window for practitioners (settings; defaults)
A practitioner assigned to a booking can see the customer's address, access instructions, mobile number, concern and relevant condition only from 24 hours before the arrival window starts until 12 hours after the visit is completed or the window ends. Outside that window they see only service, date and status. Before the customer's practitioner-sharing consent is recorded, they see nothing.
## Design (soft, calm, human, not a generic template)
See the "Design rules" section below; these apply to every page.
## Tech stack
Next.js (App Router) + TypeScript strict, PostgreSQL + Prisma, Tailwind, Zod for validation, argon2id for passwords, Cloudflare Turnstile for bot protection, email (Resend or SMTP) only for staff invitations, password resets and customer account verification, private S3-compatible storage for practitioner credential documents, Redis (Upstash) for rate limiting. Hosting with a managed Postgres in an India region. Vitest for tests. External services are used through adapters in src/lib/providers. No map embeds, no analytics or tracking scripts, no third-party chat widgets.
## Conventions
- Times stored in UTC, displayed in Asia/Kolkata. Currency shown as Rs. / the rupee sign; stored in paise.
- Mobile numbers: validate as Indian mobile numbers (10 digits starting 6 to 9) and store as E.164 (+91...). Pin codes: 6 digits, first digit not 0.
- Folders: src/app (routes and UI), src/server (services, repositories, authz), src/lib (env, security, providers, utils), prisma/, docs/, scripts/.
- No database calls from UI components or route handlers directly; go through src/server/repositories.
- Use UUIDs in URLs. Booking reference codes are random (10 characters from the Crockford base32 alphabet, shown as SOM-XXXXX-XXXXX), never sequential.
- Do NOT invent data: no made-up pin codes, practitioners, testimonials, ratings, statistics, awards, phone numbers, addresses, registration numbers or legal text. Where real content is needed, use a clearly marked placeholder and add it to docs/PLACEHOLDERS.md.
- Placeholder or unconfirmed legal/clinical text must be marked NEEDS LEGAL REVIEW, NEEDS CLINICAL REVIEW or NEEDS CONFIRMATION in the text itself.
## Hard rules
- Wet cupping: the service layer must reject creating, activating, publishing or booking any service whose name or slug matches wet cupping, wet-cupping, hijama or hijamah (case-insensitive, ignoring spaces, hyphens and underscores). This check lives in code and has tests; it cannot be switched off by an admin or a setting. If a customer types it in free text, flag the request for the representative ("service not offered") and do not promise it.
- Copy rules: never promise a cure or outcome, never claim to diagnose beyond a practitioner's verified scope, never say practitioners prescribe medicines, never call a request "confirmed" before the team confirms it, show practitioner titles and credentials exactly as verified. SOMATRIX is not an emergency service: say so on the home page, the booking form and the confirmation; direct urgent cases to 112.
- Collect only what is needed. No file uploads on the customer form. The form tells customers not to type detailed medical records.
- A practitioner may be assigned only if ALL are true: account active; identity verified; approved for that service (ServiceApproval not revoked); covers the booking's pin code; no required credential has expired; no overlapping assigned visit (arrival window plus travel buffer); practitioner-sharing consent is recorded for the booking.
## Security rules (apply to EVERY part, not only the security parts)
1. Default deny. Every route, server action and API handler does: authenticate -> authorize -> validate input -> act. Never rely on UI hiding or middleware alone.
2. Validate all input with strict Zod schemas on the server (reject unknown keys). Client validation is only for user experience.
3. Never trust client-sent roles, prices, user ids, statuses or consent flags. Compute them server-side.
4. Check object ownership and role scope on every read and write.
5. Secrets only in environment variables, only read through src/lib/env.ts, only on the server ("server-only"). Never commit secrets, never log them, never put them in NEXT_PUBLIC_ variables.
6. Never log passwords, tokens, mobile numbers, addresses or health-related text. Errors shown to users are generic and carry a request id.
7. Passwords: argon2id. Tokens (sessions, invitations, verification, reset): random 256-bit, only a hash is stored.
8. Return explicit response objects (DTOs). Never return raw database rows.
9. Parameterized queries only. No unsafe raw SQL.
10. Address, access instructions, concern text, existing condition, accessibility needs, communication notes and visit notes are encrypted at rest with AES-256-GCM using a key from env, with a key id to allow rotation. Pin code and locality stay readable because coverage checks need them.
11. Every state-changing request is CSRF-protected; GET requests never change state.
12. Every staff view of a customer's address or mobile number is written to the audit log.
13. Add tests for security-critical logic: auth, authorization (role x resource), status transitions, assignment guards, visibility window, guest tracking.
14. Add only well-maintained dependencies, with exact versions. Prefer fewer.
## Design rules (every page)
Mood: a calm, well-made local clinic brochure; warm, soft, human. NOT a generic startup template.
- Palette (use exactly these as Tailwind tokens; contrast was checked): cream #FAF6EF (page), paper #FFFDF9 (cards, fields), sand #EFE6D8 (alternate sections), sage100 #E3EBE1, sage600 #4D6B58 (primary button, white text), sage700 #3E5849 (links, hover, focus ring), clay600 #A85A3C (small accent and secondary button), clay700 #8F4A30 (accent text), clay100 #F4E1D6, sky100 #E1EBEE, ink #2E3732 (text), muted #596459 (secondary text), fieldBorder #76806F (inputs), error #9B2C2C on #FBE9E7, success #2F6B3F on #E3F1E3, warning #7A5200 on #FFF3D6. Never use pure white or pure black as large backgrounds or text. No dark mode in v1.
- Fonts via next/font (self-hosted at build): Lora (600) for headings, Nunito Sans for body, with a Noto Sans Devanagari fallback in the stack so Hindi can be added later. Body text 17 to 18 px, line height about 1.65, line length max about 65 characters. Many customers are older: large text, large tap targets (at least 44 px), generous spacing.
- Shape: 8 to 12 px corner radius, thin 1px borders in a darker cream (#DDD3C3) instead of heavy shadows. Alternate cream and sand sections. Left-aligned text; use asymmetric layouts instead of everything centered.
- Do NOT: use purple, indigo or blue gradients; gradient text; glassmorphism or backdrop blur; glows; floating blobs; emoji as icons or bullets; a page made only of centered rows of three "icon-in-a-circle feature cards"; carousels; scroll-jacking; counters or fake statistics; fake five-star testimonials; stock handshake or robot images; AI-generated faces; words like revolutionize, seamless, cutting-edge, unlock, empower, elevate, journey, game-changer; vague CTAs like "Get started" (the main action is always "Book a Home Visit").
- Images: no AI-generated people and no stock faces. Use a few calm, hand-made-looking SVG illustrations or simple organic shapes in the palette, and define named image slots (src/components/PhotoSlot) with alt text and a documented list in docs/PLACEHOLDERS.md so the founders can drop in real photos with consent. Icons: very few, one consistent thin line style, only where they help (phone, location, clock).
- Copy: plain, warm, specific, short sentences, Delhi NCR specific. Say what happens next and what it costs. State limits honestly.
- Motion: only subtle fades or 8 px slides under 200 ms; respect prefers-reduced-motion.
- Forms: visible labels above fields (never placeholder-as-label), helper text, plain-language inline errors, correct input types and autocomplete values (tel with inputmode numeric, postal-code), clear focus ring in sage700, errors never rely on colour alone.
- Accessibility: WCAG AA, semantic landmarks, skip link, keyboard-friendly, visible focus, alt text, sensible heading order.
- Mobile first. On mobile show a sticky bottom bar with "Book a Home Visit" and a call link.
## Working agreement for every part
- Start by stating a short plan. Then build only the current part. Do not start the next part.
- Finish by running lint, typecheck and tests, fix failures, tick the part in docs/PROGRESS.md, and list any assumptions or TODOs in docs/PROGRESS.md.
- If something is unclear or conflicts with these rules, ask me before guessing.
- Never delete or weaken a security control to make a test pass.
