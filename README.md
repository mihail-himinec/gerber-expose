# Gerber Expose

Gerber viewer + photoresist exposure CAM + GRBL sender for **MKS LS ESP32 PRO**.

## Stack

- **Tauri 2** + **React** + **TypeScript**
- **@tracespace/core** — Gerber viewer (как onlinegerberviewer)
- **Hybrid CAM** — WYSIWYG mask islands, concentric + serpentine, paint_connect, NN ordering
- **serialport (Rust)** — USB GRBL @ 115200

## Features (MVP)

- Drag & drop Gerber (`.gtl`, `.gbl`, `.gko`, `.drl`, ...)
- Layer list, top/bottom board preview, SVG export per layer
- Copper layer → hatch fill → GRBL G-code
- USB connect, frame, stream job, console

## Sample files

Gerber проекта **GyverControl** лежат в `samples/`.

## Prerequisites

1. [Node.js](https://nodejs.org/) 20+
2. [Rust](https://www.rust-lang.org/tools/install) (для Tauri)
3. macOS: Xcode Command Line Tools

## Run

```bash
cd gerber-expose
npm install
npm run tauri dev
```

Web-only preview (без USB serial):

```bash
npm run dev
```

## MKS LS ESP32 PRO defaults

- Baud: **115200**
- `$32=1` laser mode
- `$30=1000` S-max (должен совпадать с CAM)
- Dynamic power: **M4**

## Project layout

```
src/
  lib/gerber/     # tracespace pipeline
  lib/cam/        # geometry + hatch + gcode
  lib/grbl/       # Tauri invoke wrappers
  components/     # UI panels
src-tauri/
  src/grbl.rs     # serial + streaming
samples/          # GyverControl Gerbers
```

## Next steps

- [ ] Exposure test pattern (speed/power matrix)
- [ ] Drill layer as separate pass
- [ ] Wi‑Fi control via MKS web UI
- [ ] 2-sided alignment with fiducials
