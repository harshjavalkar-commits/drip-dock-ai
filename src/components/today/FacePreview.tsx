import { useEffect, useRef } from "react";
import { FigureStage } from "@/lib/figure";
import type { FigureLook } from "@/lib/figure-look";

/** The character's face up close, looking slowly from side to side. */
export default function FacePreview({ look }: { look: FigureLook }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<FigureStage | null>(null);
  const last = useRef(look);
  last.current = look;

  useEffect(() => {
    const element = canvas.current!;
    const hide = () => (element.style.opacity = "0");
    try {
      const now = new FigureStage(element, last.current.pixel, hide, true);
      stage.current = now;
      now.wake(hide);
      void now.dress([], last.current, "face").then(() => (element.style.opacity = "1"));
      return () => {
        stage.current = null;
        now.dispose();
      };
    } catch {
      return; // No 3D on this device. The options still work.
    }
  }, [look.pixel]);
  useEffect(() => {
    void stage.current?.dress([], look, "face");
  }, [look]);

  return (
    <canvas
      key={look.pixel ? "pixel" : "smooth"}
      ref={canvas}
      role="img"
      aria-label="Your character's face"
      className="absolute inset-0 opacity-0 transition-opacity duration-300"
      style={{ imageRendering: look.pixel ? "pixelated" : "auto" }}
    />
  );
}
