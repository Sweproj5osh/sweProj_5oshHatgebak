# ADR-33: The app's design kit adds safe areas, an icon set and one typeface

**Status:** Proposed · **Date:** 2026-12-02 · **Proposed by:** Lino (Teammate A, the scrum master), for the team to accept (ADR-24)

## Context
The app's screens were a column of full-width buttons in one white card: every page switch was a button, references
were typed by hand, and nothing showed a state, an empty list or a failure apart from a line of text. The revamp gives
the app one design kit (`src/apps/mobile/src/ui/`) and a tab bar per role. Three things it needs are not in the
dependencies ADR-20 and ADR-25 accepted:

- The space the phone keeps for the notch, the status bar and the Android system bars. React Native's own
  `SafeAreaView` is deprecated, works on iOS only, and Expo's current SDK draws Android apps edge to edge.
- Icons for the tab bar, the actions and the states, in both themes.
- A typeface that reads well in Arabic and in English at the same weight, so the two languages look like one app.

`AGENTS.md` rule 7 and §10 of the rules forbid a runtime dependency without a decision record.

## Decision
The workspace `src/apps/mobile` adds four packages, at the versions `npx expo install` picks for the current Expo SDK:

| Package | Why |
|---|---|
| `react-native-safe-area-context` | The insets of the notch and the system bars on iOS and Android; Expo's recommended replacement for `SafeAreaView`. A native module: an iOS or Android development build is rebuilt once (`npx expo run:ios`). Expo Go already contains it. |
| `@expo/vector-icons` | Icons. Only the Ionicons family is imported (its font is 390 KB); the parking sign it lacks is drawn by the kit. |
| `expo-font` | Loads the typeface at start-up (`useFonts`). It already came with `expo`; it is now declared. |
| `@expo-google-fonts/ibm-plex-sans-arabic` | IBM Plex Sans Arabic, under the SIL Open Font License, covering Arabic and Latin. Only four weights (400, 500, 600, 700) are imported, one file each. |

The server never imports any of them. None of them is a provider: nothing is fetched from a network at run time, the
font and the icons are files inside the app.

## Alternatives rejected
- **No new packages** (offered to the team, declined): the system font and no icons. The Android edge-to-edge insets
  would be guesswork and the tab bar would be text only.
- **The Material Community Icons family:** 1.3 MB for one font; Ionicons covers the same needs at 390 KB.
- **A navigation library** (React Navigation, Expo Router): the shell's own tab bar is a few dozen lines and keeps the
  registry as the one list of screens (ADR-18).
- **All seven weights of the typeface:** importing the package's index bundles every weight (1.6 MB); the app imports
  the four it uses (0.9 MB).

## Consequences
- The app grows by about 1.3 MB of assets (fonts 0.9 MB, icons 0.4 MB) on top of a JavaScript bundle of about 2 MB.
- iOS and Android development builds made before this change must be rebuilt once for the safe-area module.
- The screens build from one kit, so a colour, a type size or a control changes in one place (see
  [the app's design kit](../architecture/app-design.md)).

## Related
ADR-18 (one app), ADR-20 (the app's first dependencies), ADR-25 (the committee browser shell), ADR-26 (camera and
location).
