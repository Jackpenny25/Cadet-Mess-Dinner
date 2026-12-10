# Cadet mess dinner planner

Live: https://jackpenny25.github.io/Cadet-Mess-Dinner/

Private seating data in Supabase; dependency-free frontend on GitHub Pages. The public repository and static build contain no cadet roster, passwords, access codes, or permanent-link secrets. Local roster drafts remain in ignored private/.

## Access

The organiser signs in with a username and password. The server stores a bcrypt password hash and issues a random 12-hour owner session. Only the organiser can edit guests, move seats, save plans or manage access. No email sign-in is used.

Manage access lets the organiser choose a single-use reviewer code and a duration from 1 minute to 7 days. The reviewer enters a name and the code; the timer starts at successful entry. Refreshing the same tab preserves remaining time. Re-entering a used code cannot create another session. Separate codes are needed for separate reviewers.

Permanent reviewer links have no application expiry and can be reused. Visitors enter a name, then can view and comment. Anyone holding a link can use it until the organiser revokes it. Revocation immediately blocks future API requests for every session created through that link. The organiser can create new links from Manage access; plaintext link secrets are displayed only at creation, so save them then. Service availability still depends on GitHub Pages and Supabase.

Names are self-declared, then pinned to sessions for comment attribution. This does not verify a person's identity. Timed-code and owner login endpoints have server-side attempt limits: five failed attempts cause a 15-minute lockout for that login type. A short owner password remains weaker than a longer password despite hashing and rate limiting.

## Seating and colours

The trident has six outer head-table seats facing three prongs, with adjustable counts on both sides and optional end seats. Drag guests to move or swap, or use Select to place for an empty seat. Paint seat areas, set each guest's required area, and choose separation rules. Auto place and suggested improvements require acceptance; save commits the result. Infeasible constraints remain visible.

Flight colours use small bars: 1 blue, 2 purple, 3 green, 4 orange. Rank text follows the supplied key: Cdt black, Cpl blue, Sgt green, FS red. The paid-attendance draft contains 61 guests with flights recorded. Ranks remain unconfirmed because the coloured rank sheet has not been supplied. Edit them in guest details once checked.

Print seating plan omits dietary and private note details. Print name cards produces two-sided folding cards, six 95 x 90 mm cards per A4 portrait sheet, in table and seat order. Print at actual size with browser headers/footers off; cut outer borders and fold the centre guide. Physical print checks remain necessary.

## Development and deployment

Use Node 24: npm test, npm run build, npm start. Preview: http://127.0.0.1:4173. The included GitHub Actions workflow tests, builds and publishes only dist/. No dependency installation is required.

Database upgrade history: schema.sql is the original bootstrap; access-codes.sql upgrades it to the current access model. Provision owner credentials separately in private settings, never in public source. The live database already has both changes. Do not rerun either setup script against the configured project. Current permission tests are code-access-tests.sql and roll back all fixtures. Earlier security-tests.sql and owner-tests.sql describe the superseded access model and should not be run after the upgrade.

All private tables have RLS and no direct client grants. The public invoker wrapper delegates to a private permission-checked function. Access tokens and reviewer codes are stored as SHA-256 hashes, with the owner password bcrypt-hashed. Saves use optimistic version checks; displayed user text is escaped. Session storage is namespaced to this app. The advisor's no-policy notices are intentional for these private, no-grant tables: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy. Supabase Auth's leaked-password setting does not apply to this custom username/code model.

## Verification

Nine seating tests pass. Transaction-rolled-back live database checks pass for owner sign-in, stale-save rejection, code replay prevention, reviewer write denial, fixed note authorship, timed expiry, permanent-session behaviour, revocation, logout, attempt limits and direct-table denial. Hosted browser checks for the new access flow are recorded in the delivery chat. Cadet rank assignment awaits the coloured sheet.
