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
      void stage.current?.dress(
        items.map((item, i) => ({ item, fabric: fabrics[i]! })),
        look,
      );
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
        e.currentTarget.setPointerCapture(e.pointerId);
        stage.current?.hold(true);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          stage.current?.turn(e.movementX * 0.012);
      }}
      onLostPointerCapture={() => stage.current?.hold(false)}
    >
      <canvas
        key={String(look.pixel)} // Edge smoothing is fixed when a canvas is created.
        ref={canvas}
        className="absolute inset-0"
        style={{ imageRendering: look.pixel ? "pixelated" : "auto" }}
      />
    </div>
  );
}
