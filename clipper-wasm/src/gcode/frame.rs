//! Bounding-frame jog G-code.

use wasm_bindgen::prelude::*;

use super::common::*;

/// Trace the job box with the beam off. `dialect` 1 is Klipper.
pub(crate) fn frame_program(
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
    feed: f64,
    dialect: u8,
) -> String {
    let klipper = dialect == 1;
    let mut out = String::with_capacity(220);
    out.push_str("G21\nG90\n");
    if klipper {
        out.push_str("SET_PIN PIN=laser VALUE=0.000\n");
    } else {
        out.push_str("M3 S0\n");
    }
    let corners = [
        (min_x, min_y, true),
        (max_x, min_y, false),
        (max_x, max_y, false),
        (min_x, max_y, false),
        (min_x, min_y, false),
    ];
    for (x, y, rapid) in corners {
        out.push_str(if rapid { "G0 X" } else { "G1 X" });
        write_fmt3(&mut out, x);
        out.push_str(" Y");
        write_fmt3(&mut out, y);
        out.push_str(" F");
        write_js_number(&mut out, feed);
        out.push('\n');
    }
    if klipper {
        out.push_str("SET_PIN PIN=laser VALUE=0.000\n");
    } else {
        out.push_str("M5\n");
    }
    out.push_str("G0 X");
    write_fmt3(&mut out, min_x);
    out.push_str(" Y");
    write_fmt3(&mut out, min_y);
    out
}

/// Trace the job box with the beam off. `dialect` 1 is Klipper.
#[wasm_bindgen(js_name = frameGcode)]
pub fn frame_gcode(min_x: f64, min_y: f64, max_x: f64, max_y: f64, feed: f64, dialect: u8) -> String {
    frame_program(min_x, min_y, max_x, max_y, feed, dialect)
}

