/** Empty hangers on a rail, for a wardrobe with nothing in it. Decorative. */
export function EmptyHangers({ count = 3 }: { count?: number }) {
  return (
    <div aria-hidden className="w-full max-w-64">
      <div className="h-1.5 rounded-full bg-primary" />
      <div className="flex justify-center gap-3 px-4">
        {Array.from({ length: count }, (_, i) => (
          <svg
            key={i}
            viewBox="0 0 120 80"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="-mt-2 h-12 w-18 text-clay"
            style={{ transform: `rotate(${(i % 2 ? 1 : -1) * (1 + i * 0.6)}deg)` }}
          >
            <path d="M60 26c-5 0-8-3.2-8-7.2S55 12 60 12s8 3 8 6.8c0 3.6-2.600 5-5 6.200-2 1-3 2-3 3.600V32" />
            <path d="M60 32 14 60a3.600 3.600 0 0 0 2 6.600h88a3.600 3.600 0 0 0 2-6.600L60 32Z" />
          </svg>
        ))}
      </div>
    </div>
  );
}
