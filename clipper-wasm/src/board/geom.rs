//! Shared contour types and Clipper wrappers for the board kernel.

use crate::{difference_paths, js_round, offset_paths, union_paths, SCALE};

pub(crate) struct Travel {
    pub(crate) x1: f64,
    pub(crate) y1: f64,
    pub(crate) x2: f64,
    pub(crate) y2: f64,
}

#[derive(Clone)]
pub(crate) struct Contour {
    pub(crate) pts: Vec<(f64, f64)>,
}

#[derive(Clone, Copy)]
pub(crate) struct Seg {
    pub(crate) x1: f64,
    pub(crate) y1: f64,
    pub(crate) x2: f64,
    pub(crate) y2: f64,
}

pub(crate) fn decode_contours(coords: &[f64], lengths: &[u32]) -> Vec<Contour> {
    let mut contours = Vec::new();
    let mut cursor = 0usize;
    for &len in lengths {
        let count = len as usize;
        let next = cursor + count * 2;
        if count < 3 || next > coords.len() {
            break;
        }
        let mut pts = Vec::with_capacity(count);
        for _ in 0..count {
            pts.push((coords[cursor], coords[cursor + 1]));
            cursor += 2;
        }
        contours.push(Contour { pts });
    }
    contours
}

pub(crate) fn point_inside_even_odd(point: (f64, f64), polygons: &[&Contour]) -> bool {
    let (x, y) = point;
    let mut crossings = 0i32;
    for poly in polygons {
        let pts = &poly.pts;
        if pts.len() < 3 {
            continue;
        }
        for i in 0..pts.len() {
            let (x1, y1) = pts[i];
            let (x2, y2) = pts[(i + 1) % pts.len()];
            if (y1 <= y && y2 > y) || (y2 <= y && y1 > y) {
                let t = (y - y1) / (y2 - y1);
                let x_cross = x1 + t * (x2 - x1);
                if x_cross > x {
                    crossings += 1;
                }
            }
        }
    }
    crossings % 2 == 1
}

pub(crate) fn simplify_rdp(polygon: &[(f64, f64)], epsilon: f64, closed: bool) -> Vec<(f64, f64)> {
    if polygon.len() <= 3 || epsilon <= 0.0 {
        return polygon.to_vec();
    }
    let last = polygon[polygon.len() - 1];
    let first = polygon[0];
    let is_closed = closed && (last.0 - first.0).hypot(last.1 - first.1) < epsilon.max(1e-9);
    let mut open: Vec<(f64, f64)> = if is_closed {
        polygon[..polygon.len() - 1].to_vec()
    } else {
        polygon.to_vec()
    };
    if open.len() <= 3 {
        return polygon.to_vec();
    }
    open.push(open[0]);
    let mut simplified = rdp_open(&open, epsilon);
    if simplified.len() < 3 {
        return polygon.to_vec();
    }
    if is_closed {
        let (fx, fy) = simplified[0];
        let (lx, ly) = simplified[simplified.len() - 1];
        if (fx - lx).hypot(fy - ly) > 1e-9 {
            simplified.push((fx, fy));
        }
    }
    simplified
}

pub(crate) fn rdp_open(points: &[(f64, f64)], epsilon: f64) -> Vec<(f64, f64)> {
    if points.len() <= 2 {
        return points.to_vec();
    }
    let mut max_distance = 0.0;
    let mut index = 0usize;
    let end = points.len() - 1;
    for i in 1..end {
        let distance = perpendicular_distance(points[i], points[0], points[end]);
        if distance > max_distance {
            max_distance = distance;
            index = i;
        }
    }
    if max_distance <= epsilon {
        return vec![points[0], points[end]];
    }
    let left = rdp_open(&points[..=index], epsilon);
    let right = rdp_open(&points[index..], epsilon);
    let mut out = left;
    out.pop();
    out.extend(right);
    out
}

pub(crate) fn perpendicular_distance(point: (f64, f64), start: (f64, f64), end: (f64, f64)) -> f64 {
    let dx = end.0 - start.0;
    let dy = end.1 - start.1;
    let len_sq = dx * dx + dy * dy;
    if len_sq < 1e-18 {
        return (point.0 - start.0).hypot(point.1 - start.1);
    }
    let t = ((point.0 - start.0) * dx + (point.1 - start.1) * dy) / len_sq;
    let proj_x = start.0 + t * dx;
    let proj_y = start.1 + t * dy;
    (point.0 - proj_x).hypot(point.1 - proj_y)
}

pub(crate) fn pack_contours(contours: &[Contour]) -> (Vec<f64>, Vec<u32>) {
    let mut coords = Vec::new();
    let mut lengths = Vec::with_capacity(contours.len());
    for contour in contours {
        lengths.push(contour.pts.len() as u32);
        for (x, y) in &contour.pts {
            coords.push(*x);
            coords.push(*y);
        }
    }
    (coords, lengths)
}

pub(crate) fn bounds(contours: &[Contour]) -> (f64, f64, f64, f64) {
    let refs: Vec<&Contour> = contours.iter().collect();
    bounds_refs(&refs)
}

pub(crate) fn bounds_refs(contours: &[&Contour]) -> (f64, f64, f64, f64) {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for contour in contours {
        for (x, y) in &contour.pts {
            min_x = min_x.min(*x);
            min_y = min_y.min(*y);
            max_x = max_x.max(*x);
            max_y = max_y.max(*y);
        }
    }
    (min_x, min_y, max_x, max_y)
}

pub(crate) fn polygon_area(polygon: &[(f64, f64)]) -> f64 {
    if polygon.len() < 3 {
        return 0.0;
    }
    let mut sum = 0.0;
    for i in 0..polygon.len() {
        let (x1, y1) = polygon[i];
        let (x2, y2) = polygon[(i + 1) % polygon.len()];
        sum += x1 * y2 - x2 * y1;
    }
    sum.abs() / 2.0
}

pub(crate) fn signed_area(polygon: &[(f64, f64)]) -> f64 {
    if polygon.len() < 3 {
        return 0.0;
    }
    let mut sum = 0.0;
    for i in 0..polygon.len() {
        let (x1, y1) = polygon[i];
        let (x2, y2) = polygon[(i + 1) % polygon.len()];
        sum += x1 * y2 - x2 * y1;
    }
    sum / 2.0
}

pub(crate) fn point_in_contour(point: (f64, f64), polygon: &[(f64, f64)]) -> bool {
    let (px, py) = point;
    let mut inside = false;
    let mut j = polygon.len() - 1;
    for i in 0..polygon.len() {
        let (xi, yi) = polygon[i];
        let (xj, yj) = polygon[j];
        if (yi > py) != (yj > py) {
            let x_cross = xi + ((py - yi) / (yj - yi)) * (xj - xi);
            if x_cross > px {
                inside = !inside;
            }
        }
        j = i;
    }
    inside
}

pub(crate) fn orient_for_inset(contours: &[Contour], compound: bool) -> Vec<Contour> {
    if !compound || contours.len() <= 1 {
        return contours
            .iter()
            .map(|c| {
                let mut pts = c.pts.clone();
                if signed_area(&pts) < 0.0 {
                    pts.reverse();
                }
                Contour { pts }
            })
            .collect();
    }

    let areas: Vec<f64> = contours.iter().map(|c| signed_area(&c.pts).abs()).collect();
    let mut parent = vec![-1i32; contours.len()];
    for i in 0..contours.len() {
        let probe = contours[i].pts[0];
        let mut best_parent = -1i32;
        let mut best_area = f64::INFINITY;
        for j in 0..contours.len() {
            if j == i || contours[j].pts.len() < 3 || areas[j] <= areas[i] {
                continue;
            }
            if !point_in_contour(probe, &contours[j].pts) {
                continue;
            }
            if areas[j] < best_area {
                best_parent = j as i32;
                best_area = areas[j];
            }
        }
        parent[i] = best_parent;
    }

    contours
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let mut depth = 0i32;
            let mut current = parent[i];
            while current != -1 {
                depth += 1;
                current = parent[current as usize];
            }
            let want_outer = depth % 2 == 0;
            let is_ccw = signed_area(&c.pts) > 0.0;
            let mut pts = c.pts.clone();
            if is_ccw != want_outer {
                pts.reverse();
            }
            Contour { pts }
        })
        .collect()
}

pub(crate) fn decode_polylines(coords: &[f64], lengths: &[u32], min_len: usize) -> Vec<Vec<(f64, f64)>> {
    let mut lines = Vec::new();
    let mut cursor = 0usize;
    for &len in lengths {
        let count = len as usize;
        let next = cursor + count * 2;
        if count < min_len || next > coords.len() {
            break;
        }
        let mut pts = Vec::with_capacity(count);
        for _ in 0..count {
            pts.push((coords[cursor], coords[cursor + 1]));
            cursor += 2;
        }
        lines.push(pts);
    }
    lines
}

pub(crate) fn round_trip_pts(pts: &[(f64, f64)]) -> Vec<(f64, f64)> {
    pts.iter()
        .map(|(x, y)| {
            (
                js_round(x * SCALE) as f64 / SCALE,
                js_round(y * SCALE) as f64 / SCALE,
            )
        })
        .collect()
}

/// Open round-cap buffer. Closed centerlines are still offset as open strokes;
/// the caller only uses the closed flag to group rings.
pub(crate) fn buffer_open_stroke(pts: &[(f64, f64)], radius: f64) -> Vec<Contour> {
    if pts.len() < 2 || radius <= 0.0 {
        return Vec::new();
    }
    let (coords, lengths) = pack_contours(&[Contour { pts: pts.to_vec() }]);
    let arc = (radius * SCALE * 0.04).max(0.0);
    let arc = js_round(arc).max(1) as f64 / SCALE;
    let (out_coords, out_lengths) = offset_paths(&coords, &lengths, radius, arc, true, 2, 3);
    decode_contours(&out_coords, &out_lengths)
}

pub(crate) fn pack_lines(lines: &[Vec<(f64, f64)>]) -> (Vec<f64>, Vec<u32>) {
    let mut coords = Vec::new();
    let mut lengths = Vec::new();
    for line in lines {
        lengths.push(line.len() as u32);
        for (x, y) in line {
            coords.push(*x);
            coords.push(*y);
        }
    }
    (coords, lengths)
}

pub(crate) fn contours_of(lines: &[Vec<(f64, f64)>]) -> Vec<Contour> {
    lines
        .iter()
        .filter(|line| line.len() >= 3)
        .map(|pts| Contour { pts: pts.clone() })
        .collect()
}

pub(crate) fn union_contours(group: &[Contour]) -> Vec<Contour> {
    if group.is_empty() {
        return Vec::new();
    }
    if group.len() == 1 {
        return vec![Contour {
            pts: round_trip_pts(&group[0].pts),
        }];
    }
    let (coords, lengths) = pack_contours(group);
    let (union_coords, union_lengths) = union_paths(&coords, &lengths, false);
    decode_contours(&union_coords, &union_lengths)
}

pub(crate) fn clone_contour(contour: &Contour) -> Contour {
    Contour {
        pts: contour.pts.clone(),
    }
}

pub(crate) fn min_dimension(pts: &[(f64, f64)]) -> f64 {
    if pts.is_empty() {
        return 0.0;
    }
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for (x, y) in pts {
        min_x = min_x.min(*x);
        min_y = min_y.min(*y);
        max_x = max_x.max(*x);
        max_y = max_y.max(*y);
    }
    (max_x - min_x).min(max_y - min_y)
}

pub(crate) fn ring_is_significant(pts: &[(f64, f64)], pitch: f64, allow_small: bool) -> bool {
    if pts.len() < 3 {
        return false;
    }
    let min_dim = min_dimension(pts);
    let area = polygon_area(pts);
    if allow_small {
        min_dim > 1e-9 && area > pitch * pitch * 0.001
    } else {
        min_dim >= pitch * 0.32 && area >= pitch * pitch * 0.04
    }
}

pub(crate) fn keep_significant(contours: &[Contour], pitch: f64, allow_small: bool) -> Vec<Contour> {
    contours
        .iter()
        .filter(|contour| ring_is_significant(&contour.pts, pitch, allow_small))
        .map(clone_contour)
        .collect()
}

pub(crate) fn offset_contours(contours: &[Contour], delta: f64) -> Vec<Contour> {
    let kept: Vec<Contour> = contours
        .iter()
        .filter(|contour| contour.pts.len() >= 3)
        .map(clone_contour)
        .collect();
    if kept.is_empty() {
        return Vec::new();
    }
    let (coords, lengths) = pack_contours(&kept);
    let (out_coords, out_lengths) = offset_paths(&coords, &lengths, delta, 0.0, false, 3, 3);
    decode_contours(&out_coords, &out_lengths)
}

pub(crate) fn difference_contours(subject: &[Contour], clip: &[Contour]) -> Vec<Contour> {
    let subject: Vec<Contour> = subject
        .iter()
        .filter(|contour| contour.pts.len() >= 3)
        .map(clone_contour)
        .collect();
    if subject.is_empty() {
        return Vec::new();
    }
    let clip: Vec<Contour> = clip
        .iter()
        .filter(|contour| contour.pts.len() >= 3)
        .map(clone_contour)
        .collect();
    if clip.is_empty() {
        return subject
            .into_iter()
            .map(|contour| Contour {
                pts: round_trip_pts(&contour.pts),
            })
            .collect();
    }
    let (subject_coords, subject_lengths) = pack_contours(&subject);
    let (clip_coords, clip_lengths) = pack_contours(&clip);
    let (coords, lengths) =
        difference_paths(&subject_coords, &subject_lengths, &clip_coords, &clip_lengths);
    decode_contours(&coords, &lengths)
}

pub(crate) fn close_ring(pts: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let mut closed = pts.to_vec();
    if closed.len() >= 3 {
        let (fx, fy) = closed[0];
        let (lx, ly) = closed[closed.len() - 1];
        if (fx - lx).hypot(fy - ly) > 1e-6 {
            closed.push((fx, fy));
        }
    }
    closed
}

pub(crate) fn union_even_odd(group: &[Contour]) -> Vec<Contour> {
    let kept: Vec<Contour> = group
        .iter()
        .filter(|contour| contour.pts.len() >= 3)
        .cloned()
        .collect();
    if kept.is_empty() {
        return Vec::new();
    }
    let (coords, lengths) = pack_contours(&kept);
    let (out_coords, out_lengths) = union_paths(&coords, &lengths, true);
    decode_contours(&out_coords, &out_lengths)
}

pub(crate) fn contour_groups(coords: &[f64], lengths: &[u32], counts: &[u32]) -> Vec<Vec<Contour>> {
    let all = decode_contours(coords, lengths);
    let mut groups = Vec::new();
    let mut cursor = 0usize;
    for &count in counts {
        let n = count as usize;
        if cursor + n > all.len() {
            break;
        }
        groups.push(all[cursor..cursor + n].iter().cloned().collect());
        cursor += n;
    }
    groups
}

pub(crate) fn push_closed(coords: &mut Vec<f64>, lengths: &mut Vec<u32>, contour: &Contour) {
    if contour.pts.len() < 3 {
        return;
    }
    let closed = close_ring(&contour.pts);
    lengths.push(closed.len() as u32);
    for (x, y) in closed {
        coords.push(x);
        coords.push(y);
    }
}

pub(crate) fn path_at(coords: &[f64], lengths: &[u32], index: usize) -> Vec<(f64, f64)> {
    let mut cursor = 0usize;
    for (i, &len) in lengths.iter().enumerate() {
        let count = len as usize;
        let next = cursor + count * 2;
        if next > coords.len() {
            return Vec::new();
        }
        if i == index {
            let mut points = Vec::with_capacity(count);
            for k in 0..count {
                points.push((coords[cursor + k * 2], coords[cursor + k * 2 + 1]));
            }
            return points;
        }
        cursor = next;
    }
    Vec::new()
}

pub(crate) fn decode_offset_paths(coords: &[f64], lengths: &[u32]) -> Vec<Vec<(f64, f64)>> {
    let mut paths = Vec::new();
    let mut cursor = 0usize;
    for &len in lengths {
        let count = len as usize;
        let next = cursor + count * 2;
        if next > coords.len() {
            break;
        }
        let mut points = Vec::with_capacity(count);
        for _ in 0..count {
            points.push((coords[cursor], coords[cursor + 1]));
            cursor += 2;
        }
        paths.push(points);
    }
    paths
}

