# Gerber Expose

Gerber viewer + photoresist exposure CAM + GRBL sender for laser/CNC controllers (**MKS LS ESP32 PRO**, FluidNC, classic GRBL).

## Stack

- **Tauri 2** + **React 19** + **TypeScript** + **Zustand**
- **Own Gerber/Excellon plotter** — parse, layer ID, SVG/canvas preview (`src/lib/gerber/own`)
- **clipper-wasm (Rust / Clipper2)** — board booleans, offsets, hatch → G-code (CAM workers)
- **Three.js** — optional 3D board + machine bed / head
- **serialport (Rust)** — USB GRBL; TCP for network GRBL; SD card / FluidNC config when supported

## What works (0.2)

- Open Gerber sets (drag & drop or samples); save / restore / recent projects
- CAD ribbon: Laser / Mill process rail, **Board / Path / Run** workspace modes
- 2D viewer (grid calibrated to real mm + machine table) and 3D orbit with sticky bed / view cube
- 2D tools: pan, measure distance / angle (Space pans temporarily)
- Layer visibility, top / bottom + horizontal flip, CAM overlay + G-code simulation / minimap
- Operations: laser expose (engrave / clear / isolation, M4 dynamic power), mill drill, mill outline
- Machine profiles: GRBL over USB or network; connect from Run ribbon; jog, home, zero, frame, stream, pause/stop
- FluidNC: SD jobs, config file edit/upload (when controller supports it)
- UI: EN / RU, IDE theme families (dark / light), resizable panels, macOS overlay titlebar

## What is not ready yet

- Klipper / Moonraker control (hidden; planned later)
- Wi‑Fi control via MKS web UI (beyond GRBL TCP)
- Two-sided alignment with fiducials
- Signed / notarized installers (CI can produce unsigned builds)

See [CHANGELOG.md](./CHANGELOG.md) for release notes.

## Sample files

Gerbers for **GyverControl**, **ColorMusic**, and other boards live in `samples/`.

## Prerequisites

1. [Node.js](https://nodejs.org/) 20+
2. [Rust](https://www.rust-lang.org/tools/install) (for Tauri + `clipper-wasm`)
3. [wasm-pack](https://rustwasm.github.io/wasm-pack/installer/) (Clipper WASM build)
4. macOS: Xcode Command Line Tools

## Run

```bash
npm install
npm run tauri dev
```

Web-only preview (no USB serial):

```bash
npm run dev
```

Desktop bundles:

```bash
npm run build:app   # .app
npm run build:dmg   # DMG wrapper
```

Golden CAM regression:

```bash
npm run test:golden
```

## MKS LS ESP32 PRO defaults

- Baud: **115200**
- `$32=1` laser mode
- `$30=1000` S-max (must match CAM)
- Dynamic power: **M4**

## Project layout

```
src/
  app/            # Zustand store + CAM sim / machine bindings
  components/     # Ribbon, panels, viewers
  lib/gerber/     # Load + own plotter / identify / SVG
  lib/cam/        # Exposure / drill / outline plans + workers + G-code
  lib/grbl/       # Tauri invoke wrappers
  lib/machine/    # Profiles + drivers
  lib/viewer/     # 2D paint / grid / CAM overlay; board3d/
  lib/ui/         # Themes, panel prefs
clipper-wasm/     # Clipper2 board kernel (wasm)
src-tauri/
  src/            # Serial, streaming, SD, FluidNC, macOS titlebar
samples/          # Example Gerbers
scripts/          # DMG, golden CAM, brand assets
```

## License

[PolyForm Noncommercial 1.0.0](./LICENSE) — see `LICENSE` for terms.
