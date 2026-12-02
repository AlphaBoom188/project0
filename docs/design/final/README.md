# Muek · final design (source of truth for the LIFF app)

Exported from the "Muek · final design" canvas, 3 Dec 2026. Synthetic data only.

| File | What it is |
|---|---|
| Main.dc.html | Cover: board index, the 8-colour palette (light and dark), type rules |
| MuekApp.dc.html / MuekAppDark.dc.html | The whole LIFF app, clickable. **This is the spec.** |
| MuekStates*.dc.html | Loading, empty, error, offline |
| ThumbZones*.dc.html | Where controls sit (thumb reach) |
| LineAssetsV2.dc.html | Rich menu and 1:1 Flex cards |
| LineGroup.dc.html | Group messages, other 1:1 messages, Outside-the-chat LIFF pages |

Each `.dc.html` is a Design Component: markup inside `<x-dc>`, data and handlers in the `DCLogic` class at the bottom. Read the markup for exact spacing, sizes and tokens; read `renderVals()` for states. Token values are in each file's `const T = mode === 'light' ? {…} : {…}`.
