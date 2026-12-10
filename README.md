# Cadet mess dinner planner

Private seating data in Supabase; a dependency-free frontend suitable for GitHub Pages. No cadet names, notes or invitation tokens belong in the repository or static build. `private/` contains the local draft transcription and is ignored by Git.

Live site: https://jackpenny25.github.io/Cadet-Mess-Dinner/

Source: https://github.com/Jackpenny25/Cadet-Mess-Dinner

## Run and publish

Use Node 24. Run `npm test`, `npm run build`, and `npm start`. The preview is at http://127.0.0.1:4173. The static build is in `dist/`.

Create a new GitHub repository, push the source on `main`, and select **GitHub Actions** under Settings → Pages. The included workflow runs the seating tests, builds the frontend, and publishes only `dist/`. The public configuration key in `src/config.js` grants no direct table access.

## Organiser access

The approved owner email is stored only in the private database settings. Request an email sign-in link, then copy the original email button link into the verification field. The app exchanges its token directly with Supabase; this also works before a custom Auth redirect URL is configured. A template containing a numerical code can use that code instead. Only a verified email matching the owner setting with a current Auth session can manage the dinner.

Before relying on the site, verify the actual owner email delivery and sign-in from the final hosted URL. Owner email delivery and sign-in still need the owner to complete verification. Hosted demo editing, ranks/flights, automatic placement acceptance and generated two-sided card content were checked in the browser.

## Seating and review

- Six outer head-table seats face down three prongs. Each prong has seats on both sides and an optional serving-end position in the initial layout. Use Table layout to change counts; paint seats to change the required area. The supplied drawing is represented rotated through 90 degrees.
- Add or import guests, edit rank/flight/required area and dietary notes, and select names to keep apart. Separation applies symmetrically, with opposite seats included unless disabled.
- Drag guests onto empty places or occupied places to swap. The keyboard-friendly alternative is Select to place, then an empty seat.
- Auto place proposes a complete arrangement. Suggestions propose an improving swap or move. Both require acceptance and then Save changes. Impossible rules remain visible; optimisation does not guarantee a global optimum.
- Create one individual link per reviewer. The first person to enter their name consumes it and starts the server-timed session. Send these separately. These are bearer links, so whoever first receives one can claim it. Names are self-declared and then fixed for that session.
- Reviewers can read the saved plan and append attributed notes. They cannot move guests, edit guest requirements, save plans or create links. Access checks happen on every API request. A revoked or expired session is denied. The screen refreshes every 20 seconds and clears at expiry.
- Use Print seating plan for a public display without dietary or private note details. Print name cards creates six 95 × 90 mm folding cards per A4 portrait sheet, ordered by table and seat number, with two faces per card. Use actual size/100%, no browser headers or footers; cut on outer borders and fold on the centre guide. Both print outputs need browser and physical print verification before event use.

## Data and security

The dedicated London Supabase project contains private tables with RLS and no direct client grants. An invoker API wrapper delegates to a private, narrowly scoped definer function. Owner access requires confirmed email and an active Supabase session. Reviewer links and sessions use high-entropy random secrets stored as SHA-256 hashes; plaintext invitation secrets are returned only when created. Atomic claiming prevents two browsers consuming the same link. Saves use optimistic version checks. All displayed names and notes are escaped.

The security advisor returned only informational notices for RLS tables with no policies. This is intentional: clients have no table privileges, and all access goes through the permission-checked API. See https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy.

The SQL files define the schema and repeatable transaction-rolled-back security tests. Apply `schema.sql` only to a fresh dedicated project; it is not a repeatable deployment script. Provision owner settings and initial plan separately without committing personal data.

## Verification status

Nine Node tests pass: layout, adjacency, warnings, swaps, unseated guests, feasible optimisation, infeasible capacity, recommendations and CSV validation. Live SQL tests passed for link replay, reviewer write denial, pinned note authorship, expired/revoked sessions, owner access, stale saves and missing Auth sessions. An anonymous network request was rejected by the public API. Build and JavaScript syntax checks passed.

GitHub Pages deployment succeeded and the styled hosted demo was verified. Still pending: real owner email sign-in, reviewer browser end-to-end checks, phone drag/tap behaviour, and visual/physical A4 print checks. A live reviewer test invitation was blocked by automatic approval review because it grants bearer access to the private roster; no live test invitation was created. The coloured rank sheet was not received. The 61 paid names are a draft and all ranks are explicitly unconfirmed.

