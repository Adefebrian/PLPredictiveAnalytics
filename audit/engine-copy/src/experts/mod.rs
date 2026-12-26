//! Models of a match. Each sees results only through `View`.
pub mod dixon_coles;
pub mod dynamic;
pub mod elo;
pub mod sequence;
pub mod trees;

/// Expected goals for each side, on the log scale.
pub type LogRates = [f64; 2];
