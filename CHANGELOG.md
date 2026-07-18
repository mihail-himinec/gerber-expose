# Changelog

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
