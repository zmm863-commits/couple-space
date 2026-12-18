// SPDX-License-Identifier: AGPL-3.0-only
// 轻量装饰层：几片慢速飘落的爱心/花瓣/小星星（纯 CSS 动画，不拦截指针，降低动效设置下关闭）
const PETALS = [
  { l: 6, d: 0, t: 15, s: 14, k: "heart", o: 0.5 },
  { l: 18, d: 5, t: 19, s: 10, k: "petal", o: 0.5 },
  { l: 31, d: 2, t: 17, s: 8, k: "spark", o: 0.6 },
  { l: 43, d: 8, t: 21, s: 13, k: "heart", o: 0.42 },
  { l: 57, d: 3, t: 16, s: 9, k: "petal", o: 0.5 },
  { l: 69, d: 10, t: 20, s: 15, k: "heart", o: 0.38 },
  { l: 82, d: 6, t: 18, s: 10, k: "spark", o: 0.55 },
  { l: 92, d: 1, t: 22, s: 12, k: "petal", o: 0.44 },
];

const SHAPES = {
  heart: <path d="M12 21s-8-5-8-11a4.6 4.6 0 0 1 8-2.9A4.6 4.6 0 0 1 20 10c0 6-8 11-8 11z" fill="currentColor" />,
  petal: <path d="M12 2c4.4 4.6 7 7.8 7 12.2A7 7 0 0 1 5 14.2C5 9.8 7.6 6.6 12 2z" fill="currentColor" />,
  spark: <path d="M12 2.5l2.1 6.3 6.4 2.2-6.4 2.2L12 19.5l-2.1-6.3L3.5 11l6.4-2.2z" fill="currentColor" />,
};

export function Petals() {
  return (
    <div className="petals" aria-hidden="true">
      {PETALS.map((p, i) => (
        <span
          key={i}
          className={`petal petal-${p.k}`}
          style={{
            left: `${p.l}%`,
            width: p.s,
            height: p.s,
            animationDelay: `${p.d}s`,
            animationDuration: `${p.t}s`,
            "--petal-opacity": p.o,
          }}
        >
          <svg viewBox="0 0 24 24" focusable="false" aria-hidden="true">
            {SHAPES[p.k]}
          </svg>
        </span>
      ))}
    </div>
  );
}
