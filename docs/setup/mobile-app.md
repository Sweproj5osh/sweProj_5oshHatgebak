# Run the 5osh Hatgebak app

Expo runs the React Native project in `src/apps/mobile`. From the repository root, using Node.js 24:

```bash
npm ci
npm start --workspace @5osh-hatgebak/mobile
```

Scan the terminal code with a compatible Expo Go app on the same wireless network, or press **a** with an Android emulator running. Leave the terminal open. Edit the heading in `src/apps/mobile/src/Welcome.tsx` and save to see the change on the device. Press **Ctrl+C** in the terminal to stop. A development build made before ADR-33 must be rebuilt once (`npx expo run:ios` or `npx expo run:android`), because the safe-area package is a native module; Expo Go already contains it.

Choose a role, switch to العربية and return to the picker. The switch changes both the labels and the layout direction within the running app. The app follows the phone's light or dark setting. Its look, the kit every screen builds from and the patterns the screens follow are in [the app's design kit](../architecture/app-design.md). For the committee browser shell, run `npm run web --workspace @5osh-hatgebak/mobile`. The browser opens directly to Committee. Dashboard features belong to the dashboard team.

## Connect sign-in

You can view the entry screen without a server. To sign in, the app needs the server's full HTTPS address, port included, in `EXPO_PUBLIC_API_URL` (`src/apps/mobile/src/server-address.ts`); it never reads the server's `PORT`. Expo reads the variable from `src/apps/mobile/.env`, not from the repository root: copy `src/apps/mobile/.env.example` to `.env` there (git ignores it) and set the address. An EAS cloud build (`eas build`, for example the Android build) uploads only the files git tracks, so it never sees `.env`; it takes the address from the `env` of each build profile in `src/apps/mobile/eas.json` instead. Change it there when the server's domain changes, then build again.

- The server on this computer, from the iOS simulator: start it with `npm start` at the repository root, trust its local authority in the simulator ([HTTPS](https.md), "Phones") and set `EXPO_PUBLIC_API_URL=https://localhost:3000`.
- The deployed server ([Deploy](deploy.md)): set `EXPO_PUBLIC_API_URL=https://<its domain>`. Its certificate is trusted by every phone, so nothing else is needed.

Keep one line active and the other commented out, and switch between them at any time: restart Expo after the change (`npx expo start --clear` if the old address stays). The address is built into the JavaScript bundle, so a development build only needs Expo restarted, never rebuilt. On a physical phone, localhost is the phone itself. If another project's Expo already holds port 8081, start this one on another port (`npx expo run:ios --port 8082`). A committee account also needs its password. For a live browser login, run `npm run build` at the repository root (the deployment build runs it automatically) and open the server's own HTTPS address (`https://localhost:3000/` locally or `https://<domain>/` when hosted): the server serves the committee web build and API routes on the same HTTPS origin (Architecture Decision Record 35). A separately hosted development page (`npm run web`) works across origins in prototype mode (Architecture Decision Record 34).

The sign-in response supplies the role and an opaque token. The app keeps the session in memory. Sign out or reload to discard it. The server checks every protected request.

## Present the prototype

Prototype mode (ADR-34) runs the whole system on this computer with nothing from outside: any one-time code passes (an
empty one too), the first Chair signs in without a password, and any typed text works as a parking or site code. It is
for development and presentations only; a hosted server refuses it.

1. In the repository's `.env` (beside `POSTGRES_URL`, `TOKEN_SECRET`, `TLS_CERT_PATH`, `TLS_KEY_PATH` and
   `SITE_CODE_SECRET`), add:
   ```
   PROTOTYPE_MODE=true
   BOOTSTRAP_CHAIR_PHONE=01000000001
   BOOTSTRAP_CHAIR_NAME=Prototype Chair
   ```
2. `npm run db:migrate`, then `npm start`. The server prints `First Chair: created as …` (or `already exists`) and
   `PROTOTYPE MODE (ADR-34): …`.
3. In a second terminal, `npm run seed:prototype`. Through the server, as the Chair, it creates a district, a zone and
   three downtown sites (open all day, with prices), a licensed attendant posted at Qasr El Nil St. and an inspector
   for the zone, then prints every phone, the site and zone references and the attendant's badge code. A second run
   changes nothing.
4. Start the app on the simulator with `EXPO_PUBLIC_API_URL=https://localhost:3000` (see "Connect sign-in"; the
   simulator must trust the local authority), and put the simulator next to the sites:
   `xcrun simctl location booted set 30.0494,31.2411`.

Sign in by choosing the role, typing its phone and leaving the code (and the committee's password) empty:

| Role | Phone | What to show |
|---|---|---|
| Driver | `01000000004`, or any Egyptian mobile number | **Cars**: add a plate. **Park**: **Use my location**, tap a site, type anything as the entry code, **Open the ticket**; **End parking**, type anything, **Close the ticket**; **Pay in the app**, **Show the receipt**, rate the attendant. **More**, **Check a badge**: paste the badge code the seed printed. |
| Attendant | `01000000002` | **Shift**: type anything as the site code, **Clock in**. **Cash**: the driver's car waiting with its plate, **Paid in cash**. **Deposits**: record the cash handed over. |
| Inspector | `01000000003` | **Deposits**: paste the Qasr El Nil site reference, confirm the deposit. **Priority**: paste the zone reference. **Plates**: a car reference and a site reference show the plate (one audit entry). |
| Committee | `01000000001` (the Chair) | **Sites**, **Prices** (the requests and the prices in force), **Staff** (attendants, disputes, waivers), **Reports**, **Money**, **Audit** (**Verify the chain**). |

The committee also works in a browser: `npm run web --workspace @5osh-hatgebak/mobile` opens it straight to the
committee sign-in. The browser must trust the local authority once ([HTTPS](https.md), "Browsers"); in prototype mode the
server answers the page across origins.

The simulator has no camera: every scan has a typed field beside it. A site created during the presentation needs its
opening hours (**All day, every day**) before a driver can park there.

## Add a screen

A React component is a function that returns elements. Start in `src/apps/mobile/src/features/<name>/` and build the screen from the design kit (`import { Page, Section, Button, … } from '../../ui'`), not from React Native's `Text` and `View` directly. Export your component and import it in `src/apps/mobile/src/registry.ts`. Add one entry with a unique key, a role, English and Arabic titles, a shorter tab name when the title is long, an Ionicons icon name, and the component. The shell shows that entry as a tab only in the matching signed-in mode. Components receive the current language, the session token and `focused` (true while the screen is on show; read the server when it turns true). Call the shared client for server data.

## Check the project

Run `npm run typecheck` from the repository root. Run `npm run bundle --workspace @5osh-hatgebak/mobile` for Android and `npm run bundle:web --workspace @5osh-hatgebak/mobile` for the browser export.

## Test the driver workspace

1. Run `npm ci`, then start Expo with `EXPO_PUBLIC_API_URL` set to the reachable, trusted HTTPS origin. Connect a test backend with a driver sign-in code, a seeded site, its signed parking codes and a published price. The default server stores one-time codes in a recording adapter and does not send text messages. Use a test deployment or harness that gives you the code.
2. Sign in as a driver. Under **Cars**, tap **Add a car** and save a test plate such as `ABC 123`, or an Egyptian plate from the keypad such as `ب ج د ١٢٣`, and confirm the server's normalized value appears on the drawn plate (`ABC123`, `بجد123`: Eastern Arabic digits become Western, every alef is bare; an Arabic plate draws its digits in the Eastern form).
3. Under **Park**, **Parking near you**: tap **Use my location** or enter the seeded site's coordinates. Expect numbered pins in the colour of their free-space band and a matching list with availability and the first-hour price where the server supplies them. Results refresh every 15 seconds while the Park tab is on show.
4. Under **Park**, tap **Scan the entry code** (or a site in the list, or **Type the code instead**), choose the car and tap **Open the ticket**. The stay appears under **Parked now**; tap **End parking**, scan or paste the exit code and **Close the ticket**. The fee, **Pay in the app** and **Show the receipt** follow at once; the receipt shows the plate, fee and server times. **Tickets** lists every ticket, open ones first. On a disposable test account, retry with the same inputs after a dropped connection.
5. Under **Tickets**, select the closed ticket: once it is paid, tap one of the five stars to rate the attendant (one rating per paid ticket; a second tap is refused by the server). Type what happened under **Report misconduct**, tap **Add a photo**, and **Send the report**: it lands with the committee member of the site's district, text and photo kept on the server only.
6. Under **Alerts**, expect one line when the ticket closed and one when it was paid. The server's outbox job sends them within a minute of the action (`npm start`), or at once in a test through `application.outboxDelivery.run()`.
7. Under **More**, **Check a badge**: scan the QR code of an attendant's badge or paste its text. Expect the licence state, the name and the site; a badge nobody signed answers "forged". The committee prints a badge's text from `GET /attendants/:attendantId/badge-code`.
8. Switch to Arabic and check the layout direction. In **More**, **Privacy**, use a disposable account reference if testing the confirmation and erasure flow.

The payment button uses the existing simulated payment contract. Device camera and location checks should be run on a physical phone. Without a connection every button answers "No connection. Nothing was sent; check the signal and try again." and keeps nothing on the device (task D6, ADR-09).

The whole journey is also an automated test on the server's own composition: `src/apps/shared-client/driver/driver-journey.test.ts` signs in, saves an Arabic plate, finds the street, parks, pays, reads the receipt, rates, reports with a photo, reads the alerts and checks a badge, all through the entry point. The client's own cases are in `driver-client.test.ts` beside it.

From the repository root, run `npm run demo -- 1 5` for the server-side driver journeys (the command finds or starts the database by itself; `docs/demo/DEMO.md`). The demo uses isolated test data and covers sign-in, car registration, nearby search, ticket opening and history. The automated driver client tests are in `src/apps/shared-client`.

## Test the committee dashboard and the inspector priority list

The committee's **Money check** screen (web or phone) and the inspector's **Priority list** screen are Zeyad's slice of
the team work plan. Their data layers are `src/apps/shared-client/committee/` and `src/apps/shared-client/inspector/`,
tested in process against the composed application (`committee-client.test.ts`, `inspector-client.test.ts`).

1. Sign in as a committee member or the Chair and open **Money check**. Leave the month blank for the current Cairo
   month or type `YYYY-MM`; a member leaves the district blank (their own), the Chair may name one or leave it blank for
   all. The screen reads the current month when it first opens. Expect the cash gap first, then every district with its
   totals and its sites ranked by the cash gap; tap a site for its closed tickets and deposits. The **Audit log** tab
   lists the entries the server lets this person see; **Verify the chain** asks the server whether the hash chain is
   intact.
2. Sign in as an inspector and open **Priority**. Type the zone reference and **Show the flags**: attendants away
   from their site, scans far from the site, licences about to expire, newest first. Under **Plates**, a car
   reference and a site reference show the plate; every look-up leaves one audit entry naming the inspector.
3. Switch the phone to airplane mode and tap any button: the screen says "No connection. Nothing was sent; check the
   signal and try again." and keeps nothing on the device (ADR-09).

## Test the committee's sites, prices and approvals, attendants and tickets

The committee's **Sites**, **Prices and approvals** and **Attendants and tickets** screens are Karim's slice of
the team work plan (screens 9 to 11). Their data layers are `sites-client.ts`, `approvals-client.ts` and
`attendants-client.ts` in `src/apps/shared-client/committee/`, each tested in process against the composed application;
their writes keep one request id per input until the server answers (`kept-writes.ts`, Rule H). The screens share
`src/apps/mobile/src/features/committee/screen-kit.tsx` (whole-number parsing and the site picker). They show and collect
only; the server decides (Rule A).

1. **Sites:** the zones with their sites, read when the tab first opens (a member's own district, the Chair
   everything). **New district** (the Chair), **New zone** and **New site** open their forms; tap a site to change its spaces with a reason, or to declare a closure or a free period in Cairo time (`YYYY-MM-DD HH:MM`). A new
   site's outline is typed as `latitude,longitude; …`, three corners or more.
2. **Prices and approvals:** **Requests** opens on the waiting requests; **Prices** shows a site's price history and the
   price in force now (pick the site by its street name or type its reference); **Send the request** for new prices
   (whole pounds, with a reason; the Chair's own request is approved and in force at once); the requests by state,
   where the Chair taps **Approve** (the price applies at that moment) or **Reject** with a reason, and a member sees
   their own requests and the Chair's reasons.
3. **Attendants and tickets:** **Disputes** opens on the waiting disputes; **Show the attendants** (names are a logged read) with their site and licence state, and a
   request to suspend, revoke or reinstate with a reason; the licences about to expire in a district; **Waive it** for an
   unpaid or disputed ticket with a reason; the drivers' disputes, decided by **Waive** or **Uphold** with a reason; and,
   for the Chair, the members who waived more than 7 tickets in a month, with every reason (ADR-30).

Signing in to a server running on a laptop needs the one-time code, which a local server does not show yet (an open
team question); until then the screens are checked by the client tests and `npm run typecheck`.

## Test the committee's complaints and reports

The committee's **Complaints and reports** screen (the **Reports** tab on a phone) is Marcelino's slice of the team work plan (ADR-32). Its data layer is
`src/apps/shared-client/committee/reports-client.ts`, tested in process against the composed application
(`reports-client.test.ts`); the server side is tested in `src/server/modules/messages-and-complaints/staff-side.test.ts`.

1. **Complaints**: **Waiting** lists the cases the reader handles, was given or filed, oldest first: staff complaints
   and drivers' misconduct reports. A member gives a case to an inspector or a member of its place (**Assign**), passes
   it to the Chair with a reason, or decides it (**Uphold** or **Dismiss**, with a reason). **Decided** lists the closed
   ones. A member cannot decide a complaint filed by a member: it goes to the Chair.
2. **Reports of a place**: type a site, a zone or a district. **Road blocks** lists the reports; a confirmed one is
   cleared here with a reason. **Inspection reports** and **Mismatch reports** list the inspectors' reports.
   **Show refused scans** gives one Cairo day (today when blank): per site, the driver scans the server refused, by
   refusal.
3. **Most chosen sites**: a member types their district; the Chair may leave it blank for every site.
   The month is `YYYY-MM` (this month when blank). Visits are the tickets closed in that Cairo month.
4. **Attendant rating**: the mean of the drivers' stars over the attendant's shifts, or "No ratings yet".

### Preview the driver screens in Expo Go

Start Expo without a server address, or with the server stopped, choose **Driver**, tap **Send code**, then leave the code blank and tap **Sign in**. When the phone step reached the server, an empty code goes to the server instead (prototype mode accepts it, ADR-34). The development build shows the driver screens with empty lists and no authenticated session, under a banner that says so. The preview cannot read or write server data: every action is refused. A development build also moves past the phone step when the server cannot be reached (for example when the simulator does not trust the local certificate), so a real sign-in needs a trusted server.

## Test the attendant and inspector workspaces

The attendant, inspector and staff-report screens (`src/apps/mobile/src/features/attendant`, `inspector` and `staff`)
talk to the server through the staff client in `src/apps/shared-client/staff`. Their server contracts are on main,
the staff reports included (ADR-32).

1. Start the HTTPS server with a seeded district, zone and site, an attendant assigned and licensed at the site, and an
   inspector posted to the site's zone (the licensing module's tests show the calls). Sign in as the attendant.
2. **Shift**: **Scan the site code** or paste it, then **Clock in**. The screen shows the site the server bound
   the session to and the cash due today, both from the server. **Clock out** needs the site's exit code.
3. **Cash**: open a ticket and close it as a driver on another phone, or with the demo scripts. The closed,
   unpaid ticket appears under **Waiting to pay cash** with its plate; tap **Paid in cash** once. The ticket leaves the
   list and the cash due on **Shift** grows by its fee. A second tap on the same ticket is refused by the server.
4. **Assist**: type a plate and tap **Find the car**, scan the entry code, **Open assisted ticket**; later paste
   the ticket reference, scan the exit code, **Close assisted ticket**. The fee shown is the server's.
5. **Deposits**: type the whole-pound amount handed over and tap **Record deposit**. Tap a deposit under **My deposits**
   to show the receipt number and text the server issued.
6. Sign in as the inspector. Under **Deposits**, type the site reference and **Show deposits**; confirm one in a
   tap, reject another with a reason. An inspector of another zone is refused by the server.
7. Airplane mode after any tap: the screen says the connection was lost and nothing was saved on the phone; the retry
   carries the same request id, so the server changes once.
8. **Reports** (attendant or inspector): **Complaint** about a person below you (an inspector about an attendant of
   their zone; an attendant is answered "cannot complain upward", having nobody below). **Inspection report** for a
   site of your zone. **Road block**: type the site and what blocks the road, **Report the road block**; **Show
   road-block reports** for the site, or for a zone as an inspector; tap a report to use its reference. As another
   inspector of the zone, **Confirm the block**: the site now refuses new tickets ("site closed") while parked cars still
   leave; **The road is open again** clears it with a reason. The reporter cannot confirm their own report.
   **Mismatch** (inspector): a car with no ticket (its plate) or a ticket with no car (its reference); the server answers
   "the car has an open ticket here" or "not an open ticket at this site" when nothing is wrong.

From the repository root, with `POSTGRES_URL` set, `npm test` runs the same flows in process
(`src/apps/shared-client/staff/staff-client.test.ts`).
