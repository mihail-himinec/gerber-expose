//! Board layer owned by the kernel.
//!
//! Islands stay in source units. Kerf inset goes through Clipper once per island,
//! then scanline hatch, outline, and nearest-neighbor order run without crossing
//! back into JavaScript. The result is the engrave trajectory plus a line mesh
//! the viewer can stroke without rebuilding a point object per vertex.

mod geom;
mod hatch;
mod flatten;
mod offset_rings;
mod pours;
mod feature_fill;
mod topology;

#[cfg(test)]
mod tests;
