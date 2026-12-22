import { Pause, Play } from "lucide-react";
import { useState } from "react";
import css from "./ConnectionArt.module.css";

// The two upper arms share a stem. The shorter pair rises from either side,
// following the four open curves of the Manifold mark beyond the panel.
function branch(short: boolean, offset: number) {
  return short
    ? `M ${229 - offset} 915 C ${226 + offset} 560 95 ${452 + offset} -160 ${373 - offset * 2}`
    : `M ${340 - offset} 915 C ${350 + offset} 490 255 ${275 + offset} -155 ${68 - offset * 2}`;
}

function Branch({ short = false }: { short?: boolean }) {
  const edge = branch(short, 0);
  return (
    <g className={short ? css.outer : css.inner}>
      <path d={edge} stroke="url(#haze)" strokeWidth="60" filter="url(#soft)" />
      {[-32, -14, -5, 0, 8, 25, 50].map((offset) => (
        <path
          key={offset}
          d={branch(short, offset)}
          stroke="url(#silk)"
          strokeOpacity={1 / (1 + Math.abs(offset) / 9)}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <path
        d={edge}
        className={css.light}
        pathLength="100"
        vectorEffect="non-scaling-stroke"
      />
    </g>
  );
}

export default function ConnectionArt({ pt }: { pt: boolean }) {
  const [paused, setPaused] = useState(false);
  return (
    <div className={css.panel} data-paused={paused}>
      <svg
        className={css.lines}
        aria-hidden="true"
        fill="none"
        viewBox="0 0 680 820"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="silk" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#a697ff" stopOpacity="0" />
            <stop offset=".32" stopColor="#ccabff" stopOpacity=".72" />
            <stop offset=".62" stopColor="#faafff" stopOpacity=".46" />
            <stop offset=".9" stopColor="#9282ff" stopOpacity=".16" />
            <stop offset="1" stopColor="#8565ff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="haze" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#824aff" stopOpacity="0" />
            <stop offset=".45" stopColor="#ba71ff" stopOpacity=".28" />
            <stop offset="1" stopColor="#6334ff" stopOpacity="0" />
          </linearGradient>
          <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="27" />
          </filter>
        </defs>
        <g>
          <Branch />
          <Branch short />
        </g>
        <g transform="translate(680 0) scale(-1 1)" className={css.right}>
          <Branch />
          <Branch short />
        </g>
      </svg>
      <span className={css.brand}>Manifold</span>
      <button
        type="button"
        aria-label={
          paused
            ? pt
              ? "Retomar movimento"
              : "Resume motion"
            : pt
              ? "Pausar movimento"
              : "Pause motion"
        }
        onClick={() => setPaused(!paused)}
      >
        {paused ? (
          <Play size={16} aria-hidden="true" />
        ) : (
          <Pause size={16} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
