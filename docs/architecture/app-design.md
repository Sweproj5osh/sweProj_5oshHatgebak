# The app's design kit and screen patterns

The one app (ADR-18) builds every screen from one design kit in `src/apps/mobile/src/ui/`, so a colour, a type size or
a control changes in one place. The kit's packages are recorded in ADR-33. The kit holds no business rule (Rule A): it
draws what the server answered and collects what the person types.

## The look
- **Colours** (`ui/theme.ts`): green-tinted greys, one accent in the app's deep green (`#18523F` in light mode), and
  status colours that carry meaning only: success (free spaces, paid), warning (few spaces, unpaid, waiting), danger
  (full, refused, a cash gap). Light and dark mode follow the phone's setting; both palettes keep body text at a
  contrast of 4.5 to 1 or more.
- **The plate** (`ui/Plate.tsx`): the one memorable element. A plate is drawn the way it hangs on the car, with the
  light-blue band (the real plate's colour, not the app's accent), the letters on the right and the digits on the left.
  An Arabic plate shows its digits in the Eastern form. The kit only draws the text the server holds.
- **Type:** IBM Plex Sans Arabic for both languages, in seven sizes (`display`, `title`, `heading`, `body`,
  `bodyStrong`, `label`, `caption`). Android needs one font family per weight, so the kit's `Text` picks the family.
- **Shape:** controls have a radius of 12, panels and sheets 16, chips are pills; the plate keeps 6.
- **The mark:** the parking sign "P" in the app's green (`ParkingMark` in `Welcome.tsx`); the icon set has no parking
  glyph, so the kit's `Icon` draws it.

## The shell
- `App.tsx` loads the typeface, provides the safe-area insets and the language, and shows the role picker (`Welcome`),
  the sign-in (`SignIn`) or the signed-in `Workspace`. The sign-in logic is unchanged; the browser still opens
  straight to the committee (ADR-25).
- `Workspace.tsx` shows a role's screens from `registry.ts` as tabs: at the bottom of a phone (four tabs and "More"
  when a role has more than five screens), or as a sidebar in a browser 900 pixels wide or more. A screen stays mounted
  once opened, so a half-typed form and a write waiting for its answer survive a switch of tab. Sign-out asks first.
- Arabic flips the layout direction; `Text` sets the side explicitly because iOS aligns "natural" text by the system
  language. The reading order inside a string is left to the text, so an English street name keeps its full stop at
  its end on an Arabic screen.

## Patterns every screen follows
- **One action at a time** (`useRun` in `ui/actions.ts`): a busy state, and the outcome as a notice: the sentence the
  action returns on success, or the client's words for a failure (the server's refusal as it is, or the lost
  connection). The fixed failure sentences of the shared clients are shown in Arabic on an Arabic screen
  (`failureText`); a server refusal word is shown as sent.
- **Read when in view:** a screen receives `focused` and reads the server when it comes into view; polling (the
  driver's map, every 15 seconds) stops when it leaves. A logged read (the attendant's cash list, the inspector's plate
  look-up, the committee's attendant names) is read when the screen comes into view or on a tap, never on a timer.
- **One client per session:** the driver's tabs share one driver client (`features/driver/driver-session.ts`) and the
  attendant's or inspector's tabs share one staff client (`features/staff/staff-session.ts`), so a write retried from
  another tab keeps its request id (Rule H). Nothing is kept on the phone (ADR-09).
- **States, always:** a loading list shows grey rows the shape of the list (`Loading`); an empty list says what is
  missing and what to do (`Empty`); a failure is a notice that screen readers announce.
- **Scanning:** every code (a parking code, a site code, a badge) opens the full-screen camera (`CameraSheet`) and has
  a typed field beside it, so a refused camera never blocks the work (ADR-26). A photo for a report is taken the same
  way.
- **Forms and details** open in a `Sheet`: from the bottom on a phone, a centred dialog on a wide browser. A sheet
  never opens a second sheet; the camera replaces the sheet while it is open and the sheet comes back after.
- **Labels above fields,** hints and errors below, never a placeholder in place of a label.
- **Client-side checks stay as they were:** the same buttons are disabled for the same empty or malformed input, and
  the committee's whole-number, outline and Cairo-time parsing is unchanged (`features/committee/screen-kit.tsx` and
  the shared client). Showing an error under a field is presentation of the same check, not a new rule.
- **Figures are the server's:** the app formats an amount (`money`) and a time (`moment`) and never works one out. The
  money check's summary adds the districts' totals as before; it is a display, and the tickets stay the truth (Rule G).

## Adding a screen
Write the screen in `src/apps/mobile/src/features/<name>/` from the kit (`import { … } from '../../ui'`) and add one
line to `registry.ts` with a key, the role, English and Arabic titles, a short tab name when the title is long, and an
Ionicons icon name (TypeScript refuses a name the set does not have). The screen receives the language, the session
token and `focused`.
