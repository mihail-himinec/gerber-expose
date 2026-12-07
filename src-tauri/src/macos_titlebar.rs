//! Center macOS traffic lights inside our custom overlay toolbar.
//!
//! Tauri's `trafficLightPosition.y` only grows the titlebar container — it does
//! not vertically move the buttons. We keep the container's **top** edge, clamp
//! its height to the toolbar, and place the buttons on the vertical center.
//!
//! Important: always pin to the current top edge. Computing `origin.y` from the
//! superview height mid zoom-animation uses a half-updated frame and makes the
//! lights appear to drop until the animation finishes.

#![cfg(target_os = "macos")]

use objc2_app_kit::{NSWindow, NSWindowButton};
use objc2_foundation::NSPoint;

/// Logical height of `.toolbar-row--app` (2.75rem ≈ 44px).
const TOOLBAR_HEIGHT: f64 = 44.0;
const TRAFFIC_LIGHT_X: f64 = 14.0;

pub fn center_traffic_lights(ns_window: *mut std::ffi::c_void) {
  if ns_window.is_null() {
    return;
  }

  // SAFETY: pointer comes from Tauri `WebviewWindow::ns_window()`.
  let window: &NSWindow = unsafe { &*ns_window.cast::<NSWindow>() };

  let Some(close) = window.standardWindowButton(NSWindowButton::CloseButton) else {
    return;
  };
  let Some(miniaturize) = window.standardWindowButton(NSWindowButton::MiniaturizeButton) else {
    return;
  };
  let Some(zoom) = window.standardWindowButton(NSWindowButton::ZoomButton) else {
    return;
  };

  let Some(button_superview) = (unsafe { close.superview() }) else {
    return;
  };
  let Some(title_bar_container) = (unsafe { button_superview.superview() }) else {
    return;
  };

  let close_frame = close.frame();
  let mini_frame = miniaturize.frame();
  let button_height = close_frame.size.height;
  let space_between = mini_frame.origin.x - close_frame.origin.x;

  let mut title_bar_rect = title_bar_container.frame();
  // Preserve the top edge AppKit is animating; only clamp height.
  let top = title_bar_rect.origin.y + title_bar_rect.size.height;
  title_bar_rect.size.height = TOOLBAR_HEIGHT;
  title_bar_rect.origin.y = top - TOOLBAR_HEIGHT;
  title_bar_container.setFrame(title_bar_rect);

  // AppKit titlebar coords: origin at bottom-left of the titlebar container.
  let button_y = ((TOOLBAR_HEIGHT - button_height) / 2.0).max(0.0);

  for (i, button) in [close, miniaturize, zoom].into_iter().enumerate() {
    button.setFrameOrigin(NSPoint {
      x: TRAFFIC_LIGHT_X + (i as f64 * space_between),
      y: button_y,
    });
  }
}
