# dmgbuild settings for Gerber Expose (QymCAD-style branded window).
# Paths are relative to the project root (cwd when make-dmg.sh runs).
import os

_ROOT = os.path.abspath(os.getcwd())
_APP = os.path.join(_ROOT, "src-tauri", "target", "release", "bundle", "macos", "Gerber Expose.app")
_BG = os.path.join(_ROOT, "installer", "dmg-background.png")
_ICNS = os.path.join(_ROOT, "src-tauri", "icons", "icon.icns")

filename = os.path.join(_ROOT, "dist-install", "Gerber Expose.dmg")
volume_name = "Gerber Expose"
format = "UDZO"
filesystem = "HFS+"

files = [_APP]
symlinks = {"Applications": "/Applications"}

# App icon composited onto the disk template → .VolumeIcon.icns (needs Quartz).
badge_icon = _ICNS

# Window matches 640×508 background art.
window_rect = ((200, 120), (640, 508))
icon_size = 96
text_size = 12
icon_locations = {
    "Gerber Expose.app": (160, 185),
    "Applications": (480, 185),
}

background = _BG
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
sidebar_width = 180
include_icon_view_settings = True
default_view = "icon-view"
arrange_by = None
grid_offset = (0, 0)
grid_spacing = 100
scroll_position = (0, 0)
label_pos = "bottom"
