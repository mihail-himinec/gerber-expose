//! Laser drill G-code (dwell circles and slots).

use wasm_bindgen::prelude::*;

use super::common::*;
use crate::js_round;

/// Laser drill: dwell on a small hole, a circle when the hole is wider than the
/// spot, and a single stroke along a slot.
pub(crate) fn laser_drill_program(
    hits: &[f64],
    present: &[u8],
    dialect: u8,
    dynamic: bool,
    s_max: f64,
    laser_power: f64,
    feed_rate: f64,
    travel_feed: f64,
    dwell_ms: f64,
    spot_diameter: f64,
    absolute: bool,
    place_x: f64,
    place_y: f64,
    has_origin: bool,
    origin_min_x: f64,
    origin_min_y: f64,
    header: &str,
    header_lines: u32,
) -> ExposureProgram {
    let klipper = dialect == 1;
    let mode = if dynamic { "M4" } else { "M3" };
    let power_raw = if s_max > 0.0 { laser_power / s_max } else { 0.0 };
    let power01 = js_clamp(power_raw, 0.0, 1.0);
    let spindle = js_clamp(js_round(power01 * s_max) as f64, 0.0, s_max);
    let dwell_sec = (dwell_ms / 1000.0).max(0.001);
    let spot_radius = (spot_diameter / 2.0).max(0.001);
    let hit_count = hits.len() / 5;

    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for i in 0..hit_count {
        let x = hits[i * 5];
        let y = hits[i * 5 + 1];
        let r = hits[i * 5 + 2];
        let x2 = hits[i * 5 + 3];
        let y2 = hits[i * 5 + 4];
        let slot = is_mill_slot(x, y, r, x2, y2, present.get(i).copied() == Some(1));
        if slot {
            min_x = js_min(min_x, js_min(x, x2) - r);
            min_y = js_min(min_y, js_min(y, y2) - r);
            max_x = js_max(max_x, js_max(x, x2) + r);
            max_y = js_max(max_y, js_max(y, y2) + r);
        } else {
            min_x = js_min(min_x, x - r);
            min_y = js_min(min_y, y - r);
            max_x = js_max(max_x, x + r);
            max_y = js_max(max_y, y + r);
        }
    }
    if !min_x.is_finite() {
        min_x = 0.0;
        min_y = 0.0;
        max_x = 0.0;
        max_y = 0.0;
    }

    let (ref_x, ref_y) = if has_origin && origin_min_x.is_finite() {
        (origin_min_x, origin_min_y)
    } else {
        (min_x, min_y)
    };
    let target_x = if absolute { place_x } else { 0.0 };
    let target_y = if absolute { place_y } else { 0.0 };
    let offset_x = target_x - ref_x;
    let offset_y = target_y - ref_y;

    let mut out = String::with_capacity(header.len() + hit_count * 240 + 64);
    let mut started = false;
    let mut lines = 0u32;
    prepare_header(&mut out, &mut started, &mut lines, header, header_lines);
    push_laser_line(&mut out, &mut started, &mut lines, klipper, mode, 0.0, 0.0);

    let mut last_feed: Option<f64> = None;
    let mut segment_count = 0u32;
    for i in 0..hit_count {
        let x = hits[i * 5] + offset_x;
        let y = hits[i * 5 + 1] + offset_y;
        let r = hits[i * 5 + 2];
        let x2 = hits[i * 5 + 3] + offset_x;
        let y2 = hits[i * 5 + 4] + offset_y;
        let slot = is_mill_slot(
            hits[i * 5],
            hits[i * 5 + 1],
            r,
            hits[i * 5 + 3],
            hits[i * 5 + 4],
            present.get(i).copied() == Some(1),
        );
        if slot {
            push_xy_line(&mut out, &mut started, &mut lines, true, x, y, travel_feed, &mut last_feed);
            push_laser_line(&mut out, &mut started, &mut lines, klipper, mode, spindle, power01);
            segment_count += 1;
            push_xy_line(&mut out, &mut started, &mut lines, false, x2, y2, feed_rate, &mut last_feed);
            push_laser_line(&mut out, &mut started, &mut lines, klipper, mode, 0.0, 0.0);
            continue;
        }

        push_xy_line(&mut out, &mut started, &mut lines, true, x, y, travel_feed, &mut last_feed);
        if r * 2.0 > spot_radius * 2.2 {
            push_laser_line(&mut out, &mut started, &mut lines, klipper, mode, spindle, power01);
            let steps = ((r * 2.0 / spot_radius).ceil() as i32).max(8);
            for step_i in 1..=steps {
                let angle = (step_i as f64 / steps as f64) * std::f64::consts::PI * 2.0;
                segment_count += 1;
                push_xy_line(
                    &mut out,
                    &mut started,
                    &mut lines,
                    false,
                    x + angle.cos() * r,
                    y + angle.sin() * r,
                    feed_rate,
                    &mut last_feed,
                );
            }
            push_laser_line(&mut out, &mut started, &mut lines, klipper, mode, 0.0, 0.0);
            continue;
        }

        push_laser_line(&mut out, &mut started, &mut lines, klipper, mode, spindle, power01);
        push_line(&mut out, &mut started);
        lines += 1;
        out.push_str("G4 P");
        write_fmt3(&mut out, dwell_sec);
        push_laser_line(&mut out, &mut started, &mut lines, klipper, mode, 0.0, 0.0);
    }

    push_line(&mut out, &mut started);
    lines += 1;
    if klipper {
        out.push_str("SET_PIN PIN=laser VALUE=");
        write_fmt3(&mut out, 0.0);
    } else {
        out.push_str("M5");
    }
    push_line(&mut out, &mut started);
    lines += 1;
    out.push_str("G0 X");
    write_fmt3(&mut out, target_x);
    out.push_str(" Y");
    write_fmt3(&mut out, target_y);

    let count = hit_count as u32;
    ExposureProgram {
        gcode: out,
        line_count: lines,
        segment_count,
        chain_count: count,
        min_x: min_x + offset_x,
        min_y: min_y + offset_y,
        max_x: max_x + offset_x,
        max_y: max_y + offset_y,
        anchor_x: ref_x,
        anchor_y: ref_y,
        place_x: target_x,
        place_y: target_y,
    }
}

/// Laser drill program. `dialect` 1 is Klipper; anything else is GRBL.
#[wasm_bindgen(js_name = laserDrillGcode)]
pub fn laser_drill_gcode(
    hits: &[f64],
    present: &[u8],
    dialect: u8,
    dynamic: bool,
    s_max: f64,
    laser_power: f64,
    feed_rate: f64,
    travel_feed: f64,
    dwell_ms: f64,
    spot_diameter: f64,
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
        inner: laser_drill_program(
            hits,
            present,
            dialect,
            dynamic,
            s_max,
            laser_power,
            feed_rate,
            travel_feed,
            dwell_ms,
            spot_diameter,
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

