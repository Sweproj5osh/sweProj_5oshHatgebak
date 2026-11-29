# Run the 5osh Hatgebak app

Expo runs the React Native project in `src/apps/mobile`. From the repository root, using Node.js 24:

```bash
npm ci
npm start --workspace @5osh-hatgebak/mobile
```

Scan the terminal code with a compatible Expo Go app on the same wireless network, or press **a** with an Android emulator running. Leave the terminal open. Edit the heading in `src/apps/mobile/src/App.tsx` and save to see the change on the device. Press **Ctrl+C** in the terminal to stop.

Choose a role, switch to العربية and return to the picker. The switch changes both the labels and the layout direction within the running app. For the committee browser shell, run `npm run web --workspace @5osh-hatgebak/mobile`. The browser opens directly to Committee. Dashboard features belong to the dashboard team.

## Connect sign-in

You can view the entry screen without a server. To sign in, start the [HTTPS server](https.md), trust its certificate on the device and set `EXPO_PUBLIC_API_URL` to its reachable HTTPS origin before starting Expo. On a physical phone, localhost is the phone itself. Restart Expo after changing the address. A committee account also needs its password. For a live browser login, serve the browser build and the server routes behind the same HTTPS origin. A separately hosted development page needs an explicitly permitted cross-origin connection.

The sign-in response supplies the role and an opaque token. The app keeps the session in memory. Sign out or reload to discard it. The server checks every protected request.

## Add a screen

A React component is a function that returns elements such as React Native's `Text` and `View`. Start in `src/apps/mobile/src/features/<name>/`. Export your component and import it in `src/apps/mobile/src/registry.ts`. Add one entry with a unique key, a role, English and Arabic titles, and the component. The shell lists that entry only in the matching signed-in mode. Components receive the current language and session token. Call the shared client for server data.

## Check the project

Run `npm run typecheck` from the repository root. Run `npm run bundle --workspace @5osh-hatgebak/mobile` for Android and `npm run bundle:web --workspace @5osh-hatgebak/mobile` for the browser export.

## Test the driver workspace

1. Run `npm ci`, then start Expo with `EXPO_PUBLIC_API_URL` set to the reachable, trusted HTTPS origin. Connect a test backend with a driver sign-in code, a seeded site, its signed parking codes and a published price. The default server stores one-time codes in a recording adapter and does not send text messages. Use a test deployment or harness that gives you the code.
2. Sign in as a driver. Under **Saved cars**, save a test plate such as `ABC 123` and confirm the server's normalized value appears. The current plate contract accepts Latin letters and digits.
3. Under **Nearby parking**, grant foreground location or enter the seeded site's coordinates. Expect numbered pins and a matching list with availability and price where the server supplies them. Results refresh every 15 seconds while the screen is open.
4. Choose a site and saved car under **Tickets**. Scan its entry code or paste the signed text, then open the ticket. Select the open ticket, enter the exit code and close it. Check that history shows the closed ticket and that its receipt shows the plate, fee and server times. On a disposable test account, retry with the same inputs after a dropped connection.
5. Switch to Arabic and check the layout direction. In **Privacy**, use a disposable account reference if testing the confirmation and erasure flow.

The payment button uses the existing simulated payment contract and requires the payment route to be composed. The driver's attendant badge, reports, ratings and notifications require server contracts. Device camera and location checks should be run on a physical phone.

From the repository root, with a development PostgreSQL connection in `POSTGRES_URL`, run `npx tsx demo/01-driver-journey.ts` for the server-side journey. The demo uses isolated test data and covers sign-in, car registration, nearby search, ticket opening and history. The automated driver client tests are in `src/apps/shared-client`.

### Preview the driver screens in Expo Go

Start Expo normally, choose **Driver**, tap **Send code**, then leave the code blank and tap **Sign in**. For a fully offline preview, start Expo without a server address. The development build shows the driver screens with empty lists and no authenticated session. The preview cannot read or write server data.
