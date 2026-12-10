# Cadet Mess Dinner Planner

> **Access notice:** This repository is the private operational planning system for an authorised cadet mess dinner. It is provided for reference only and is not intended to be reused, adapted, redeployed, or treated as a general-purpose product.

**Live service:** https://jackpenny25.github.io/Cadet-Mess-Dinner/

The application is a dependency-free, static organiser interface hosted by GitHub Pages. Sensitive seating and access data are held in a separately configured Supabase project. The public source repository and deployed static build do not contain cadet rosters, passwords, access codes, permanent-link secrets, or other private operational records.

Local storage is used only for presentation preferences, draft selection data, and temporary in-browser state. It is not an authentication or data-protection mechanism. Anyone using or testing the service must rely on the server-side access controls described below.

## Purpose and scope

This project provides a controlled environment for:

- arranging a formal head-table and guest seating plan;
- recording meal or seating information required by the organiser;
- sharing a read-only review link or a limited-duration reviewer code with authorised reviewers;
- printing seating plans and folding name cards for event use; and
- restricting editing to the designated organiser.

The repository is not a public template or a reusable event-management platform. Data structures, terminology, seating conventions, visual treatment, and operational assumptions are specific to the event for which this system was built.

## Access model

### Organiser access

The organiser signs in with a username and password. Passwords are stored only as bcrypt hashes. A successful sign-in creates a randomly generated owner session lasting 12 hours.

Only an authenticated organiser session may:

- add, edit, or remove guests;
- move or swap seats;
- save seating plans;
- manage protected event information;
- create or revoke reviewer access; and
- perform organiser-only administrative actions.

Organiser credentials and Supabase configuration are provisioned outside the public source repository. Public files must not contain production credentials or secrets.

### Timed reviewer access

The organiser may create a single-use reviewer code and select an access duration between 1 minute and 7 days. A reviewer enters a display name and the code to establish an authorised timed session.

The access period begins when code entry succeeds. Refreshing the browser does not restart or extend the timer. After expiration, the session is no longer authorised for reviewer use.

Timed reviewer codes are:

- created and assigned by the organiser;
- one-time use;
- stored only as SHA-256 hashes;
- subject to server-side attempt limits; and
- invalid after successful use and expiry.

### Permanent reviewer links

Permanent reviewer links do not have an application-defined expiry. A visitor follows the link, enters a display name, and may then view the plan and add comments permitted by the application.

Anyone who possesses a permanent link may use it until the organiser revokes it. Revocation is intended to take immediate effect and invalidate the link for further use.

Permanent reviewer access is not proof of identity or a form of verified authentication. Names are self-declared and pinned to reviewer sessions for comment attribution only.

### Anti-abuse controls

The owner sign-in endpoint and timed-code endpoint apply server-side failed-attempt limits. These controls help reduce brute-force and replay attempts but do not replace responsible access handling.

Session tokens and reviewer codes must remain confidential. If access is shared, compromised, or no longer required, the organiser should revoke it promptly and rotate credentials where appropriate.

## Seating configuration

The table layout is based on a trident-shaped head table:

- six outer head-table seats;
- three projecting prongs;
- adjustable guest counts on both sides; and
- optional end seats.

A guest may be moved or swapped by dragging. The Select tool can place the selected guest into an empty seat.

### Colour conventions

Flight colours are represented by small identification bars:

| Flight | Colour |
|---|---|
| 1 | Blue |
| 2 | Purple |
| 3 | Green |
| 4 | Orange |

Rank text follows the supplied presentation key:

| Rank | Colour |
|---|---|
| Cdt | Black |
| Cpl | Blue |
| Sgt | Green |
| FS | Red |

The paid-attendance draft contains 61 guest records with flight and rank information. The private dataset and individual roster details are not included in this repository.

## Printing

The printed seating plan excludes dietary requirements and private organiser notes.

Name cards can be printed as two-sided folding cards. The print format uses six 95 × 90 mm cards per A4 portrait sheet, arranged in table and seat order. Print with actual-size/scaled-to-100% settings and verify the print preview before producing the final set.

## Security boundaries

The public build is a client application and must not be relied upon as a secure data boundary. Security is enforced through the server-side application and database configuration.

Expected safeguards include:

- bcrypt password hashing for organiser credentials;
- SHA-256 hashing for bearer-style access tokens and reviewer codes;
- random owner and reviewer session identifiers;
- short-lived or revocable access sessions;
- row-level security (RLS) on private tables;
- no direct client grants to private tables; and
- a public invoker wrapper that delegates to a private, permission-checked function.

Database permissions, secrets, credentials, and private operational configuration are intentionally excluded from the public repository. Operators must provision their own isolated environment and must not expose service-role credentials in browser code or static builds.

## Development and deployment

This project is developed with Node 24.

```bash
npm test
npm run build
npm start
```

The local preview is available at http://127.0.0.1:4173.

The included GitHub Actions workflow tests and builds the application and publishes only `dist/`. The source repository does not require third-party runtime dependencies for the frontend.

### Database setup

- `schema.sql` contains the original database bootstrap.
- `access-codes.sql` upgrades the database to the current access model.

The database must be configured separately. Owner credentials, access secrets, and other private settings must never be committed to the public source or static deployment.

All private tables use RLS and do not provide direct client grants. The public database wrapper is restricted to the required invoker interface and delegates operations to private permission-checked functions.

## Verification

Current verification covers:

- nine automated seating tests;
- transaction-rolled-back live database checks for organiser sign-in;
- stale-save rejection;
- reviewer-code replay prevention;
- reviewer write denial;
- fixed comment authorship;
- timed-access expiry;
- permanent-link revocation; and
- server-side authentication and permission boundaries.

Test results do not exempt operators from reviewing configuration, access permissions, deployed policies, and private data handling before use.

## Reuse and replication

This repository is intended for authorised operational use only. Do not copy it as a template, publish the application with this project’s terminology or data, reuse existing access endpoints or credentials, or attempt to infer private information from the public build.

Anyone seeking to create an event-planning system should build a separate, properly designed and licensed solution with independently managed credentials and data. No responsibility is accepted for deployments created by adapting this repository without the organiser’s permission.

## Reporting concerns

Security or privacy concerns should be reported privately to the repository owner. Do not publish access tokens, reviewer codes, credentials, roster information, or private seating details in an issue or pull request.
