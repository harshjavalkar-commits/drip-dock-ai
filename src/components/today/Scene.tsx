import { useId } from "react";
import type { Weather } from "@/lib/weather";

/** Dark enough to need light text and icons on top. */
export const isNight = (hour: number) => hour < 6 || hour >= 19;

/** The illustration behind the character. It shows today's sky, and the time of day. */
export function Scene({
  weather,
  hour,
  low,
}: {
  weather: Weather | null;
  hour: number;
  /** Puts the sun or moon lower, out of the way of a clock. */
  low?: boolean;
}) {
  const id = useId();
  const night = isNight(hour);
  const dusk = !night && hour >= 17;
  const sky = weather?.sky ?? "Clear";
  const wet = /rain|drizzle|shower|thunder/i.test(sky) && !/snow/i.test(sky);
  const snow = /snow/i.test(sky);
  const grey = wet || snow || /overcast|fog/i.test(sky);
  const clouds = grey ? 1 : /cloud/i.test(sky) ? 0.95 : 0.7;
  const c = night
    ? {
        top: "#141a3c",
        low: "#46417a",
        orb: "#f2ead0",
        hill: "#262a55",
        far: "#383a6d",
        floor: "#4d466f",
        cloud: "#5d5b8e",
      }
    : dusk
      ? {
          top: "#6d77b8",
          low: "#f6b98f",
          orb: "#fbe3a8",
          hill: "#6c5a8e",
          far: "#a5789b",
          floor: "#d79a86",
          cloud: "#fbdcc8",
        }
      : grey
        ? {
            top: "#8ea5b5",
            low: "#d3dcdc",
            orb: "#eef0e8",
            hill: "#6f8a92",
            far: "#9bb0b4",
            floor: snow ? "#f1f4f3" : "#b9b7ab",
            cloud: "#eef1f0",
          }
        : {
            top: "#5fb3cf",
            low: "#dcefe4",
            orb: "#fbe9ac",
            hill: "#4f9285",
            far: "#8cbfb4",
            floor: "#efd5ac",
            cloud: "#fffaf0",
          };
  return (
    <svg
      viewBox="0 0 300 400"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden
      className="absolute inset-0 h-full w-full"
    >
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c.top} />
          <stop offset=".78" stopColor={c.low} />
        </linearGradient>
      </defs>
      <rect width="300" height="400" fill={`url(#${id}s)`} />
      {night &&
        [
          [38, 52],
          [92, 28],
          [224, 40],
          [266, 88],
          [60, 118],
          [250, 150],
          [140, 20],
          [22, 178],
        ].map(([x, y], i) => (
          <path
            key={i}
            d={`M${x} ${y! - 5}l1.3 3.7 3.7 1.3-3.7 1.3-1.3 3.7-1.3-3.7-3.7-1.3 3.7-1.3z`}
            fill="#fdf6dc"
            opacity={i % 2 ? 0.55 : 0.95}
          />
        ))}
      {!grey && (
        <circle
          cx="150"
          cy={low ? 192 : 150}
          r={night ? 62 : 82}
          fill={c.orb}
          opacity={night ? 0.92 : 1}
        />
      )}
      <g fill={c.cloud} opacity={clouds}>
        <path d="M-14 122a22 22 0 0 1 32-19 30 30 0 0 1 55 5 19 19 0 0 1 17 25H-14z" />
        <path d="M206 92a17 17 0 0 1 25-14 25 25 0 0 1 46 4 18 18 0 0 1 28 22h-99z" />
        {(grey || clouds > 0.9) && (
          <path d="M84 58a18 18 0 0 1 27-13 27 27 0 0 1 49 4 18 18 0 0 1 20 21H84z" />
        )}
        <path d="M222 232a13 13 0 0 1 19-11 20 20 0 0 1 36 3 13 13 0 0 1 12 17h-67z" opacity=".8" />
      </g>
      <path
        d="M0 292V268h14v-22h16v14h12v-32h9v-9h4v9h9v28h14v-14h18v22h16v-36h20v28h14v-16h16v22h18v-42h6v-10h4v10h8v34h16v-20h20v28h14v-14h18v22h18v22z"
        fill={c.far}
      />
      <path d="M0 312c40-30 78-26 118-10s92 10 182-22v60H0z" fill={c.hill} />
      <path d="M0 330q150-26 300 0v70H0z" fill={c.floor} />
      {(wet || snow) && (
        <g className={snow ? "scene-snow" : "scene-rain"}>
          {Array.from({ length: 34 }, (_, i) => {
            const x = (i * 83) % 310;
            const y = ((i * 137) % 400) - 400;
            return [y, y + 400].map((at) =>
              snow ? (
                <circle key={at} cx={x} cy={at} r={1.6 + (i % 3)} fill="#fff" opacity=".9" />
              ) : (
                <path
                  key={at}
                  d={`M${x} ${at}l-4 17`}
                  stroke="#eaf4f8"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  opacity=".62"
                />
              ),
            );
          })}
        </g>
      )}
    </svg>
  );
}
