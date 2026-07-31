import type { DocArticleBody, DocArticleId, DocSectionId } from "./types";

export const DOC_SECTION_TITLES_EN: Record<DocSectionId, string> = {
  start: "Start",
  workspace: "Workspace",
  cam: "CAM",
  machine: "Machine",
  platform: "Versions",
  support: "Support",
};

export const DOC_ARTICLES_EN: Record<DocArticleId, DocArticleBody> = {
  "getting-started": {
    id: "getting-started",
    title: "Getting started",
    summary: "Open boards, samples, and projects; first Path generate.",
    keywords: ["open", "sample", "project", "gerber", "start"],
    blocks: [
      {
        type: "h3",
        text: "What you can do",
      },
      {
        type: "p",
        text: "Gerber Expose is a Gerber viewer, photoresist exposure CAM, and GRBL sender for laser/CNC controllers (MKS LS ESP32 PRO, FluidNC, classic GRBL).",
      },
      {
        type: "ul",
        items: [
          "Import Gerber sets, inspect layers, top / bottom view",
          "Build laser expose or mill drill / outline toolpaths → G-code",
          "Simulate, view / copy / download G-code offline, or stream jobs to the machine",
        ],
      },
      { type: "h3", text: "Open a board" },
      {
        type: "ol",
        items: [
          "Drop Gerber files onto the start screen, or use Open",
          "Or pick a Sample / test pattern from the menu",
          "Or open a saved project file",
        ],
      },
      { type: "h3", text: "Save and reopen" },
      {
        type: "p",
        text: "Use Project → Save project to keep layers, CAM settings, and recent state. Recent projects appear on the start screen.",
      },
      { type: "h3", text: "Next step" },
      {
        type: "callout",
        tone: "tip",
        text: "Switch to Path, choose an operation (laser or mill), Generate, then Simulate. Use View G-code to read or Copy the program, or Download .nc — no machine required. When ready, Send to create a Run job.",
      },
    ],
  },

  "workspace-modes": {
    id: "workspace-modes",
    title: "Workspace tabs",
    summary: "The three top tabs: Board, Path, and Run.",
    keywords: ["board", "path", "run", "tabs", "workspace", "send"],
    blocks: [
      {
        type: "p",
        text: "The top of the window has three workspace tabs. You can switch them yourself; Send also jumps to Run for you.",
      },
      {
        type: "ui",
        caption: "Tabs in the center of the toolbar",
        items: [
          {
            kind: "segment",
            options: [
              { label: "Board" },
              { label: "Path", active: true },
              { label: "Run" },
            ],
          },
        ],
      },
      { type: "h3", text: "Board" },
      {
        type: "p",
        text: "Inspect layers and the board view. Use this to check copper, silk, and outline before building paths.",
      },
      { type: "h3", text: "Path" },
      {
        type: "p",
        text: "CAM: Exposure or Mill (Drill / Outline), parameters, Generate G-code, preview, and Send.",
      },
      { type: "h3", text: "Run" },
      {
        type: "p",
        text: "Machine panel, job list, connection, jog, and streaming. Left panel shows saved G-code (and SD when supported). Bottom console via Show terminal in the toolbar — see Machine console.",
      },
      {
        type: "ui",
        caption: "Toolbar right: help, settings, and terminal",
        items: [
          { kind: "icon", icon: "help", label: "Help" },
          { kind: "icon", icon: "settings", label: "Settings" },
          { kind: "icon", icon: "terminal", label: "Terminal" },
        ],
      },
      { type: "h3", text: "The Send button" },
      {
        type: "p",
        text: "In Path, Send saves the current G-code into the jobs list and switches the tab to Run so you can stream or manage files. Send and run does the same and queues an immediate stream when the machine is already connected.",
      },
      {
        type: "ui",
        caption: "Primary action menu (chevron on the right)",
        items: [
          { kind: "menu", label: "Send" },
          { kind: "menu", label: "Send and run" },
          { kind: "menu", label: "Download .nc" },
        ],
      },
    ],
  },

  "layers-viewer": {
    id: "layers-viewer",
    title: "Layers and viewer",
    summary: "Layer list, visibility, top/bottom, flip, grid.",
    keywords: ["layers", "flip", "grid", "top", "bottom", "visibility"],
    blocks: [
      { type: "h3", text: "Layer list" },
      {
        type: "p",
        text: "Layers are grouped by type. Click a row to select it; the CAM panel uses the selected copper/mask/drill layer for the active operation.",
      },
      { type: "h3", text: "Visibility, opacity, color" },
      {
        type: "ul",
        items: [
          "Eye icon toggles visibility",
          "Opacity and color can be adjusted per layer",
          "Show all / hide all shortcuts are in the panel header",
        ],
      },
      { type: "h3", text: "Top / bottom and flip" },
      {
        type: "p",
        text: "Use the side island to switch top vs bottom. Horizontal flip mirrors the board artwork for bottom-side work; the machine bed overlay stays in absolute coordinates.",
      },
      { type: "h3", text: "Grid and units" },
      {
        type: "p",
        text: "Toolbar controls set grid step, line/plus style, and display units (mm / in). Fit and reset view live in the viewer tools island.",
      },
    ],
  },

  "cam-laser": {
    id: "cam-laser",
    title: "Laser expose",
    summary: "Modes, feeds, power, view/copy G-code, generate, and send.",
    keywords: [
      "laser",
      "expose",
      "isolation",
      "clear",
      "spot",
      "power",
      "feed",
      "generate",
      "F",
      "copy",
      "download",
      "view",
      "nc",
    ],
    blocks: [
      { type: "h3", text: "Modes" },
      {
        type: "ui",
        caption: "Laser process control in the operation panel",
        items: [
          {
            kind: "segment",
            options: [
              { label: "Positive", active: true },
              { label: "Negative" },
              { label: "Isolation" },
            ],
          },
        ],
      },
      {
        type: "ul",
        items: [
          "Positive — hatch or concentric fill of copper for photoresist expose (fill algorithm: Hatch / Trace offset)",
          "Negative — clear copper regions per the chosen strategy",
          "Isolation — offset paths around copper (isolation passes when available)",
        ],
      },
      {
        type: "figures",
        items: [
          {
            src: "help/mode-hatch-positive-kicad.png",
            alt: "Positive: hatch over copper, full board (KiCad)",
            caption: "Positive — hatch (KiCad)",
          },
          {
            src: "help/mode-hatch-negative-kicad.png",
            alt: "Negative: hatch clears background, full board (KiCad)",
            caption: "Negative — hatch (KiCad)",
          },
          {
            src: "help/mode-hatch-isolation-kicad.png",
            alt: "Isolation: hatch, full board (KiCad)",
            caption: "Isolation — hatch (KiCad)",
          },
          {
            src: "help/mode-hatch-positive-zoom-kicad.png",
            alt: "Positive: hatch over copper, zoomed (KiCad)",
            caption: "Positive — zoomed",
          },
          {
            src: "help/mode-hatch-negative-zoom-kicad.png",
            alt: "Negative: hatch clears background, zoomed (KiCad)",
            caption: "Negative — zoomed",
          },
          {
            src: "help/mode-hatch-isolation-zoom-kicad.png",
            alt: "Isolation: contours around copper, zoomed (KiCad)",
            caption: "Isolation — zoomed",
          },
        ],
      },
      {
        type: "callout",
        tone: "note",
        text: "Same KiCad board preview with Hatch: full overview and zoomed fragments for positive, negative, and isolation.",
      },
      { type: "h3", text: "Fill algorithm and Gerber source" },
      {
        type: "ul",
        items: [
          "Hatch — the reliable default: works on KiCad boards (MC HCK, ClockBlock) with pours and pads",
          "Trace offset — only useful on simple trace geometry; on typical KiCad output it is nearly useless (pours, thermals, complex pads break it)",
          "If the Gerbers came from KiCad, keep Hatch and tune spot / pitch",
        ],
      },
      {
        type: "figures",
        items: [
          {
            src: "help/mode-offset-positive-kicad.png",
            alt: "Positive: trace offset fill, full board (KiCad)",
            caption: "Positive — offset (KiCad)",
          },
          {
            src: "help/mode-offset-positive-zoom-kicad.png",
            alt: "Positive: trace offset fill, zoomed (KiCad)",
            caption: "Positive — offset, zoomed",
          },
          {
            src: "help/mode-offset-kicad-artifact.png",
            alt: "Trace-offset artifacts on KiCad pads",
            caption: "Offset artifact on pads (KiCad)",
          },
        ],
      },
      {
        type: "callout",
        tone: "warn",
        text: "On KiCad Gerbers, offset often breaks around dense pads and junctions: extra rings, overlaps, coverage gaps. EasyEDA can be simpler, but for KiCad always start with Hatch.",
      },
      { type: "h3", text: "Geometry parameters" },
      {
        type: "p",
        text: "Spot diameter and fill/pitch options shape the toolpath. Origin can follow the current machine position or an absolute place on the bed (drag on the board when absolute mode is on).",
      },
      { type: "h3", text: "Feed and power in the G-code" },
      {
        type: "ul",
        items: [
          "Cut / expose feed → F on G1 move lines (what usually sets burn speed)",
          "Travel feed → F on G0 moves between paths (many controllers ignore F on G0 and use max rapid instead)",
          "Laser power → M3/M4 S… scaled by CAM S-max; S-max must match controller $30 (or FluidNC laser max)",
          "Dynamic power → M4 instead of M3 when enabled (GRBL laser mode)",
        ],
      },
      {
        type: "callout",
        tone: "warn",
        text: "On classic GRBL, G0 typically ignores F — travel feed in the UI mainly affects simulation timing, not real rapids. On FluidNC, axis speeds and sometimes laser limits often come from config.yaml; changing only the Path feed may not change machine motion until YAML matches. See FluidNC and Classic GRBL articles.",
      },
      { type: "h3", text: "Generate, simulate, stale preview" },
      {
        type: "p",
        text: "Generate builds chains and G-code. Simulate plays motion on the board using the feeds above for timing. After you change settings, the preview goes stale — Generate again. Send stays disabled while stale or still generating.",
      },
      { type: "h3", text: "Show / hide toolpath" },
      {
        type: "ui",
        caption: "Path footer button after Generate",
        items: [{ kind: "icon", icon: "path", label: "Show toolpath" }],
      },
      {
        type: "p",
        text: "After Generate G-code, overlay the toolpath on the board (hatch / isolation / outline). The wave button in the Path footer toggles Show toolpath / Hide toolpath. When the overlay is on, the button stays highlighted. During exposure preview the button is disabled — simulation draws the motion itself.",
      },
      {
        type: "callout",
        tone: "tip",
        text: "Use this to check where the beam will go without playing the animation. Board layers stay visible under the overlay.",
      },
      { type: "h3", text: "View and copy G-code" },
      {
        type: "ui",
        caption: "Path footer after Generate",
        items: [
          { kind: "icon", icon: "path", label: "Toolpath" },
          { kind: "icon", icon: "play", label: "Preview" },
          { kind: "icon", icon: "code", label: "View G-code" },
          { kind: "button", label: "Generate G-code", primary: true },
        ],
      },
      {
        type: "p",
        text: "You do not need a machine to inspect the program. After Generate, use the code button in the Path footer (View G-code) to open a fullscreen reader with line numbers, line/segment/chain counts, and Copy — the whole program goes to the clipboard. Escape or Close dismisses the dialog.",
      },
      {
        type: "ul",
        items: [
          "View G-code — read-only full-screen viewer + Copy",
          "Download .nc — save a file via the Send menu (chevron), without opening Run",
          "During Simulate, an optional G-code panel (minimap) can follow the current line — separate from the full viewer",
        ],
      },
      {
        type: "callout",
        tone: "tip",
        text: "View + Copy (or Download) is enough to paste into another sender, check F/S words, or archive a job. Send is only needed when you want the job listed in Run or streamed from this app.",
      },
      { type: "h3", text: "Send actions" },
      {
        type: "ui",
        caption: "Primary action with the chevron menu",
        items: [
          { kind: "menu", label: "Send" },
          { kind: "menu", label: "Send and run" },
          { kind: "menu", label: "Download .nc" },
        ],
      },
      {
        type: "ul",
        items: [
          "Send — save job locally and open Run (works offline)",
          "Send and run — needs a connected machine",
          "SD options — upload / run on card when the controller supports FluidNC-style SD commands",
          "Download — export .nc without going to Run",
        ],
      },
      {
        type: "callout",
        tone: "tip",
        text: "If the primary button is gray because Send and run is selected offline, open the chevron menu and switch to Send or Download.",
      },
    ],
  },

  "cam-mill": {
    id: "cam-mill",
    title: "Mill drill and outline",
    summary: "Drill and outline operations, same view/copy/download as laser.",
    keywords: ["mill", "drill", "outline", "tool", "peck", "copy", "gcode", "download"],
    blocks: [
      { type: "h3", text: "Drill vs outline" },
      {
        type: "ul",
        items: [
          "Drill — holes from the drill layer (peck / bore style paths depending on settings)",
          "Outline — board outline milling with tool diameter compensation",
        ],
      },
      { type: "h3", text: "Tool settings" },
      {
        type: "p",
        text: "Set tool diameter and depth-related parameters in the operation panel. The viewer shows a mill-scale head marker during simulation when drill mode is active.",
      },
      { type: "h3", text: "Same pipeline as laser" },
      {
        type: "p",
        text: "Generate → Simulate → Send works the same way. After Generate, Show toolpath draws the overlay on the board; View G-code opens the fullscreen reader with Copy; Download .nc is in the Send menu. Assign a machine profile per operation if laser and mill use different controllers or ports.",
      },
    ],
  },

  "machine-connect": {
    id: "machine-connect",
    title: "Connect a machine",
    summary: "Profiles, USB / TCP, and how GRBL vs FluidNC share one driver.",
    keywords: ["usb", "serial", "tcp", "wifi", "profile", "connect", "baud", "fluidnc", "grbl"],
    blocks: [
      { type: "h3", text: "One GRBL profile type" },
      {
        type: "p",
        text: "In this app, classic GRBL and FluidNC both use the GRBL firmware profile and the same G-code dialect (G0/G1, M3/M4 S…). There is no separate “FluidNC” firmware picker — differences show up in how the controller interprets settings, SD/config commands, and axis limits.",
      },
      { type: "h3", text: "Profiles" },
      {
        type: "p",
        text: "Each operation can be assigned a machine profile (name, transport, port or host, baud). Edit profiles from the machine panel. Use separate profiles if laser and mill boards are on different ports or hosts.",
      },
      { type: "h3", text: "USB serial" },
      {
        type: "ul",
        items: [
          "Desktop app only — the browser cannot list serial ports",
          "Baud is commonly 115200 (MKS LS ESP32 PRO / many FluidNC boards)",
          "Wrong baud → connect fails or garbage in the console",
        ],
      },
      { type: "h3", text: "Network TCP" },
      {
        type: "p",
        text: "Host and TCP port (often 23 for telnet-style GRBL/FluidNC). Examples: 192.168.1.50 or 192.168.1.50:23. Same network as the PC; firewall must allow the port.",
      },
      { type: "h3", text: "Where to look" },
      {
        type: "ui",
        caption: "Icons in the machine panel header and service toolbar",
        items: [
          { kind: "icon", icon: "connect", label: "Connect" },
          { kind: "icon", icon: "unlock", label: "Unlock $X" },
          { kind: "icon", icon: "reset", label: "Reset" },
        ],
      },
      {
        type: "ul",
        items: [
          "Footer status bar — connection, GRBL state, stream progress",
          "Right machine panel — Connect, jog, unlock, soft reset, $$ / config",
          "Bottom console — manual GRBL lines and controller replies (toolbar toggle)",
          "Run left panel — local jobs and SD browser when available",
        ],
      },
      {
        type: "callout",
        tone: "tip",
        text: "After connect, send $$ (or open Machine settings) on classic GRBL. On FluidNC, prefer the config.yaml editor — see the dedicated articles.",
      },
    ],
  },

  "machine-console": {
    id: "machine-console",
    title: "Machine console",
    summary: "Bottom terminal: send a line, read replies, what is filtered out.",
    keywords: [
      "console",
      "terminal",
      "serial",
      "?",
      "$$",
      "ok",
      "error",
      "alarm",
      "send",
    ],
    blocks: [
      { type: "h3", text: "Where it is" },
      {
        type: "ui",
        caption: "Button on the right side of the toolbar",
        items: [{ kind: "icon", icon: "terminal", label: "Show terminal" }],
      },
      {
        type: "p",
        text: "The console is a dock at the bottom of the workspace. Toggle it from the toolbar (show / hide terminal). Drag the top edge to resize height. It stays simple on purpose: one input line, a log of traffic, no full serial emulator.",
      },
      { type: "h3", text: "Send a line" },
      {
        type: "ui",
        caption: "Input row in the console dock",
        items: [
          { kind: "input", label: "?" },
          { kind: "button", label: "Send", primary: true },
        ],
      },
      {
        type: "ul",
        items: [
          "Connect first — Send is disabled when the machine is offline",
          "Type a GRBL / FluidNC command and press Enter or Send",
          "Default suggestion is ? (status query); try $$ , $I , $G , unlock / soft-reset from the machine panel for common actions",
          "Sent lines appear prefixed with > ; replies from the controller follow",
        ],
      },
      {
        type: "callout",
        tone: "tip",
        text: "Handy checks: $$ for classic settings dump, $SD/List on FluidNC, a short G0 X… jog test after unlocking. Prefer the panel buttons for Home / Zero / soft reset so you do not mistype realtime commands.",
      },
      { type: "h3", text: "What you see (and what you do not)" },
      {
        type: "ul",
        items: [
          "Idle / manual traffic — ok, error:, Alarm, config dumps, most command replies",
          "Status frames like <Idle|MPos:…> are kept out of the log — they only update the position UI",
          "During a job stream the log is cleared at start; only ERROR / ALARM lines are shown so the console does not flood with every G1",
          "Ring buffer keeps the last ~200 lines",
        ],
      },
      {
        type: "callout",
        tone: "note",
        text: "Garbage characters after connect usually mean wrong baud or a bad cable/port — fix the profile, not the console. Desktop app only for USB; the browser has no real serial console.",
      },
      { type: "h3", text: "Vs Machine settings / FluidNC config" },
      {
        type: "p",
        text: "The console is for quick one-liners and diagnosing replies. Editing $$ in the Machine settings dialog or config.yaml in the FluidNC editor is safer for bulk changes — those UIs parse and write values for you.",
      },
    ],
  },

  "grbl-defaults": {
    id: "grbl-defaults",
    title: "Classic GRBL settings",
    summary: "$$ EEPROM, feeds, laser mode, and what the Path UI actually changes.",
    keywords: [
      "mks",
      "grbl",
      "$32",
      "$30",
      "$110",
      "m4",
      "115200",
      "laser",
      "feed",
      "$$",
      "eeprom",
    ],
    blocks: [
      { type: "h3", text: "Where settings live" },
      {
        type: "p",
        text: "Classic GRBL (and many “GRBL-compatible” boards) store machine limits in EEPROM as $ numbers. While connected, open Machine settings to read/write $$ — that dialog is meant for this world.",
      },
      { type: "h3", text: "Laser checklist" },
      {
        type: "ul",
        items: [
          "Baud: 115200 (match the profile)",
          "Laser mode: $32=1 (keeps spindle/laser semantics for M3/M4)",
          "S-max: $30=1000 — must equal CAM S-max so UI % maps to the same S word",
          "Dynamic power: enable M4 in CAM when using laser mode (power scales with feed during accel/decel)",
        ],
      },
      { type: "code", text: "$32=1\n$30=1000" },
      { type: "h3", text: "Feeds: Path UI vs controller" },
      {
        type: "ul",
        items: [
          "Cut / expose feed → written as F on G1 lines; this is the speed that usually matters for burn quality",
          "Travel feed → written as F on G0 lines; stock GRBL typically ignores F on G0 and runs at max rapid",
          "Max rates $110 / $111 / $112 — clamp every move; if Path asks for 5000 mm/min but $110=3000, the machine stays at 3000",
          "Acceleration $120… — shapes corners and start/stop; not set from Path feeds",
        ],
      },
      {
        type: "callout",
        tone: "warn",
        text: "Changing only “travel feed” in Path often changes simulation timing, not real G0 speed on classic GRBL. Raise or lower $110/$111 (and acceleration) if rapids feel wrong.",
      },
      { type: "h3", text: "Power" },
      {
        type: "p",
        text: "CAM emits M3 or M4 with S = power% × S-max. If CAM S-max ≠ $30, a “50%” in the UI is not 50% of the controller’s scale. Set both to the same number (commonly 1000).",
      },
      { type: "h3", text: "Other useful $$" },
      {
        type: "ul",
        items: [
          "$100 / $101 — steps/mm (calibration)",
          "$130 / $131 — soft travel after homing",
          "$22 / $23 — homing enable / direction (board-specific)",
        ],
      },
      {
        type: "callout",
        tone: "note",
        text: "SD browser and FluidNC config.yaml tools may appear in the UI for any GRBL profile, but classic GRBL will error or return empty on $SD/* and $LocalFS/* — that is expected. Use serial stream or Download .nc instead.",
      },
    ],
  },

  fluidnc: {
    id: "fluidnc",
    title: "FluidNC",
    summary: "config.yaml, feeds that “do nothing”, SD, LocalFS, vs classic $$.",
    keywords: [
      "fluidnc",
      "sd",
      "config",
      "localfs",
      "yaml",
      "max_rate",
      "feed",
      "mks",
      "esp32",
    ],
    blocks: [
      { type: "h3", text: "Same app profile, different brain" },
      {
        type: "p",
        text: "Pick the GRBL profile and connect over USB or TCP as usual. FluidNC speaks a GRBL-like protocol, so jogging, streaming, and status work the same way — but machine setup is primarily YAML on flash (LocalFS), not the classic $$ EEPROM table.",
      },
      { type: "h3", text: "Why Path feed seems ignored" },
      {
        type: "ul",
        items: [
          "G-code still contains F on G1 (and often on G0) from Path — the file is not “empty” of feeds",
          "Axis max_rate / acceleration in config.yaml usually win: requested F is capped by the YAML limit",
          "G0 may ignore or de-emphasize F (same idea as classic GRBL rapids)",
          "Simulation always uses Path feeds for timing, so the preview can look faster/slower than the real machine",
        ],
      },
      {
        type: "callout",
        tone: "warn",
        text: "If you change only Cut feed in Path and the machine speed barely changes, open config.yaml and check axes max_rate (and laser/PWM limits). Path alone cannot raise a hard firmware ceiling.",
      },
      { type: "h3", text: "config.yaml (preferred setup)" },
      {
        type: "ul",
        items: [
          "Axes: steps/mm, max_rate, acceleration, soft limits, motors",
          "Spindle / laser: PWM pin, max RPM or duty mapping — align with CAM S-max",
          "Laser mode / coolant semantics — follow your board’s FluidNC docs",
          "Edit from the app’s FluidNC config UI when LocalFS is available; always keep a backup of a known-good file",
        ],
      },
      {
        type: "callout",
        tone: "tip",
        text: "After uploading a new config, FluidNC often needs a restart ($Bye / power cycle / soft reset per your board). Confirm the active filename if you keep several configs on flash.",
      },
      { type: "h3", text: "$$ dialog on FluidNC" },
      {
        type: "p",
        text: "Machine settings ($$) may still open because the driver is “GRBL”. Some values are compatibility shims; others may not persist the way classic EEPROM does. Treat YAML as the source of truth for rates, steps, and laser hardware. Use $$ mainly when your firmware clearly documents those keys.",
      },
      { type: "h3", text: "SD card jobs" },
      {
        type: "ul",
        items: [
          "List / upload / run / delete via $SD/* (Run panel and Path SD send actions)",
          "Status may show SD:… progress while a card job runs",
          "Upload from Path can be deferred until you open Run if the stream is busy",
        ],
      },
      { type: "h3", text: "LocalFS" },
      {
        type: "p",
        text: "Config and other flash files use $LocalFS/List, Show, upload, rename, delete. Classic GRBL has no LocalFS — empty lists or errors mean you are not on FluidNC (or the link does not expose those commands).",
      },
      { type: "h3", text: "Power and S-max" },
      {
        type: "p",
        text: "Keep CAM S-max aligned with the laser/spindle max in YAML (and any remaining $30 if your build still uses it). M3 vs M4 follows the same CAM toggle as classic GRBL.",
      },
      {
        type: "callout",
        tone: "note",
        text: "Quick contrast: classic GRBL → tune $$ for max rate / laser; FluidNC → tune config.yaml, use SD/LocalFS tools, expect Path travel feed to matter little until YAML max_rate allows it.",
      },
    ],
  },

  "machine-run": {
    id: "machine-run",
    title: "Jobs and streaming",
    summary: "Send, local files, stream controls, SD upload.",
    keywords: ["send", "stream", "pause", "stop", "sd", "job", "gcode", "hold"],
    blocks: [
      { type: "h3", text: "Local job files" },
      {
        type: "p",
        text: "After Send, G-code appears in the Run left panel. Select a file to preview or stream. Names may include an estimated duration from simulation feeds.",
      },
      { type: "h3", text: "Streaming controls" },
      {
        type: "ul",
        items: [
          "Run — stream the selected job over USB/TCP",
          "Pause / resume — feed hold when the driver supports it",
          "Stop / abort — cancel the stream",
          "Soft reset / unlock / homing — from the machine panel as needed after alarms",
        ],
      },
      { type: "h3", text: "SD vs serial stream" },
      {
        type: "ul",
        items: [
          "Serial stream — app pushes lines; works on classic GRBL and FluidNC",
          "SD upload + run — FluidNC-style; offloads long jobs to the card (classic GRBL usually cannot)",
          "Pending SD uploads from Path are handed off when you land in Run",
        ],
      },
      {
        type: "callout",
        tone: "note",
        text: "Plain Send does not require a connection. Send and run, SD upload, and streaming do.",
      },
      {
        type: "callout",
        tone: "tip",
        text: "If speed on the machine does not match Path, check Classic GRBL $$ max rates or FluidNC YAML max_rate — streaming faithfully sends the F words already baked into the file.",
      },
    ],
  },

  "web-vs-desktop": {
    id: "web-vs-desktop",
    title: "Online vs installed app",
    summary: "Same Gerber Expose UI — what you can do in the browser vs on your computer.",
    keywords: [
      "web",
      "browser",
      "desktop",
      "install",
      "serial",
      "usb",
      "demo",
      "online",
      "app",
    ],
    blocks: [
      { type: "h3", text: "Two ways to run the same app" },
      {
        type: "p",
        text: "Gerber Expose is one product. You can open it in a browser (online demo / hosted page) or install the desktop application on macOS / Windows / Linux. The screens look the same; the difference is what the computer is allowed to do — browsers cannot talk to USB serial the way a native app can.",
      },
      { type: "h3", text: "In the browser (online)" },
      {
        type: "ul",
        items: [
          "Open Gerbers and samples, inspect layers, flip top / bottom",
          "Generate toolpaths, simulate, View / Copy G-code, Download .nc",
          "Save projects and recent boards in this browser’s local storage (not shared with other devices or the installed app)",
          "No USB port list, no reliable machine connect / jog / stream from this page",
        ],
      },
      {
        type: "callout",
        tone: "tip",
        text: "Use the online version to try CAM, check a board, or export G-code for another sender — without installing anything.",
      },
      { type: "h3", text: "Installed desktop app" },
      {
        type: "ul",
        items: [
          "Everything the browser can do, plus machine control",
          "USB serial: pick a port, connect, jog, console, stream jobs, SD / FluidNC helpers when the controller supports them",
          "Network GRBL / FluidNC (host:port) from the same machine panel",
          "Native menus; choose a folder on disk for saved G-code jobs (Settings), not only in-browser storage",
        ],
      },
      {
        type: "callout",
        tone: "note",
        text: "If Connect stays empty or “no ports”, you are almost certainly in the browser build — install and open the desktop app to drive the controller.",
      },
      { type: "h3", text: "What does not sync" },
      {
        type: "p",
        text: "Recent projects, CAM settings cache, and local job files live on that copy of the app (this browser profile, or this computer’s app data / chosen folder). Opening the website does not see files from the installed app, and the other way around.",
      },
    ],
  },

  troubleshooting: {
    id: "troubleshooting",
    title: "Troubleshooting",
    summary: "Common symptoms and fixes.",
    keywords: ["error", "connect", "disabled", "stale", "ports", "help", "feed", "slow", "power"],
    blocks: [
      { type: "h3", text: "Cannot connect / no ports" },
      {
        type: "ul",
        items: [
          "Use the desktop app for USB — the browser cannot list serial ports",
          "Check cable, OS driver, and baud (often 115200)",
          "For Wi‑Fi / TCP, verify host/port on the same network",
          "Garbage in the bottom console after connect → wrong baud or noisy link",
        ],
      },
      { type: "h3", text: "Console Send is disabled" },
      {
        type: "p",
        text: "Open the terminal from the toolbar and connect a profile first. Send only works while the machine link is up.",
      },
      { type: "h3", text: "Send and run is gray" },
      {
        type: "p",
        text: "That action needs a connected machine. Open the Send menu (chevron) and pick Send or Download instead.",
      },
      { type: "h3", text: "Generate / Send blocked (stale)" },
      {
        type: "p",
        text: "After changing CAM settings, Generate again so the preview matches. Send stays disabled while the preview is stale or still generating.",
      },
      { type: "h3", text: "Machine ignores Path feed / stays slow" },
      {
        type: "ul",
        items: [
          "Classic GRBL: check $110/$111 max rate; G0 ignores F — travel feed will not fix rapids",
          "FluidNC: check axes max_rate in config.yaml; Path F cannot exceed that ceiling",
          "Simulation uses Path feeds only — real motion follows the controller",
          "Regenerate after changing feeds so the .nc file contains the new F values",
        ],
      },
      { type: "h3", text: "Power looks wrong" },
      {
        type: "p",
        text: "Match CAM S-max to GRBL $30 or FluidNC laser max. Confirm $32=1 (or YAML laser mode) and M3 vs M4 as intended.",
      },
      { type: "h3", text: "Simulation looks wrong" },
      {
        type: "p",
        text: "Regenerate after origin or fill changes. Multi-pass jobs replay the same XY; the head follows G-code time while the burn trail follows cut distance.",
      },
      { type: "h3", text: "FluidNC SD / config empty" },
      {
        type: "ul",
        items: [
          "Classic GRBL does not implement $SD/* or $LocalFS/* — empty/error is normal",
          "On FluidNC, confirm SD is mounted and you are connected over a link that allows those commands",
          "After config upload, restart the controller and re-open the config list",
        ],
      },
    ],
  },
};
