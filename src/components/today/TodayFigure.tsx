import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { GarmentSticker } from "@/components/LookBoard";
import { savedFabric, saveFabric } from "@/lib/fabric-store";
import { FigureStage } from "@/lib/figure";
import { plainFabric, readFabric, type Fabric } from "@/lib/figure-fabric";
import type { FigureLook } from "@/lib/figure-look";
import { lookFor } from "@/lib/made-for";
import { stickerPath } from "@/lib/stickers";
import { supabase } from "@/lib/supabase";
import type { ClothingItem } from "@/lib/wardrobe";

async function loadFabric(item: ClothingItem): Promise<Fabric> {
  const path = stickerPath(item);
  if (!path) return plainFabric(item);
  const saved = await savedFabric(path, item);
  if (saved) return saved;
  try {
    const blob = path.startsWith("http")
      ? await fetch(path).then((r) => (r.ok ? r.blob() : null))
      : (await supabase.storage.from("wardrobe").download(path)).data;
    if (!blob) return plainFabric(item);
    const image = await createImageBitmap(blob);
    try {
      const fabric = readFabric(image, item, path === item.refined_image_url);
      void saveFabric(path, item, fabric);
      return fabric;
    } finally {
      image.close();
    }
  } catch {
    return plainFabric(item); // The labelled colour still dresses the figure.
  }
}

/** The last stage, kept when its page closes, so that coming back to it takes no time. */
let parked: { stage: FigureStage; canvas: HTMLCanvasElement; pixel: boolean } | null = null;

/** The stage on the page now. */
let showing: FigureStage | null = null;
/** The character on the page as a picture, for sharing. */
export const pictureOfFigure = (width: number, height: number, angle: number) =>
  showing?.picture(width, height, angle) ?? null;

function takeStage(pixel: boolean) {
  const kept = parked;
  parked = null;
  if (kept?.pixel === pixel && !kept.stage.lost) return kept;
  kept?.stage.dispose();
  // Edge smoothing is fixed when a canvas is created, so each style needs its own.
  const canvas = document.createElement("canvas");
  canvas.className = "absolute inset-0 transition-opacity duration-300";
  canvas.style.imageRendering = pixel ? "pixelated" : "auto";
  canvas.style.opacity = "0";
  return { stage: new FigureStage(canvas, pixel, () => {}), canvas, pixel };
}

export default function TodayFigure({
  items,
  look: own,
  model,
  className = "",
}: {
  items: ClothingItem[];
  /** The person's own character. Men's or women's clothes may put the other model in it. */
  look: FigureLook;
  /** Chosen for this outfit, whatever its clothes say. */
  model?: FigureLook["body"] | null;
  className?: string;
}) {
  const look = useMemo(() => lookFor(own, items, model), [own, items, model]);
  const place = useRef<HTMLDivElement>(null);
  const stage = useRef<FigureStage | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);
  const drag = useRef({ x: 0, at: 0, speed: 0 });
  const outfit = JSON.stringify(items.map((i) => [i.id, stickerPath(i), i.color, i.category]));
  const { data: fabrics } = useQuery({
    queryKey: ["fabrics", outfit],
    staleTime: Infinity,
    queryFn: () => Promise.all(items.map(loadFabric)),
  });

  // Before the page is shown, so that a kept figure is there in the first frame.
  useLayoutEffect(() => {
    let lost = false;
    try {
      const here = takeStage(look.pixel);
      place.current!.append(here.canvas);
      stage.current = showing = here.stage;
      canvas.current = here.canvas;
      here.stage.wake(() => {
        lost = true;
        setFailed(true);
      });
      return () => {
        here.stage.rest();
        here.canvas.remove();
        stage.current = null;
        if (showing === here.stage) showing = null;
        if (lost) return here.stage.dispose();
        parked?.stage.dispose();
        parked = here;
      };
    } catch {
      setFailed(true);
      return;
    }
  }, [look.pixel]);
  useEffect(() => {
    const now = stage.current;
    if (fabrics && now)
      void now
        .dress(
          items.map((item, i) => ({ item, fabric: fabrics[i]! })),
          look,
          outfit,
        )
        .then(() => {
          if (canvas.current && now.wears(outfit, look)) canvas.current.style.opacity = "1";
        });
  }, [items, outfit, fabrics, look]);

  if (failed)
    return (
      <div className={`grid grid-cols-2 gap-3 p-4 ${className}`}>
        {items.slice(0, 4).map((item) => (
          <span key={item.id} className="min-h-0">
            <GarmentSticker item={item} />
          </span>
        ))}
      </div>
    );
  return (
    <div
      ref={place}
      className={`relative cursor-grab touch-pan-y active:cursor-grabbing ${className}`}
      role="img"
      aria-label={`Character wearing ${items.map((i) => i.name).join(", ")}`}
      onPointerDown={(e) => {
        if (!e.isPrimary) return; // A second finger would make it jump.
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, at: e.timeStamp, speed: 0 };
        stage.current?.hold(true);
      }}
      onPointerMove={(e) => {
        if (!e.isPrimary || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const last = drag.current;
        const turned = (e.clientX - last.x) * 0.012;
        const now = turned / Math.max(e.timeStamp - last.at, 4);
        // Averaged over the last few moves, because a single one is jumpy.
        drag.current = { x: e.clientX, at: e.timeStamp, speed: last.speed * 0.6 + now * 0.4 };
        stage.current?.turn(turned);
      }}
      onLostPointerCapture={(e) => {
        // A finger that rested before lifting throws nothing.
        const rested = e.timeStamp - drag.current.at > 60;
        stage.current?.hold(false, rested ? 0 : drag.current.speed);
      }}
    />
  );
}
