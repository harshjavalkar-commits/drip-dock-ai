import { useState } from "react";
import { CATEGORIES } from "@/lib/wardrobe";
import { COMMON, typeChoices } from "@/lib/garment-types";

/** Line drawings on a 24 by 24 grid. */
const DRAWINGS: Record<string, string> = {
  "T-Shirts": "M9 4 4 6.5 2.5 11l3.5 1V20h12v-8l3.5-1L20 6.5 15 4a3 3 0 0 1-6 0Z",
  Shirts:
    "M9 3.5 5 5.5 2.5 18l3 .6L7 12v9h10v-9l1.5 6.6 3-.6L19 5.5l-4-2L12 7ZM12 7v14M9 3.5 9.5 8 12 7l2.5 1 .5-4.5",
  Polos: "M9 4 4 6.5 2.5 11l3.5 1V20h12v-8l3.5-1L20 6.5 15 4l-3 3ZM12 7v5M9 4l.5 4L12 7l2.5 1L15 4",
  Hoodies:
    "M8 6 5 7.5 2.5 18l3 .6L7 13v8h10v-8l1.5 5.6 3-.6L19 7.5 16 6M8 6a4 4 0 0 1 8 0c0 2-2 3.5-4 3.500S8 8 8 6ZM9 18l1-3h4l1 3Z",
  Sweaters:
    "M9 4 5 6 2.5 18l3 .6L7 12.500V21h10v-8.500l1.5 6.1 3-.6L19 6l-4-2a3 3 0 0 1-6 0ZM7 18.500h10",
  Jackets:
    "M9 3.5 5 5.5 2.5 17l3 .6L7 12v8h10v-8l1.5 5.6 3-.6L19 5.500l-4-2-3 7ZM12 10.500V20M9 3.5 8 8l4 2.500L16 8l-1-4.5",
  Coats:
    "M9 2.5 5.5 4.5 3.5 15l2.5.5 1-4.5-1 11h12l-1-11 1 4.5 2.5-.5-2-10.5-3.5-2-3 6ZM12 8.500V22M7 13.500h10",
  Tops: "M8 3v4c0 1.5-1 2.5-2 3v10h12V10c-1-.5-2-1.5-2-3V3M8 6c1 3 7 3 8 0",
  "Ethnic wear":
    "M9.5 2.5 6 4 3.5 14l2.5.6L7 11 6 22h12l-1-11 1 3.6 2.5-.6L18 4l-3.5-1.500a2.5 2.5 0 0 1-5 0ZM12 5v6M8.5 22v-5M15.5 22v-5",
  Jeans:
    "M6.5 2.500h11L19 21.500h-5L12 9l-2 12.500H5ZM6.3 5.500h11.400M7 5.500c0 2 1 3 2.5 3M17 5.500c0 2-1 3-2.5 3",
  Trousers: "M7 2.500h10l1.5 19H14L12 8l-2 13.500H5.500ZM6.8 5h10.4",
  Shorts: "M6 5h12l2 12h-6.500L12 11l-1.5 6H4ZM5.7 7.500h12.6",
  Skirts: "M8 4h8l4 15c-4 2-12 2-16 0ZM7.5 6.500h9M10 9l-1.5 11M14 9l1.5 11",
  Dresses:
    "M9 2.500v3C9 7 7.5 7.5 7.5 9l1.5 3-4 9c4 1.5 10 1.5 14 0l-4-9 1.5-3C16.5 7.5 15 7 15 5.500v-3M9 5c1.5 2 4.5 2 6 0M9 12h6",
  Shoes: "M3 8v8h18c0-2.5-2-3.5-4.5-4L11 8c-1 1.5-4 2-8 0ZM3 16v2h18v-2",
  Sneakers:
    "M3 7v10h18v-2c0-2-2-2.5-4-3l-6-5-2 2c-2 1-4 0-6-2ZM3 15h18M11.5 10.500l1.5-1.500M14 12l1.5-1.5",
  "Formal shoes":
    "M3 8v9h4v-1.500c3 1 7 1.5 14 1.5 0-3-2.5-3.5-5-4L10 8c-1 2-4 2-7 0ZM9 11.500l3-1.5",
  Boots: "M6 2.500h7V13c4 .5 7 1.5 7 5.500H6ZM6 18.500v2.500h14v-2.500M6 6h7",
  Sandals: "M2.5 17h19v2.500h-19ZM5 17c1-4 4-7 8-7M10 17c0-4 2-6 4-7l5 8",
};
const SHORT: Record<string, string> = {
  "T-Shirts": "T-shirt",
  Shirts: "Shirt",
  Polos: "Polo",
  Hoodies: "Hoodie",
  Sweaters: "Sweater",
  Jackets: "Jacket",
  Coats: "Coat",
  Tops: "Top",
  "Ethnic wear": "Ethnic",
  Skirts: "Skirt",
  Dresses: "Dress",
  "Formal shoes": "Formal",
};

/** Likely types as small pictures, so a wrong guess takes one tap. Every type is under More. */
export function TypePicker({
  value,
  piece,
  disabled,
  onChange,
}: {
  /** Empty when the type isn't known. */
  value: string;
  /** Names the group for screen readers. */
  piece: string;
  disabled: boolean;
  onChange: (category: string) => void;
}) {
  // Built around the first suggestion, so the pictures stay put after a tap.
  const [suggested] = useState(value);
  const choices = (suggested ? typeChoices(suggested, value) : COMMON).filter(
    (type) => DRAWINGS[type],
  );
  const all = (
    <select
      aria-label="Piece category"
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={
        choices.length
          ? "absolute inset-0 cursor-pointer opacity-0"
          : "h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-base"
      }
    >
      {!value && <option value="">Pick a type</option>}
      {CATEGORIES.map((c) => (
        <option key={c}>{c}</option>
      ))}
    </select>
  );
  if (!choices.length) return all;
  const cell = "press flex h-14 min-w-0 flex-col items-center justify-center rounded-xl";
  return (
    <div
      role="group"
      aria-label={`Type of ${piece || "this piece"}`}
      className="grid grid-cols-3 gap-1.5"
    >
      {choices.map((type) => (
        <button
          key={type}
          type="button"
          aria-pressed={type === value}
          aria-label={type}
          disabled={disabled}
          onClick={() => onChange(type)}
          className={`${cell} ${type === value ? "bg-primary text-primary-foreground" : "bg-muted"}`}
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="size-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            <path d={DRAWINGS[type]} />
          </svg>
          <span className="max-w-full truncate px-0.5 text-[11px] font-medium leading-tight">
            {SHORT[type] ?? type}
          </span>
        </button>
      ))}
      <span
        className={`${cell} relative bg-muted text-[0.8125rem] font-medium focus-within:ring-2 focus-within:ring-ring`}
      >
        More
        {all}
      </span>
    </div>
  );
}
