# DripDock design

The look and the movement of the app. Values live in `src/styles.css`; don't write colours or curves in components.

## Look

- Green `#14684a` for actions, sun yellow `#ffd873` for the one thing that is on, chosen or next. Both come from the logo. The ground is a pale green grey, cards are white.
- DM Sans everywhere. The serif (`display`) belongs to outfit cards and Studio text only.
- Building blocks: `surface`, `rows` + `row`, `chip` (`aria-pressed`), `glass` for things that float, `eyebrow` for quiet labels, `Segments` for one choice out of a few.
- Anything a finger taps is at least 44 px, or has an invisible edge that makes it so.

## Movement

- `press` answers the finger at once. `tick()` adds a light vibration where a choice is made, never on every tap.
- Pages: forward comes from the right, back leaves to the right, a piece grows out of its tile. Dock places only fade, because people switch them all day. See `src/lib/feel.ts`. They don't use the browser's view transitions: taking a picture of both pages held the OnePlus 5T still for about 0.1 s. `AppShell` moves the dock at once and renders the new place in small steps.
- A phone on its side has the dock at the left (the `short:` styles), because its height is scarce.
- `Dialog` is a sheet on phones that a finger can pull down, and a window on larger screens.
- Only `transform` and `opacity` move. Less movement is asked for by the phone: everything turns into a short fade.

## Back

Android calls `window.dripdockBack()`. It closes the open sheet, then the step inside a page (`onBack` in `feel.ts`), then goes back, then Home, then leaves the app.

## Android

The page draws behind the status bar. `--inset-top` is its height, set by `MainActivity`. The keyboard pushes the page up through the frame's padding.
