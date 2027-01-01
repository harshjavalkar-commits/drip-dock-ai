import type { ReactNode } from "react";
import { PIECE, wasOpened } from "@/lib/feel";
import { cn } from "@/lib/utils";

/**
 * The picture in a tile that opens a piece. It grows into the piece's page, and the page shrinks
 * back into it. `place` tells apart two tiles of the same piece on one screen.
 */
export function PieceTile({
  place,
  id,
  className,
  children,
}: {
  place: string;
  id: string;
  className?: string;
  children: ReactNode;
}) {
  const tile = `${place}:${id}`;
  return (
    <span data-tile={tile} className={cn(className, wasOpened(tile) && PIECE)}>
      {children}
    </span>
  );
}
