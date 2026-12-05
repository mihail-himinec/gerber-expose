# Gerber Expose

Gerber viewer + photoresist exposure CAM + GRBL sender for laser/CNC controllers (**MKS LS ESP32 PRO**, FluidNC, classic GRBL).

## Stack

- **Tauri 2** + **React** + **TypeScript**
- **Own Gerber/Excellon plotter** — parse, layer ID, SVG preview (`src/lib/gerber/own`)
- **clipper-wasm (Rust)** — board booleans, offsets, hatch → G-code
- **serialport (Rust)** — USB GRBL; TCP for network GRBL; SD card / FluidNC config when supported

## What works (0.1)

- Open Gerber sets (drag & drop or samples); save / restore projects
- Layer visibility, top / bottom view, CAM overlay + G-code simulation
- Operations: laser expose (engrave / clear / isolation), mill drill, mill outline
- Machine profiles: GRBL over USB or network; jog, home, zero, frame, stream, pause/stop
- FluidNC: SD jobs, config file edit/upload (when controller supports it)
- UI: EN / RU, Board / Path / Run workspace modes, persistent machine bar, resizable panels

## What is not ready yet

- Klipper / Moonraker control (hidden; planned later)
- Viewer select / measure tools
- Wi‑Fi control via MKS web UI (beyond GRBL TCP)
- Two-sided alignment with fiducials
- Signed / notarized installers (CI can produce unsigned builds)

See [CHANGELOG.md](./CHANGELOG.md) for release notes.

## Sample files

Gerbers for **GyverControl**, **ColorMusic**, and other boards live in `samples/`.

## Prerequisites

1. [Node.js](https://nodejs.org/) 20+
2. [Rust](https://www.rust-lang.org/tools/install) (for Tauri)
3. macOS: Xcode Command Line Tools

## Run

```bash
npm install
npm run tauri dev
```

Web-only preview (no USB serial):

```bash
npm run dev
```

## MKS LS ESP32 PRO defaults

- Baud: **115200**
- `$32=1` laser mode
- `$30=1000` S-max (must match CAM)
- Dynamic power: **M4**

## Project layout

```
src/
  lib/gerber/     # load + own plotter / identify / SVG
  lib/cam/        # exposure/drill/outline plans + gcode
  lib/grbl/       # Tauri invoke wrappers
  lib/machine/    # profiles + drivers
  components/     # UI panels
clipper-wasm/     # Clipper2 board kernel (wasm)
src-tauri/
  src/            # serial, streaming, SD, FluidNC
samples/          # example Gerbers
```

## License

[PolyForm Noncommercial 1.0.0](./LICENSE) — see `LICENSE` for terms.
