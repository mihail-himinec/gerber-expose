# Changelog

## 0.2.0

### Highlights

- Own Gerber/Excellon plotter + Clipper2 wasm kernel (replaces tracespace)
- 3D board viewer: orbit, machine bed, view cube, layer stack
- CAD ribbon: Laser / Mill process rail and Board / Path / Run workspace modes
- CAM planning moved into web workers
- IDE theme families (dark / light)
- Fill engine v2 with unified concentric-inset fill

### Also

- Help modal; BrandMark / favicon polish
- 2D grid aligned to real millimetres and the machine table
- macOS overlay titlebar (centered traffic lights, drag / maximize)

### Fixes

- 3D silkscreen frames filling solid when outer/inner areas nearly match
- 3D copper pours shredding into solid triangles (nesting + simplification)

### Does not support yet

- Klipper / Moonraker (hidden until the driver exists)
- Select and measure tools in the viewer
- Fiducial-based two-sided alignment
- Code-signed macOS / Windows installers by default

## 0.1.0

First public MVP cut.

### Supports

- Gerber import, layer list, board preview (top / bottom)
- Project save / open / recent, sample boards
- CAM: copper expose (fill algorithms), mill drill, mill outline → GRBL G-code
- G-code preview / simulation on the board
- Machine: GRBL USB + network, jog pad, home / zero, frame, stream, console
- FluidNC helpers: SD card jobs, config file management (controller-dependent)
- English and Russian UI

### Does not support yet

- Klipper / Moonraker (removed from profile UI until the driver exists)
- Select and measure tools in the viewer
- Fiducial-based two-sided alignment
- Code-signed macOS / Windows installers by default
