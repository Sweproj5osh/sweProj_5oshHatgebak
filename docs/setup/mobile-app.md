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
