// sin, cos, atan2, acos and hypot that give the same bits in every browser. Engines round their
// own versions differently, and in co-op one last digit is enough to split a battle. These use
// only + - * / sqrt and floor, which IEEE 754 fixes exactly (polynomials from fdlibm).
// Installed over Math only while a co-op battle is on, so solo battles stay as they were.

const PORTABLE_MATH = (() => {
  const { sqrt, floor } = Math, HALF_PI_HI = 1.57079632673412561417, HALF_PI_LO = 6.07710050650619224932e-11;
  const nearZeroSin = x => {
    const z = x * x;
    return x + x * z * (-1.66666666666666324348e-1 + z * (8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4
      + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)))));
  };
  const nearZeroCos = x => {
    const z = x * x;
    return 1 - (z * 0.5 - z * z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5
      + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 - z * 1.13596475577881948265e-11))))));
  };
  // `quarter` 0 for sine, 1 for cosine: a quarter turn apart.
  const wave = (x, quarter) => {
    const n = floor(x / (HALF_PI_HI + HALF_PI_LO) + 0.5), r = x - n * HALF_PI_HI - n * HALF_PI_LO, q = (((n + quarter) % 4) + 4) % 4;
    return q === 0 ? nearZeroSin(r) : q === 1 ? nearZeroCos(r) : q === 2 ? -nearZeroSin(r) : -nearZeroCos(r);
  };
  const ATAN = [3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1,
    9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2,
    4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2];
  const smallAtan = x => {
    const z = x * x;
    let s = 0;
    for (let i = ATAN.length - 1; i >= 0; i--) s = ATAN[i] + z * s;
    return x - x * z * s;
  };
  const atan = v => {
    const x = v < 0 ? -v : v;
    const a = x < 0.4375 ? smallAtan(x) : x < 0.6875 ? 0.46364760900080609352 + smallAtan((2 * x - 1) / (2 + x))
      : x < 1.1875 ? 0.78539816339744827900 + smallAtan((x - 1) / (x + 1))
      : x < 2.4375 ? 0.98279372324732905408 + smallAtan((x - 1.5) / (1 + 1.5 * x)) : 1.57079632679489655800 + smallAtan(-1 / x);
    return v < 0 ? -a : a;
  };
  const atan2 = (y, x) => {
    if (y === 0) return x < 0 || Object.is(x, -0) ? (Object.is(y, -0) ? -PI : PI) : y;
    if (x === 0) return y > 0 ? PI / 2 : -PI / 2;
    const a = atan(y / x);
    return x > 0 ? a : y < 0 ? a - PI : a + PI;
  };
  return {
    sin: x => wave(x, 0), cos: x => wave(x, 1), atan2,
    acos: x => atan2(sqrt((1 - x) * (1 + x)), x),
    hypot: (...v) => { let sum = 0; for (const x of v) sum += x * x; return sqrt(sum); },
  };
})();
const NATIVE_MATH = Object.fromEntries(Object.keys(PORTABLE_MATH).map(k => [k, Math[k]]));
const usePortableMath = on => { Object.assign(Math, on ? PORTABLE_MATH : NATIVE_MATH); };
