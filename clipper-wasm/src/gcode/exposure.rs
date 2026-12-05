//! Laser exposure G-code (GRBL / Klipper dialects).

use wasm_bindgen::prelude::*;

use super::common::*;
use crate::js_round;

pub(crate) fn exposure_program(
    coords: &[f64],
    lengths: &[u32],
    dialect: u8,
    dynamic: bool,
    s_max: f64,
    laser_power: f64,
    feed_rate: f64,
    travel_feed: f64,
    absolute: bool,
    place_x: f64,
    place_y: f64,
    has_origin: bool,
    origin_min_x: f64,
    origin_min_y: f64,
    header: &str,
    header_lines: u32,
) -> ExposureProgram {
    let (raw_min_x, raw_min_y, raw_max_x, raw_max_y) = chain_bounds(coords, lengths);
    let (anchor_x, anchor_y) = if has_origin && origin_min_x.is_finite() {
        (origin_min_x, origin_min_y)
    } else {
        (raw_min_x, raw_min_y)
    };
    let target_x = if absolute { place_x } else { 0.0 };
    let target_y = if absolute { place_y } else { 0.0 };
    let offset_x = target_x - anchor_x;
    let offset_y = target_y - anchor_y;

    let power_raw = if s_max > 0.0 {
        laser_power / s_max
    } else {
        0.0
    };
    let power01 = power_raw.clamp(0.0, 1.0);
    let klipper = dialect == 1;
    let mode = if dynamic { "M4" } else { "M3" };

    let mut points = 0usize;
    for &len in lengths {
        points += len as usize;
    }
    let mut out = String::with_capacity(header.len() + points * 28 + 64);
    let mut started = false;
    let mut lines = 0u32;
    if !header.is_empty() {
        out.push_str(header);
        started = true;
        lines += header_lines;
    }

    let mut last_feed: Option<f64> = None;
    let mut segment_count = 0u32;
    let mut chain_count = 0u32;

    let mut begin = |out: &mut String| {
        push_line(out, &mut started);
        lines += 1;
    };

    begin(&mut out);
    if klipper {
        out.push_str("SET_PIN PIN=laser VALUE=");
        write_fmt3(&mut out, 0.0);
    } else {
        out.push_str(mode);
        out.push_str(" S0");
    }

    let mut cursor = 0usize;
    for &len in lengths {
        let count = len as usize;
        let next = cursor + count * 2;
        if next > coords.len() {
            break;
        }
        if count < 2 {
            cursor = next;
            continue;
        }
        chain_count += 1;
        let sx = coords[cursor] + offset_x;
        let sy = coords[cursor + 1] + offset_y;

        begin(&mut out);
        out.push_str("G0 X");
        write_fmt3(&mut out, sx);
        out.push_str(" Y");
        write_fmt3(&mut out, sy);
        if last_feed != Some(travel_feed) {
            out.push_str(" F");
            write_js_number(&mut out, travel_feed);
            last_feed = Some(travel_feed);
        }

        begin(&mut out);
        if klipper {
            let value = power01.clamp(0.0, 1.0);
            out.push_str("SET_PIN PIN=laser VALUE=");
            write_fmt3(&mut out, value);
        } else {
            let scaled = js_round(power01 * s_max) as f64;
            let scaled = scaled.clamp(0.0, s_max);
            out.push_str(mode);
            out.push_str(" S");
            write_js_number(&mut out, scaled);
        }

        for i in 1..count {
            let x = coords[cursor + i * 2] + offset_x;
            let y = coords[cursor + i * 2 + 1] + offset_y;
            segment_count += 1;
            begin(&mut out);
            out.push_str("G1 X");
            write_fmt3(&mut out, x);
            out.push_str(" Y");
            write_fmt3(&mut out, y);
            if last_feed != Some(feed_rate) {
                out.push_str(" F");
                write_js_number(&mut out, feed_rate);
                last_feed = Some(feed_rate);
            }
        }

        begin(&mut out);
        if klipper {
            out.push_str("SET_PIN PIN=laser VALUE=");
            write_fmt3(&mut out, 0.0);
        } else {
            out.push_str(mode);
            out.push_str(" S0");
        }
        cursor = next;
    }

    begin(&mut out);
    if klipper {
        out.push_str("SET_PIN PIN=laser VALUE=");
        write_fmt3(&mut out, 0.0);
    } else {
        out.push_str("M5");
    }
    begin(&mut out);
    out.push_str("G0 X");
    write_fmt3(&mut out, target_x);
    out.push_str(" Y");
    write_fmt3(&mut out, target_y);

    ExposureProgram {
        gcode: out,
        line_count: lines,
        segment_count,
        chain_count,
        min_x: raw_min_x + offset_x,
        min_y: raw_min_y + offset_y,
        max_x: raw_max_x + offset_x,
        max_y: raw_max_y + offset_y,
        anchor_x,
        anchor_y,
        place_x: target_x,
        place_y: target_y,
    }
}

/// One exposure program. `dialect` 1 is Klipper; anything else is GRBL.
#[wasm_bindgen(js_name = exposureGcode)]
pub fn exposure_gcode(
    coords: &[f64],
    lengths: &[u32],
    dialect: u8,
    dynamic: bool,
    s_max: f64,
    laser_power: f64,
    feed_rate: f64,
    travel_feed: f64,
    absolute: bool,
    place_x: f64,
    place_y: f64,
    has_origin: bool,
    origin_min_x: f64,
    origin_min_y: f64,
    header: &str,
    header_lines: u32,
) -> ExposureGcodeOut {
    ExposureGcodeOut {
        inner: exposure_program(
            coords,
            lengths,
            dialect,
            dynamic,
            s_max,
            laser_power,
            feed_rate,
            travel_feed,
            absolute,
            place_x,
            place_y,
            has_origin,
            origin_min_x,
            origin_min_y,
            header,
            header_lines,
        ),
    }
}

