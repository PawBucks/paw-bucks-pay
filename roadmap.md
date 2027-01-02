- [x] Add merchant customer detail drawer and private multi-pet records with health, vaccination and grooming fields; schema applied and app checks passed.
- [x] Verify customer matching and vaccination rules (8 tests), owner-only policies and rejection of non-business access.
- [ ] Verify saving, editing, searching and removing pet records through a business account — requesting user's testing account is a pet owner, so business-page access is unavailable.
- [x] Add customer-selected tips to guest and signed-in POS QR checkout; save confirmed totals; 28 financial/receipt tests passed and guest controls checked at desktop/mobile sizes.
- [ ] Verify a new POS QR purchase with a customer tip through card payment and both receipt inboxes — no awaiting real sale is available; no live charge was made.
- [x] Share itemized POS receipts across merchant and customer delivery.
- [x] Connect cash/outside-card, Tap to Pay, and QR payment receipt delivery.
- [x] Deploy and verify receipt rules and failure handling (9 tests passed; unauthorized requests rejected; application checks passed).
- [ ] Verify real inbox delivery after a completed POS purchase — requires a real sale and customer email; native Tap to Pay must supply email to confirm-terminal-payment.
- [x] Add shared merchant/vet holiday closures, multiple special-hour windows and annual repeat.
- [x] Enforce holiday rules in service-booking slots and database creation/rescheduling; six rule tests passed.
- [ ] Verify saved holiday settings through a business account — current testing session is a pet owner.
- [x] Build pet social feed with media, pet tags, profiles and engagement.
- [x] Add report, block, delete and an administrator moderation queue.
- [x] Expand LA guide with rules, amenities, freshness and community photos/tips; official access facts verified for four places, others explicitly unverified.
- [x] Verify signed-in publishing, photo display, reactions, comments, tips, deletion, block checks and denied unauthorized moderation; 16 tests passed.
- [ ] Verify report review/removal through an administrator account — current test session is a pet owner.- [x] Care Loop phase 1: Discover/Connect menu order and care-action logging (views, saves, calls, directions on business pages).
- [x] Care Loop phases 2-4: guide directions/website tracking, business "Pet parent interest" summary, admin retention and conversion panel (3 tests).

- [x] Priority 1: 4-tab menu (Feed, Discover, Care, Wallet), Care Hub page, place/business tagging on community posts with tap-through cards.
- [ ] Verify publishing a tagged post end-to-end (not posted during check to avoid public test content).
- [x] Priority 2: Discover tabs (Care providers, Places, Events), event interest/directions tracking, bookings, completed visits, inquiries and PetFest RSVPs recorded by the database.
- [ ] Verify a real booking/message produces a recorded outcome (no live booking made).
- [x] Priority 3: free business listing tools — profile completeness checklist, business updates (shown on profile and community feed), interest-to-visit funnel; 3 tests.
- [ ] Verify posting an update through a business account (test session is a pet owner).
- [x] Replace merchant/vet deletion with admin disable/restore; apply public-view, marketplace, service and offer filtering while preserving records.
- [x] Verify disable/restore calls and error propagation (4 tests); confirm non-admin denial in signed-in app and live public-view predicates.
- [ ] Verify successful disable/restore and historical-record readback through an administrator account — requesting user's testing account has only the user role.
- [x] Build unified public Pet Pro directory with existing providers, search/category/network filters, map and listing claims.
- [x] Build admin public-web research, reviewed CSV import, visibility controls, claim review and CSV export; deploy search and public map token functions.
- [x] Verify public/signed-in directory browsing, search, phone layout and denial of non-admin research; check Firecrawl credentials.
- [ ] Verify admin ingestion and claim approval end-to-end — requesting user's testing account has only the user role; no external listings published without source-rights confirmation.
- [x] Restore business-update visibility in the pet-owner feed and profile cards; signed-in browser verified existing update, sidebar, profile, comments opening and engagement reads. Six Community tests passed; no settled records changed.

- [x] Shorten first-run pet setup to name, type and care need; skip the quiz; land on matching local pros in Discover.
- [x] Verify a brand-new signup end to end: guest scan, sign-up, emailed confirmation link, scanned pet saved; test accounts removed through Settings.
- [x] Re-anchor the landing page around account-free local pet-care search with service shortcuts, live results and full Discover handoff; two tests and desktop/phone browser checks passed.

- [x] Guided food and treats search on Discover: quick questions pre-filled from the pet's profile, then AI picks limited to what the platform lists; 4 tests and a signed-in phone check passed.
- [x] Guided search extended to supplements, toys and services (grooming, walking and hikes, boarding and daycare, training).
- [x] Add guided questions and AI recommendations to landing-page search for guests and signed-in owners; real guest phone check and 92 tests passed.
- [ ] Product picks need products: the store has no active items, so picks are currently local shops only.

- [x] Pet Pro research at scale: several areas and categories per run (12 searches max), directory sites filtered out, website lookups for address, phone, booking and social links, and those links on directory and search cards; 12 tests, a live Santa Monica search and a phone-screen check passed.
- [ ] Verify a full admin run (search, look up, publish) — requesting user's testing account has only the user role; no listings were published.
- [x] Add Google Places as a metered second Pet Pro discovery source with attribution, no results cache, bounded admin searches and own-website confirmation before publishing; credential check and 10 focused tests passed.
- [ ] Verify a full Google-to-directory admin run — requesting user's testing account has only the user role; no external listings published.
- [x] Google Maps candidates publish directly (place reference kept, duplicates skipped, map pins added); every public listing has its own page with a claim prompt; approving a claim sets up the business account in one step. 107 tests passed.
- [ ] Verify a real Google publish and a real claim approval — requesting user's testing account has only the user role, so neither was run against live data.
- [x] Email admin on Pet Pro profile claim submissions across web/mobile; trigger applied, handler deployed, seven email-rule tests passed, live unauthorized/invalid requests rejected.
- [ ] Verify real claim email delivery to admin@pawbucks.app — no pending claim exists; requires a real profile claim submission.
- [x] Claim review in the Admin Dashboard: claim email opens Public Pet Pros directly, pending requests listed first, pending count in the menu and an Overview alert; 119 tests passed.
- [ ] Verify the claim review screens with a real administrator sign-in and a real pending claim — testing account has only the user role.
- [x] Public Listings beyond 1,000: directory and admin list search and page in the database with the real total, duplicate checks and export cover every listing; 125 tests and a live guest directory check passed.
- [ ] Verify the admin listing pages, a publish and an export with a real administrator sign-in — testing account has only the user role.
- [ ] Map view shows only the listings loaded so far; loading pins by visible map area is not built.

- [x] Update Privacy Policy address, Last Updated date and 30-day deletion commitment; make existing account deletion available inside Settings.
- [x] Verify policy date, address and deletion timeline in the running app; signed-in Settings confirmation opens and cancels safely; deletion success/failure tests passed. No real account was deleted.

- [x] Pure Social Pack look: pet row, photo-overlay post cards, floating menu bar, full-photo pet profile at /pets/:id; phone-size browser check passed.
- [x] Pet following: Follow button, follower and following counts on pet profiles, Following feed.
- [ ] Verify a real follow between two accounts and a real photo post — no pet-tagged or photo moments exist yet; checked with sample data only.

- [x] Pet photo scan: public /scan page and scanner in Add Your Pet; breed/size/coat/care estimate, unusable-photo guidance, scan limits; 16 rule tests; checked as guest and signed in.
- [x] Verify a brand-new member's full path (scan as guest, sign up, confirm email, save the pet): passed with throwaway accounts; fixes added for the confirm-email step, Settings without a pet and pet photos on deletion.

- [x] Upgrade Discover Places with URL-backed search, category/amenity/leash filters, icon amenity badges, nearest sorting and a synchronized Mapbox list/map view with verified pins.
- [x] Verify Places search, filters, real pin selection, directions, location handling and desktop/phone layouts; 155 tests passed and all 16 places have amenities, with 11 exact map locations.

- [x] Add private Places suggestions and an administrator approval/rejection queue, linked from the Admin Dashboard.
- [x] Verify live private submission, member-only access, denied self-approval/status tampering and desktop/phone form; 161 tests pass including approval/rejection UI actions.
- [ ] Verify approval and publication through a real administrator sign-in — the available testing session is a pet parent; no test place was published.

- [x] Update Privacy Policy for photo scans and guided recommendations, Community and pet follows, expanded Places/location use, private place suggestions, and business claims; desktop/phone disclosure checks and compilation passed.
- [x] Fix merchant onboarding's blocked account-type update without changing protected-column permissions; 10 regression tests and browser flow with simulated writes passed, deployed handler denies conversion without an owned business.
- [ ] Verify a real new merchant business save and account conversion end to end — available session belongs to a pet parent; its account was not converted.
- [x] Include and browser-check the queued Privacy Policy Last Updated correction to December 21, 2026.

- [x] Expand Events with dates, categories and organizer links; 22 real upcoming occurrences loaded and confirmed by database count.
- [x] Add private event submissions and verified-admin edit/approve/reject queue; atomic publication and private owner/admin access.
- [x] Test event validation and edited review actions; 177 tests passed; live search, paging, private submission, denied self-publication and desktop/phone layouts checked; test submissions removed.
- [ ] Verify successful event approval/publication through an administrator account — current testing session is a pet parent; no test event published.

- [x] Rework home and Discover search cards so full names, descriptions, prices and actions fit within their borders; 320/393/768/1280px home and 393/1280px Discover browser checks with sample recommendations passed; three existing search tests passed.

- [x] Keep date-only Care visits on their exact calendar day in the full timeline, Home preview, and story detail; 13 date regression tests passed in Eastern and Pacific time.
- [x] Preserve printed visit/service dates in paperwork scans; reject invalid dates and require a date before saving instead of silently using today. Scanner deployed and Deno typecheck passed.
- [x] Browser-check a real synthetic-document scan (12/23/26 versus print date 12/24/26), then simulated correction/save and all timeline displays in Eastern/Pacific time; no live medical rows or files created.
- [x] Restore public pet photos, names, breed and age through a field-limited lookup with symmetric block/ban checks; private records unchanged.
- [x] Verify a real other-owner photo and facts on desktop/phone, own-profile editing, field allowlist, denied full-record and signed-out reads; 198 tests passed including simulated denied-profile and failed-media handling. No real block or medical records changed.

- [x] Add private multi-quote requests from landing and Discover search, with up to three eligible business recipients.
- [x] Add business replies, pet-parent comparison/selection, and in-app notifications.
- [x] Verify quote permissions, validation and persistence using rolled-back server checks; phone/desktop flows checked with simulated delivery; all 218 tests pass.
- [ ] Verify the business inbox through a real merchant sign-in — available preview session is a pet parent; replies were checked with component tests and server identity fixtures.

- [x] Add city, neighborhood and dog breed pages with search-engine-readable versions, sitemap entries and internal links; 122 pages built from live listings, checked at 320/393/1280px.
- [ ] Confirm Google indexes the new pages — waits on publishing the app.

- [x] Add owner-managed private Care Cards and explicit revocable sharing with connected Pet Pros.
- [x] Expand completed-booking reports across services, private photos and intentional Community sharing; non-grooming bookings can select a pet.
- [x] Verify owner/recipient/stranger RLS, symmetric blocks, revocation, completed-visit rules and notification idempotency with rolled-back fixtures; phone/desktop sharing flows checked with simulated requests.
- [ ] Verify a real business-to-pet-parent photo delivery — available sign-in is a pet parent and there are no saved reports; no real booking, notification or Community test post was created.

- [x] Paid Business Updates: 1 free per 30 days from approval, $10 promoted post, $50/month unlimited with renewal and cancel, Promoted styling; allowance rules checked with rolled-back records, screens checked with simulated purchases.
- [ ] Verify a real card purchase and first 30-day renewal of Business Updates — needs a live card payment from a business account.
- [x] Merchant campaigns use fixed message templates with listed options; the server writes the text and rejects anything else.
- [ ] Vets can create their own care shares and mark consents signed, which opens pet records — found during the security fixes, waiting on the owner's go-ahead.
- [x] Shared account members and owners can tag each other’s pets in Community posts; server rules checked with rolled-back records.
- [x] Shared account invitations: matched by confirmed email so people invited before signup can join; declining works; the sharing card is back on Profile.
- [ ] Verify a real shared account invitation end to end (email, signup, accept) — needs a second person with their own inbox.

- [x] Search phase 1: best match / closest / lowest price order, distance limit, shared location, starting prices and next openings; rules checked with rolled-back records, screens checked on phone and desktop.
- [x] Search phase 2: public listings' websites are read in the background (services, products, listed prices, hours, booking links), re-read every 30 days; rules checked with rolled-back records, search and listing pages checked on phone and desktop.
- [ ] Look at the Website reading progress in the admin Pet Pros screen — needs an administrator's two-step sign-in.
- [ ] Search phase 3: on-demand nearby website check for uncommon products and services — phase 2 is done; waits on the owner's go-ahead.

- [x] Taken times are hidden from every customer and refused by the server, for new bookings and reschedules; rules checked with rolled-back records, screens checked at phone size with simulated bookings.
- [x] Business time zones follow the address (all 11 businesses now Pacific); reminders, no-show checks and booking emails use the business's time zone.
- [ ] Verify a real reminder and booking email end to end — waits for the first real booking.

- [x] Cat breed guides: 50 pages with sourced facts and grooming estimates from local cat prices, linked separately from Dog breeds, in the sitemap and built for search engines.
- [x] Species-aware search: explicit cat/dog wording boosts matching business and website evidence without hiding neutral listings; pet-sitter searches favor real sitting services. SQL fixtures, 279 app tests and desktop/phone checks passed.

- [x] Pet owner desktop: owner-only sidebar and top search/notifications bar; photo-forward Home, wider Community, multi-panel Care and Wallet, and listings/map Discover. Mobile and business presentation unchanged.
- [x] Verify owner desktop navigation, collapsed/expanded sidebar, compose dialog, search handoff, 1024/1123/1280/1440px and 390px phone restoration with isolated sample responses; merchant Community and guest Discover retain legacy layouts. All 308 tests pass; real signed-in live data and map loading were not exercised.

- [x] Extend owner desktop presentation to consumer profiles, storefronts, booking, guides and secondary pages; mobile and merchant accounts remain outside the redesign.
- [x] Expanded route tests (335 tests passed) and isolated browser checks for business/listing profiles, booking, storefronts, guides, legal pages, scan and bookings; owner navigation, phone restoration and merchant/vet/brand/admin isolation passed. Live account data and every individual page were not exercised.

- [x] Add still-photo attachments to Business Updates and combine visible business/Community photos with customer review photos on the profile.
- [x] Verify photo upload failure handling, gallery navigation and visibility: 344 tests passed, rolled-back ownership/block/moderation checks passed, real existing photos loaded on desktop/phone.
- [ ] Verify a new attached-photo Business Update from a real business account — available sign-in is a pet owner; upload and publication were checked with mocks and rolled-back server records.

- [x] Remove profile Latest updates and combine business photos/videos and review photos in Photos/Videos; real existing video playback and photo navigation verified on desktop/phone, guest permissions unchanged, 345 tests passed.

- [x] Guest desktop layout on public pet-parent pages with public sidebar links and Sign in; 13 public pages checked signed out on desktop, phone, landing and signed-in owner views unchanged, 369 tests passed.
