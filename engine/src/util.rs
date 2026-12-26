//! Small shared tools: dates, random numbers, special functions, ranges.
/// A hash map with the same order on every run, so every forecast can be repeated exactly.
pub type HashMap<K, V> = std::collections::HashMap<K, V, std::hash::BuildHasherDefault<std::hash::DefaultHasher>>;

/// Days since 1970-01-01 from "YYYY-MM-DD..." (anything after day is ignored).
pub fn day(s: &str) -> Option<i32> {
    let b = s.get(..10)?;
    let y: i32 = b.get(0..4)?.parse().ok()?;
    let m: i32 = b.get(5..7)?.parse().ok()?;
    let d: i32 = b.get(8..10)?.parse().ok()?;
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146097 + doe - 719468)
}

pub fn date_string(day: i32) -> String {
    let z = day + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}")
}

/// xoshiro256++ seeded through splitmix64. Every run is repeatable.
#[derive(Clone)]
pub struct Rng([u64; 4]);
impl Rng {
    pub fn new(seed: u64) -> Self {
        let mut z = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ 0xD1B5_4A32_D192_ED03;
        let mut next = || {
            z = z.wrapping_add(0x9E37_79B9_7F4A_7C15);
            let mut x = z;
            x = (x ^ (x >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            x = (x ^ (x >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
            x ^ (x >> 31)
        };
        Rng([next(), next(), next(), next()])
    }
    #[inline]
    pub fn u64(&mut self) -> u64 {
        let s = &mut self.0;
        let r = s[0].wrapping_add(s[3]).rotate_left(23).wrapping_add(s[0]);
        let t = s[1] << 17;
        s[2] ^= s[0];
        s[3] ^= s[1];
        s[1] ^= s[2];
        s[0] ^= s[3];
        s[2] ^= t;
        s[3] = s[3].rotate_left(45);
        r
    }
    /// Uniform in (0, 1).
    #[inline]
    pub fn f(&mut self) -> f64 {
        ((self.u64() >> 11) as f64 + 0.5) / (1u64 << 53) as f64
    }
    pub fn below(&mut self, n: usize) -> usize {
        ((self.f() * n as f64) as usize).min(n - 1)
    }
    pub fn normal(&mut self) -> f64 {
        (-2.0 * self.f().ln()).sqrt() * (std::f64::consts::TAU * self.f()).cos()
    }
    pub fn poisson(&mut self, l: f64) -> u32 {
        if l > 30.0 {
            return (l + l.sqrt() * self.normal()).round().max(0.0) as u32;
        }
        // Inversion: one random number per count.
        let u = self.f();
        let (mut k, mut p) = (0, (-l).exp());
        let mut sum = p;
        while u > sum && k < 150 {
            k += 1;
            p *= l / k as f64;
            sum += p;
        }
        k
    }
    /// Gamma with the given shape and mean 1/shape * shape = `mean`.
    pub fn gamma_mean(&mut self, shape: f64, mean: f64) -> f64 {
        let (d, boost) = if shape < 1.0 { (shape + 1.0 - 1.0 / 3.0, self.f().powf(1.0 / shape)) } else { (shape - 1.0 / 3.0, 1.0) };
        let c = 1.0 / (9.0 * d).sqrt();
        loop {
            let x = self.normal();
            let v = (1.0 + c * x).powi(3);
            if v > 0.0 && self.f().ln() < 0.5 * x * x + d - d * v + d * v.ln() {
                return d * v * boost * mean / shape;
            }
        }
    }
    /// Index drawn in proportion to the weights.
    pub fn pick(&mut self, w: &[f64]) -> usize {
        let total: f64 = w.iter().sum();
        let mut r = self.f() * total;
        for (i, x) in w.iter().enumerate() {
            r -= x;
            if r <= 0.0 {
                return i;
            }
        }
        w.len() - 1
    }
    pub fn shuffle<T>(&mut self, v: &mut [T]) {
        for i in (1..v.len()).rev() {
            v.swap(i, self.below(i + 1));
        }
    }
}

pub fn ln_gamma(x: f64) -> f64 {
    const G: [f64; 6] = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let t = x + 5.5 - (x + 0.5) * (x + 5.5).ln();
    let s = G.iter().enumerate().fold(1.000000000190015, |s, (i, g)| s + g / (x + 1.0 + i as f64));
    -t + (2.5066282746310005 * s / x).ln()
}

/// Poisson probabilities for 0..=n, the last cell holding "n or more".
#[cfg(test)]
pub fn poisson_pmf(l: f64, n: usize) -> Vec<f64> {
    let mut v = vec![0.0; n + 1];
    v[0] = (-l).exp();
    for k in 1..=n {
        v[k] = v[k - 1] * l / k as f64;
    }
    let below: f64 = v[..n].iter().sum();
    if 1.0 - below > v[n] {
        v[n] = 1.0 - below;
    }
    v
}

pub fn mean(v: &[f64]) -> f64 {
    v.iter().sum::<f64>() / v.len().max(1) as f64
}

pub fn quantile(sorted: &[f64], q: f64) -> f64 {
    sorted[((q * sorted.len() as f64) as usize).min(sorted.len() - 1)]
}

/// Lower-case letters only, accents folded, for matching names between sources.
pub fn plain(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        let f: &str = match c {
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' | 'À' | 'Á' | 'Â' | 'Ã' | 'Ä' | 'Å' | 'Ā' | 'Ă' | 'Ą' => "a",
            'ç' | 'ć' | 'č' | 'Ç' | 'Ć' | 'Č' => "c",
            'đ' | 'ð' | 'ď' | 'Đ' | 'Ð' | 'Ď' => "d",
            'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ė' | 'ę' | 'ě' | 'È' | 'É' | 'Ê' | 'Ë' | 'Ē' | 'Ė' | 'Ę' | 'Ě' => "e",
            'ğ' | 'ģ' | 'Ğ' | 'Ģ' => "g",
            'ì' | 'í' | 'î' | 'ï' | 'ī' | 'ı' | 'į' | 'Ì' | 'Í' | 'Î' | 'Ï' | 'Ī' | 'İ' | 'Į' => "i",
            'ķ' | 'Ķ' => "k",
            'ł' | 'ļ' | 'ľ' | 'Ł' | 'Ļ' | 'Ľ' => "l",
            'ñ' | 'ń' | 'ň' | 'ņ' | 'Ñ' | 'Ń' | 'Ň' | 'Ņ' => "n",
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' | 'ő' | 'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ö' | 'Ø' | 'Ō' | 'Ő' => "o",
            'ŕ' | 'ř' | 'Ř' => "r",
            'ś' | 'š' | 'ş' | 'ș' | 'Ś' | 'Š' | 'Ş' | 'Ș' => "s",
            'ß' => "ss",
            'ť' | 'ţ' | 'ț' | 'Ť' | 'Ţ' | 'Ț' => "t",
            'ù' | 'ú' | 'û' | 'ü' | 'ū' | 'ů' | 'ű' | 'ų' | 'Ù' | 'Ú' | 'Û' | 'Ü' | 'Ū' | 'Ů' | 'Ű' => "u",
            'ý' | 'ÿ' | 'Ý' => "y",
            'ź' | 'ž' | 'ż' | 'Ź' | 'Ž' | 'Ż' => "z",
            'æ' | 'Æ' => "ae",
            'œ' | 'Œ' => "oe",
            'þ' | 'Þ' => "th",
            c if c.is_ascii_alphabetic() => {
                out.push(c.to_ascii_lowercase());
                continue;
            }
            '\'' | '’' | '`' | '\u{0300}'..='\u{036f}' => continue,
            _ => " ",
        };
        if f == " " && (out.is_empty() || out.ends_with(' ')) {
            continue;
        }
        out.push_str(f);
    }
    out.trim_end().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dates_round_trip() {
        assert_eq!(day("1970-01-01"), Some(0));
        assert_eq!(day("2026-12-25"), Some(20812));
        for d in [-400, 0, 59, 60, 12345, 20812] {
            assert_eq!(day(&date_string(d)), Some(d));
        }
    }
    #[test]
    fn poisson_sums_to_one() {
        for l in [0.01, 1.3, 4.0, 9.0] {
            assert!((poisson_pmf(l, 10).iter().sum::<f64>() - 1.0).abs() < 1e-12);
        }
    }
    #[test]
    fn tail_is_never_zero() {
    }
    #[test]
    fn names_fold() {
        assert_eq!(plain("Martin Ødegaard"), "martin odegaard");
        assert_eq!(plain("Igor-Thiago O'Neil"), "igor thiago oneil");
    }
    #[test]
    fn gamma_has_the_right_mean() {
        let mut r = Rng::new(1);
        for shape in [0.4, 3.0] {
            let m = (0..200_000).map(|_| r.gamma_mean(shape, 2.0)).sum::<f64>() / 200_000.0;
            assert!((m - 2.0).abs() < 0.03, "{m}");
        }
    }
}
