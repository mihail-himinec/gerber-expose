//! Shared G-code formatting and helpers.

use std::fmt::Write;

use wasm_bindgen::prelude::*;

use crate::js_round;

pub(crate) struct ExposureProgram {
    pub gcode: String,
    pub line_count: u32,
    pub segment_count: u32,
    pub chain_count: u32,
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
    pub anchor_x: f64,
    pub anchor_y: f64,
    pub place_x: f64,
    pub place_y: f64,
}

/// JS `toFixed(3)`: half away from zero, and exact -0 prints as `0.000`.
/// A negative value that rounds to zero still keeps the minus (`-0.000`).
pub(crate) fn write_fmt3(out: &mut String, value: f64) {
    if value == 0.0 || !value.is_finite() {
        out.push_str("0.000");
        return;
    }
    let negative = value.is_sign_negative();
    let digits = (value.abs() * 1000.0 + 0.5).floor() as i64;
    if negative {
        out.push('-');
    }
    let _ = write!(out, "{}.{:03}", digits / 1000, digits % 1000);
}

/// JS `String(number)` for a feed or spindle word: integers have no decimal.
pub(crate) fn write_js_number(out: &mut String, value: f64) {
    if value.is_finite() && value.fract() == 0.0 && value.abs() <= 9_007_199_254_740_992.0 {
        let _ = write!(out, "{}", value as i64);
        return;
    }
    let _ = write!(out, "{}", value);
}

pub(crate) fn push_line(out: &mut String, started: &mut bool) {
    if *started {
        out.push('\n');
    }
    *started = true;
}

pub(crate) fn chain_bounds(coords: &[f64], lengths: &[u32]) -> (f64, f64, f64, f64) {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut cursor = 0usize;
    for &len in lengths {
        let count = len as usize;
        let next = cursor + count * 2;
        if next > coords.len() {
            break;
        }
        if count >= 2 {
            for i in 0..count {
                let x = coords[cursor + i * 2];
                let y = coords[cursor + i * 2 + 1];
                if x.is_nan() || min_x.is_nan() {
                    min_x = f64::NAN;
                } else if x < min_x {
                    min_x = x;
                }
                if y.is_nan() || min_y.is_nan() {
                    min_y = f64::NAN;
                } else if y < min_y {
                    min_y = y;
                }
                if x.is_nan() || max_x.is_nan() {
                    max_x = f64::NAN;
                } else if x > max_x {
                    max_x = x;
                }
                if y.is_nan() || max_y.is_nan() {
                    max_y = f64::NAN;
                } else if y > max_y {
                    max_y = y;
                }
            }
        }
        cursor = next;
    }
    (
        if min_x.is_finite() { min_x } else { 0.0 },
        if min_y.is_finite() { min_y } else { 0.0 },
        if max_x.is_finite() { max_x } else { 0.0 },
        if max_y.is_finite() { max_y } else { 0.0 },
    )
}

pub(crate) fn write_rounded(out: &mut String, value: f64) {
    write_js_number(out, js_round(value) as f64);
}

pub(crate) fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b {
        a
    } else {
        b
    }
}

pub(crate) fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b {
        a
    } else {
        b
    }
}

pub(crate) fn peck_step(peck: f64, depth: f64) -> f64 {
    if peck > 0.0 && peck < depth {
        peck
    } else {
        depth
    }
}

pub(crate) fn prepare_header(out: &mut String, started: &mut bool, lines: &mut u32, header: &str, header_lines: u32) {
    if header.is_empty() {
        return;
    }
    out.push_str(header);
    *started = true;
    *lines += header_lines;
}

pub(crate) fn js_clamp(value: f64, min: f64, max: f64) -> f64 {
    js_min(js_max(value, min), max)
}

pub(crate) fn push_laser_line(
    out: &mut String,
    started: &mut bool,
    lines: &mut u32,
    klipper: bool,
    mode: &str,
    spindle: f64,
    power01: f64,
) {
    push_line(out, started);
    *lines += 1;
    if klipper {
        out.push_str("SET_PIN PIN=laser VALUE=");
        write_fmt3(out, js_clamp(power01, 0.0, 1.0));
        return;
    }
    out.push_str(mode);
    out.push_str(" S");
    write_js_number(out, spindle);
}

pub(crate) fn push_xy_line(
    out: &mut String,
    started: &mut bool,
    lines: &mut u32,
    rapid: bool,
    x: f64,
    y: f64,
    feed: f64,
    last_feed: &mut Option<f64>,
) {
    push_line(out, started);
    *lines += 1;
    out.push_str(if rapid { "G0 X" } else { "G1 X" });
    write_fmt3(out, x);
    out.push_str(" Y");
    write_fmt3(out, y);
    if *last_feed != Some(feed) {
        out.push_str(" F");
        write_js_number(out, feed);
        *last_feed = Some(feed);
    }
}

#[wasm_bindgen]
pub struct ExposureGcodeOut {
    pub(crate) inner: ExposureProgram,
}

#[wasm_bindgen]
impl ExposureGcodeOut {
    #[wasm_bindgen(js_name = takeGcode)]
    pub fn take_gcode(&mut self) -> String {
        std::mem::take(&mut self.inner.gcode)
    }

    #[wasm_bindgen(getter, js_name = lineCount)]
    pub fn line_count(&self) -> u32 {
        self.inner.line_count
    }

    #[wasm_bindgen(getter, js_name = segmentCount)]
    pub fn segment_count(&self) -> u32 {
        self.inner.segment_count
    }

    #[wasm_bindgen(getter, js_name = chainCount)]
    pub fn chain_count(&self) -> u32 {
        self.inner.chain_count
    }

    #[wasm_bindgen(getter, js_name = minX)]
    pub fn min_x(&self) -> f64 {
        self.inner.min_x
    }

    #[wasm_bindgen(getter, js_name = minY)]
    pub fn min_y(&self) -> f64 {
        self.inner.min_y
    }

    #[wasm_bindgen(getter, js_name = maxX)]
    pub fn max_x(&self) -> f64 {
        self.inner.max_x
    }

    #[wasm_bindgen(getter, js_name = maxY)]
    pub fn max_y(&self) -> f64 {
        self.inner.max_y
    }

    #[wasm_bindgen(getter, js_name = anchorX)]
    pub fn anchor_x(&self) -> f64 {
        self.inner.anchor_x
    }

    #[wasm_bindgen(getter, js_name = anchorY)]
    pub fn anchor_y(&self) -> f64 {
        self.inner.anchor_y
    }

    #[wasm_bindgen(getter, js_name = placeX)]
    pub fn place_x(&self) -> f64 {
        self.inner.place_x
    }

    #[wasm_bindgen(getter, js_name = placeY)]
    pub fn place_y(&self) -> f64 {
        self.inner.place_y
    }
}


pub(crate) fn is_mill_slot(x: f64, y: f64, r: f64, x2: f64, y2: f64, present: bool) -> bool {
    if !present {
        return false;
    }
    let length = (x2 - x).hypot(y2 - y);
    length > js_max(r * 0.15, 1e-5)
}

