import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { GarmentSticker } from "@/components/LookBoard";
import { savedFabric, saveFabric } from "@/lib/fabric-store";
import { FigureStage } from "@/lib/figure";
import { plainFabric, readFabric, type Fabric } from "@/lib/figure-fabric";
import type { FigureLook } from "@/lib/figure-look";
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

export default function TodayFigure({
  items,
  look,
  className = "",
}: {
  items: ClothingItem[];
  look: FigureLook;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<FigureStage | null>(null);
  const [failed, setFailed] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const worn = useRef(items);
  const drag = useRef({ x: 0, at: 0, speed: 0 });
  const { data: fabrics } = useQuery({
    queryKey: ["fabrics", items.map((i) => [i.id, stickerPath(i), i.color, i.category])],
    staleTime: Infinity,
    queryFn: () => Promise.all(items.map(loadFabric)),
  });

  useEffect(() => {
    try {
      stage.current = new FigureStage(canvas.current!, look.pixel, () => setFailed(true));
    } catch {
      setFailed(true);
    }
    return () => {
      stage.current?.dispose();
      stage.current = null;
    };
  }, [look.pixel]);
  useEffect(() => {
    if (fabrics)
      void stage.current
        ?.dress(
          items.map((item, i) => ({ item, fabric: fabrics[i]! })),
          look,
          worn.current !== items,
        )
        .then(() => setDrawn(true));
    // A new look for the same outfit, such as another hair colour, comes without the twirl.
    worn.current = items;
  }, [items, fabrics, look]);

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
    >
      <canvas
        key={String(look.pixel)} // Edge smoothing is fixed when a canvas is created.
        ref={canvas}
        className="absolute inset-0 transition-opacity duration-300"
        style={{ imageRendering: look.pixel ? "pixelated" : "auto", opacity: drawn ? 1 : 0 }}
      />
    </div>
  );
}
