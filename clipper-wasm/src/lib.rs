//! Clipper2 boolean ops and offsets for the CAM pipeline.
//!
//! Coordinates cross the JS boundary as flat source-unit pairs. Scaling to
//! Clipper's integer grid happens here once per call (`SCALE`).

use clipper2_rust::clipper::{
    difference_64, inflate_paths_64, intersect_64, make_path64, union_subjects_64,
};
use clipper2_rust::core::{FillRule, Paths64};
use clipper2_rust::offset::{EndType, JoinType};
use wasm_bindgen::prelude::*;

/// Sub-micrometre grid for Path64 (10_000 units per source unit).
pub(crate) const SCALE: f64 = 10_000.0;

mod board;
mod gcode;

/// `Math.round` is half towards +∞, which is `floor(x + 0.5)`.
pub(crate) fn js_round(value: f64) -> i64 {
    (value + 0.5).floor() as i64
}

fn decode_paths(coords: &[f64], lengths: &[u32], min_len: usize) -> Paths64 {
    let mut paths = Paths64::new();
    let mut cursor = 0usize;
    for &len in lengths {
        let count = len as usize;
        let next = cursor + count * 2;
        if count < min_len || next > coords.len() {
            break;
        }
        let mut flat = Vec::with_capacity(count * 2);
        for _ in 0..count {
            flat.push(js_round(coords[cursor] * SCALE));
            flat.push(js_round(coords[cursor + 1] * SCALE));
            cursor += 2;
        }
        paths.push(make_path64(&flat));
    }
    paths
}

fn encode_paths(paths: &Paths64, min_len: usize) -> (Vec<f64>, Vec<u32>) {
    let mut coords = Vec::new();
    let mut lengths = Vec::new();
    for path in paths {
        if path.len() < min_len {
            continue;
        }
        lengths.push(path.len() as u32);
        for point in path {
            coords.push(point.x as f64 / SCALE);
            coords.push(point.y as f64 / SCALE);
        }
    }
    (coords, lengths)
}

pub fn union_paths(coords: &[f64], lengths: &[u32], even_odd: bool) -> (Vec<f64>, Vec<u32>) {
    let paths = decode_paths(coords, lengths, 3);
    if paths.is_empty() {
        return (Vec::new(), Vec::new());
    }
    let fill = if even_odd {
        FillRule::EvenOdd
    } else {
        FillRule::NonZero
    };
    let result = union_subjects_64(&paths, fill);
    encode_paths(&result, 3)
}

pub fn intersect_paths(
    subject_coords: &[f64],
    subject_lengths: &[u32],
    clip_coords: &[f64],
    clip_lengths: &[u32],
) -> (Vec<f64>, Vec<u32>) {
    let subject = decode_paths(subject_coords, subject_lengths, 3);
    let clip = decode_paths(clip_coords, clip_lengths, 3);
    if subject.is_empty() || clip.is_empty() {
        return (Vec::new(), Vec::new());
    }
    let result = intersect_64(&subject, &clip, FillRule::NonZero);
    encode_paths(&result, 3)
}

pub fn difference_paths(
    subject_coords: &[f64],
    subject_lengths: &[u32],
    clip_coords: &[f64],
    clip_lengths: &[u32],
) -> (Vec<f64>, Vec<u32>) {
    let subject = decode_paths(subject_coords, subject_lengths, 3);
    let clip = decode_paths(clip_coords, clip_lengths, 3);
    if subject.is_empty() {
        return (Vec::new(), Vec::new());
    }
    let result = difference_64(&subject, &clip, FillRule::NonZero);
    encode_paths(&result, 3)
}

pub fn offset_paths(
    coords: &[f64],
    lengths: &[u32],
    delta_source: f64,
    arc_tolerance_source: f64,
    open_round: bool,
    min_in: usize,
    min_out: usize,
) -> (Vec<f64>, Vec<u32>) {
    let paths = decode_paths(coords, lengths, min_in);
    if paths.is_empty() {
        return (Vec::new(), Vec::new());
    }
    let delta = js_round(delta_source * SCALE) as f64;
    if delta == 0.0 {
        return encode_paths(&paths, min_out);
    }
    let arc = if arc_tolerance_source <= 0.0 {
        0.0
    } else {
        js_round(arc_tolerance_source * SCALE) as f64
    };
    let end = if open_round {
        EndType::Round
    } else {
        EndType::Polygon
    };
    let result = inflate_paths_64(&paths, delta, JoinType::Round, end, 2.0, arc);
    encode_paths(&result, min_out)
}

#[wasm_bindgen]
pub struct PathsOut {
    coords: Vec<f64>,
    lengths: Vec<u32>,
}

#[wasm_bindgen]
impl PathsOut {
    #[wasm_bindgen(js_name = takeCoords)]
    pub fn take_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.coords)
    }

    #[wasm_bindgen(js_name = takeLengths)]
    pub fn take_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.lengths)
    }
}

pub(crate) fn pack(pair: (Vec<f64>, Vec<u32>)) -> PathsOut {
    PathsOut {
        coords: pair.0,
        lengths: pair.1,
    }
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen(start)]
fn install_panic_hook() {
    console_error_panic_hook::set_once();
}

#[wasm_bindgen(js_name = differenceNonzero)]
pub fn difference_nonzero(
    subject_coords: &[f64],
    subject_lengths: &[u32],
    clip_coords: &[f64],
    clip_lengths: &[u32],
) -> PathsOut {
    pack(difference_paths(
        subject_coords,
        subject_lengths,
        clip_coords,
        clip_lengths,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(x0: f64, y0: f64, x1: f64, y1: f64) -> (Vec<f64>, Vec<u32>) {
        (
            vec![x0, y0, x1, y0, x1, y1, x0, y1],
            vec![4],
        )
    }

    fn area(coords: &[f64], lengths: &[u32]) -> f64 {
        let mut total = 0.0;
        let mut cursor = 0usize;
        for &len in lengths {
            let n = len as usize;
            let mut sum = 0.0;
            for i in 0..n {
                let x1 = coords[cursor + i * 2];
                let y1 = coords[cursor + i * 2 + 1];
                let j = (i + 1) % n;
                let x2 = coords[cursor + j * 2];
                let y2 = coords[cursor + j * 2 + 1];
                sum += x1 * y2 - x2 * y1;
            }
            total += sum.abs() / 2.0;
            cursor += n * 2;
        }
        total
    }

    #[test]
    fn union_of_overlapping_squares_drops_the_overlap() {
        let (mut coords, mut lengths) = square(0.0, 0.0, 10.0, 10.0);
        let (extra, extra_lengths) = square(5.0, 5.0, 15.0, 15.0);
        coords.extend(extra);
        lengths.extend(extra_lengths);
        let (out_coords, out_lengths) = union_paths(&coords, &lengths, false);
        let union_area = area(&out_coords, &out_lengths);
        assert!(
            (union_area - 175.0).abs() < 0.05,
            "area {union_area}, paths {}",
            out_lengths.len()
        );
    }

    #[test]
    fn inset_shrinks_a_square() {
        let (coords, lengths) = square(0.0, 0.0, 10.0, 10.0);
        let (out_coords, out_lengths) = offset_paths(&coords, &lengths, -1.0, 0.0, false, 3, 3);
        let inset_area = area(&out_coords, &out_lengths);
        assert!(
            (inset_area - 64.0).abs() < 0.5,
            "area {inset_area}"
        );
    }

    #[test]
    fn difference_cuts_a_hole() {
        let (subject, subject_lengths) = square(0.0, 0.0, 10.0, 10.0);
        let (clip, clip_lengths) = square(2.0, 2.0, 8.0, 8.0);
        let (out_coords, out_lengths) =
            difference_paths(&subject, &subject_lengths, &clip, &clip_lengths);
        // Outer contour plus the hole. Absolute areas sum to 136; filled area is 64.
        assert_eq!(out_lengths.len(), 2, "expected outer and hole");
        let covered = area(&out_coords, &out_lengths);
        assert!(
            (covered - 136.0).abs() < 0.05,
            "area {covered}"
        );
    }
}
