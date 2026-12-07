//! CNC mill outline and drill G-code.

use wasm_bindgen::prelude::*;

use super::common::*;
use crate::js_round;

/// Mill the board outline. In current mode the toolpath bbox is pinned to the
/// target; the reported anchor stays the artwork corner.
pub(crate) fn mill_outline_program(
    coords: &[f64],
    lengths: &[u32],
    safe_z: f64,
    depth: f64,
    peck: f64,
    plunge_feed: f64,
    cut_feed: f64,
    spindle: f64,
    absolute: bool,
    place_x: f64,
    place_y: f64,
    has_origin: bool,
    origin_min_x: f64,
    origin_min_y: f64,
    header: &str,
    header_lines: u32,
) -> ExposureProgram {
    let safe_z = safe_z.max(0.2);
    let depth = depth.max(0.05);
    let plunge = js_round(plunge_feed) as f64;
    let cut = js_round(cut_feed) as f64;
    let spindle = js_round(spindle) as f64;
    let (raw_min_x, raw_min_y, raw_max_x, raw_max_y) = chain_bounds(coords, lengths);
    let (ref_x, ref_y) = if has_origin && origin_min_x.is_finite() {
        (origin_min_x, origin_min_y)
    } else {
        (raw_min_x, raw_min_y)
    };
    let target_x = if absolute { place_x } else { 0.0 };
    let target_y = if absolute { place_y } else { 0.0 };
    let (anchor_off_x, anchor_off_y) = if absolute {
        (ref_x, ref_y)
    } else {
        (raw_min_x, raw_min_y)
    };
    let offset_x = target_x - anchor_off_x;
    let offset_y = target_y - anchor_off_y;

    let mut out = String::with_capacity(header.len() + coords.len() * 24 + 64);
    let mut started = false;
    let mut lines = 0u32;
    prepare_header(&mut out, &mut started, &mut lines, header, header_lines);
    let mut begin = |out: &mut String| {
        push_line(out, &mut started);
        lines += 1;
    };

    begin(&mut out);
    out.push_str("M3 S");
    write_rounded(&mut out, spindle);
    begin(&mut out);
    out.push_str("G0 Z");
    write_fmt3(&mut out, safe_z);

    let step = peck_step(peck, depth);
    let mut z_cut = 0.0;
    let mut segment_count = 0u32;
    let mut chain_count = 0u32;
    while z_cut < depth - 1e-6 {
        z_cut = (z_cut + step).min(depth);
        let mut cursor = 0usize;
        for &len in lengths {
            let count = len as usize;
            let next = cursor + count * 2;
            if next > coords.len() {
                break;
            }
            if count >= 2 {
                begin(&mut out);
                out.push_str("G0 X");
                write_fmt3(&mut out, coords[cursor] + offset_x);
                out.push_str(" Y");
                write_fmt3(&mut out, coords[cursor + 1] + offset_y);
                begin(&mut out);
                out.push_str("G1 Z");
                write_fmt3(&mut out, -z_cut);
                out.push_str(" F");
                write_rounded(&mut out, plunge);
                for i in 1..count {
                    begin(&mut out);
                    out.push_str("G1 X");
                    write_fmt3(&mut out, coords[cursor + i * 2] + offset_x);
                    out.push_str(" Y");
                    write_fmt3(&mut out, coords[cursor + i * 2 + 1] + offset_y);
                    out.push_str(" F");
                    write_rounded(&mut out, cut);
                }
                begin(&mut out);
                out.push_str("G0 Z");
                write_fmt3(&mut out, safe_z);
            }
            cursor = next;
        }
    }

    let mut cursor = 0usize;
    for &len in lengths {
        let count = len as usize;
        let next = cursor + count * 2;
        if next > coords.len() {
            break;
        }
        if count >= 2 {
            chain_count += 1;
            segment_count += count as u32 - 1;
        }
        cursor = next;
    }

    begin(&mut out);
    out.push_str("M5");
    begin(&mut out);
    out.push_str("G0 Z");
    write_fmt3(&mut out, safe_z);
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
        anchor_x: ref_x,
        anchor_y: ref_y,
        place_x: ref_x + offset_x,
        place_y: ref_y + offset_y,
    }
}

pub(crate) const CIRCLE_SEGMENTS: i32 = 48;


/// Peck-drill, helical circle-mill, and slot passes. One hit is one segment.
pub(crate) fn mill_drill_program(
    hits: &[f64],
    present: &[u8],
    safe_z: f64,
    depth: f64,
    peck: f64,
    plunge_feed: f64,
    tool_diameter: f64,
    spindle: f64,
    absolute: bool,
    place_x: f64,
    place_y: f64,
    has_origin: bool,
    origin_min_x: f64,
    origin_min_y: f64,
    header: &str,
    header_lines: u32,
) -> ExposureProgram {
    let safe_z = safe_z.max(0.2);
    let depth = depth.max(0.05);
    let plunge = js_round(plunge_feed) as f64;
    let spindle = js_round(spindle) as f64;
    let tool_r = (tool_diameter / 2.0).max(0.01);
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
            min_x = js_min(js_min(min_x, x - r), x2 - r);
            min_y = js_min(js_min(min_y, y - r), y2 - r);
            max_x = js_max(js_max(max_x, x + r), x2 + r);
            max_y = js_max(js_max(max_y, y + r), y2 + r);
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

    let mut out = String::with_capacity(header.len() + hit_count * 1600 + 64);
    let mut started = false;
    let mut lines = 0u32;
    prepare_header(&mut out, &mut started, &mut lines, header, header_lines);
    let mut begin = |out: &mut String| {
        push_line(out, &mut started);
        lines += 1;
    };

    begin(&mut out);
    out.push_str("M3 S");
    write_js_number(&mut out, spindle);
    begin(&mut out);
    out.push_str("G0 Z");
    write_fmt3(&mut out, safe_z);

    let step = peck_step(peck, depth);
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
            begin(&mut out);
            out.push_str("G0 X");
            write_fmt3(&mut out, x);
            out.push_str(" Y");
            write_fmt3(&mut out, y);
            let mut cut = 0.0;
            while cut < depth - 1e-6 {
                let next = (cut + step).min(depth);
                if cut > 0.0 {
                    begin(&mut out);
                    out.push_str("G0 Z");
                    write_fmt3(&mut out, -cut + 0.2);
                    begin(&mut out);
                    out.push_str("G0 X");
                    write_fmt3(&mut out, x);
                    out.push_str(" Y");
                    write_fmt3(&mut out, y);
                }
                begin(&mut out);
                out.push_str("G1 Z");
                write_fmt3(&mut out, -next);
                out.push_str(" F");
                write_js_number(&mut out, plunge);
                begin(&mut out);
                out.push_str("G1 X");
                write_fmt3(&mut out, x2);
                out.push_str(" Y");
                write_fmt3(&mut out, y2);
                out.push_str(" F");
                write_js_number(&mut out, plunge);
                begin(&mut out);
                out.push_str("G0 Z");
                write_fmt3(&mut out, safe_z);
                cut = next;
            }
            continue;
        }

        if r <= tool_r + 1e-3 {
            begin(&mut out);
            out.push_str("G0 X");
            write_fmt3(&mut out, x);
            out.push_str(" Y");
            write_fmt3(&mut out, y);
            let mut cut = 0.0;
            while cut < depth - 1e-6 {
                let next = (cut + step).min(depth);
                if cut > 0.0 {
                    begin(&mut out);
                    out.push_str("G0 Z");
                    write_fmt3(&mut out, -cut + 0.2);
                }
                begin(&mut out);
                out.push_str("G1 Z");
                write_fmt3(&mut out, -next);
                out.push_str(" F");
                write_js_number(&mut out, plunge);
                begin(&mut out);
                out.push_str("G0 Z");
                write_fmt3(&mut out, safe_z);
                cut = next;
            }
            continue;
        }

        let path_r = r - tool_r;
        begin(&mut out);
        out.push_str("G0 X");
        write_fmt3(&mut out, x + path_r);
        out.push_str(" Y");
        write_fmt3(&mut out, y);
        begin(&mut out);
        out.push_str("G0 Z0.200");
        let turns = ((depth / step).ceil() as i32).max(1);
        let total = turns * CIRCLE_SEGMENTS;
        for step_i in 1..=total {
            let angle = ((step_i % CIRCLE_SEGMENTS) as f64 / CIRCLE_SEGMENTS as f64) * std::f64::consts::PI * 2.0;
            let z = -depth * (step_i as f64 / total as f64);
            begin(&mut out);
            out.push_str("G1 X");
            write_fmt3(&mut out, x + angle.cos() * path_r);
            out.push_str(" Y");
            write_fmt3(&mut out, y + angle.sin() * path_r);
            out.push_str(" Z");
            write_fmt3(&mut out, z);
            out.push_str(" F");
            write_js_number(&mut out, plunge);
        }
        for step_i in 1..=CIRCLE_SEGMENTS {
            let angle = (step_i as f64 / CIRCLE_SEGMENTS as f64) * std::f64::consts::PI * 2.0;
            begin(&mut out);
            out.push_str("G1 X");
            write_fmt3(&mut out, x + angle.cos() * path_r);
            out.push_str(" Y");
            write_fmt3(&mut out, y + angle.sin() * path_r);
            out.push_str(" F");
            write_js_number(&mut out, plunge);
        }
        begin(&mut out);
        out.push_str("G0 Z");
        write_fmt3(&mut out, safe_z);
    }

    begin(&mut out);
    out.push_str("M5");
    begin(&mut out);
    out.push_str("G0 Z");
    write_fmt3(&mut out, safe_z);
    begin(&mut out);
    out.push_str("G0 X");
    write_fmt3(&mut out, target_x);
    out.push_str(" Y");
    write_fmt3(&mut out, target_y);

    let count = hit_count as u32;
    ExposureProgram {
        gcode: out,
        line_count: lines,
        segment_count: count,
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

/// Pecked outline cut. Feeds and spindle are rounded the way `Math.round` does.
#[wasm_bindgen(js_name = millOutlineGcode)]
pub fn mill_outline_gcode(
    coords: &[f64],
    lengths: &[u32],
    safe_z: f64,
    depth: f64,
    peck: f64,
    plunge_feed: f64,
    cut_feed: f64,
    spindle: f64,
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
        inner: mill_outline_program(
            coords,
            lengths,
            safe_z,
            depth,
            peck,
            plunge_feed,
            cut_feed,
            spindle,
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

/// Peck, helix, or slot for each hit. `present` is 1 when the hit has a slot end.
#[wasm_bindgen(js_name = millDrillGcode)]
pub fn mill_drill_gcode(
    hits: &[f64],
    present: &[u8],
    safe_z: f64,
    depth: f64,
    peck: f64,
    plunge_feed: f64,
    tool_diameter: f64,
    spindle: f64,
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
        inner: mill_drill_program(
            hits,
            present,
            safe_z,
            depth,
            peck,
            plunge_feed,
            tool_diameter,
            spindle,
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

