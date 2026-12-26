//! Dense symmetric systems, small enough for plain Cholesky.

/// In-place lower Cholesky of a row-major n x n matrix. False if not positive definite.
pub fn cholesky(a: &mut [f64], n: usize) -> bool {
    for j in 0..n {
        let (top, rest) = a.split_at_mut((j + 1) * n);
        let row_j = &mut top[j * n..];
        let d = row_j[j] - row_j[..j].iter().map(|x| x * x).sum::<f64>();
        if d <= 0.0 {
            return false;
        }
        let d = d.sqrt();
        row_j[j] = d;
        let row_j = &row_j[..j];
        for row in rest.chunks_exact_mut(n) {
            let s: f64 = row[..j].iter().zip(row_j).map(|(x, y)| x * y).sum();
            row[j] = (row[j] - s) / d;
        }
    }
    true
}

/// Solves L Lt x = b in place, given the factor from `cholesky`.
pub fn solve(l: &[f64], n: usize, b: &mut [f64]) {
    for i in 0..n {
        let s: f64 = l[i * n..i * n + i].iter().zip(&*b).map(|(x, y)| x * y).sum();
        b[i] = (b[i] - s) / l[i * n + i];
    }
    for i in (0..n).rev() {
        b[i] /= l[i * n + i];
        let v = b[i];
        for k in 0..i {
            b[k] -= l[i * n + k] * v;
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn solves_a_small_system() {
        let a = [4.0, 2.0, 0.6, 2.0, 5.0, 1.0, 0.6, 1.0, 3.0];
        let mut l = a;
        assert!(super::cholesky(&mut l, 3));
        let mut x = [1.0, -2.0, 0.5];
        super::solve(&l, 3, &mut x);
        for (i, want) in [1.0, -2.0, 0.5].iter().enumerate() {
            let got: f64 = (0..3).map(|j| a[i * 3 + j] * x[j]).sum();
            assert!((got - want).abs() < 1e-12);
        }
    }
}
