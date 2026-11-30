# Third-party software

ChronoScape vendors the following libraries in `/vendor` (no CDN, no build step). Each keeps its own license file next to it.

| Library | Version | License | Files | Notes |
|---|---|---|---|---|
| [three.js](https://threejs.org) | r160 (npm `three@0.160.0`) | MIT | `vendor/three/three.module.js`, `vendor/three/addons/OrbitControls.js`, `vendor/three/addons/Sky.js` | The addons' `from 'three'` import was patched to the relative path `../three.module.js` so no import map is needed. Nothing else was modified. |
| [sql.js](https://github.com/sql-js/sql.js) | 1.10.3 (npm `sql.js@1.10.3`) | MIT | `vendor/sqljs/sql-wasm.js`, `vendor/sqljs/sql-wasm.wasm` | SQLite compiled to WebAssembly. Loaded lazily, only when a SQLite history file is opened. |
| [Inter](https://rsms.me/inter/) | 5.3.0 via npm `@fontsource/inter` | SIL Open Font License 1.1 | `vendor/fonts/inter-latin-{400,600,700}-normal.woff2` | Latin subset, unmodified. |

SQLite itself is in the public domain. No other runtime dependencies. Test tooling (Node's built-in test runner, Playwright) is not vendored or shipped.
