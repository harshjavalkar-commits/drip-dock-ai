import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, Loader2, RotateCw, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Segments } from "@/components/ui/segments";
import { Switch } from "@/components/ui/switch";
import { isNight, Scene } from "@/components/today/Scene";
import { tick } from "@/lib/feel";
import { native } from "@/lib/native";
import { BACKDROPS, share, sharePicture, SIZES, type Shape } from "@/lib/share-outfit";
import type { Weather } from "@/lib/weather";

type Props = {
  title: string;
  weather?: Weather | null;
  hour?: number;
  children: ReactNode;
};

/** The character on this page, in what it wears now, as an image to send or keep. */
export function ShareOutfit({ children, ...props }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogTitle>Share this outfit</DialogTitle>
        <DialogDescription>
          Only this picture leaves your phone, and only where you send it.
        </DialogDescription>
        {open && <Picture {...props} />}
      </DialogContent>
    </Dialog>
  );
}

/** A little to the side, straight on, and from behind. */
const ANGLES = [0.42, 0, -0.42, Math.PI + 0.42];

function Picture({ title, weather = null, hour = 11 }: Omit<Props, "children">) {
  const scene = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState<Shape>("post");
  const [backdrop, setBackdrop] = useState<string>("scene");
  const [turn, setTurn] = useState(0);
  const [named, setNamed] = useState(false);
  const [result, setResult] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setError(null);
    // The sheet comes up first. Drawing holds an old phone still for a moment.
    const timer = setTimeout(
      () => {
        sharePicture({
          shape,
          angle: ANGLES[turn]!,
          title: named ? title : null,
          backdrop: backdrop === "scene" ? scene.current!.querySelector("svg")! : backdrop,
          night: backdrop === "scene" && isNight(hour),
        })
          .then((file) => !stale && setResult({ file, url: URL.createObjectURL(file) }))
          .catch((e: unknown) => {
            if (!stale) setError(e instanceof Error ? e.message : "The image couldn't be made.");
          });
      },
      result ? 0 : 350,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
    // `result` only decides how long the first picture waits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, backdrop, turn, named, title, hour]);
  useEffect(() => () => void (result && URL.revokeObjectURL(result.url)), [result]);

  const canShare = !!native?.share || !!(result && navigator.canShare?.({ files: [result.file] }));
  const size = SIZES[shape];
  return (
    <>
      <div hidden ref={scene}>
        <Scene weather={weather} hour={hour} />
      </div>
      <div
        className="relative mx-auto grid h-[min(40dvh,25rem)] place-items-center"
        style={{ aspectRatio: size.width / size.height }}
      >
        {error ? (
          <p role="alert" className="text-center text-[0.9375rem]">
            {error}
          </p>
        ) : result ? (
          <img
            src={result.url}
            alt="Your character wearing this outfit"
            className="fade h-full min-h-0 rounded-2xl object-contain shadow-[var(--shadow-soft)]"
          />
        ) : (
          <div
            role="status"
            aria-label="Making the image"
            className="waiting grid size-full place-items-center rounded-2xl"
          >
            <Loader2 className="animate-spin text-muted-foreground" />
          </div>
        )}
        <button
          aria-label="Turn the character"
          onClick={() => {
            tick();
            setTurn((t) => (t + 1) % ANGLES.length);
          }}
          className="glass press absolute right-2 top-2 grid size-11 place-items-center rounded-full"
        >
          <RotateCw className="size-5" strokeWidth={1.9} />
        </button>
      </div>
      <Segments
        options={Object.entries(SIZES).map(([key, { label }]) => [key, label] as const)}
        value={shape}
        onChange={(key) => setShape(key as Shape)}
      />
      <div role="group" aria-label="Background" className="flex justify-between gap-2">
        {BACKDROPS.map(({ value, label }) => (
          <button
            key={value}
            aria-label={`${label} background`}
            aria-pressed={backdrop === value}
            onClick={() => {
              tick();
              setBackdrop(value);
            }}
            style={{
              background:
                value === "scene" ? "linear-gradient(#5fb3cf 20%,#4f9285 65%,#efd5ac 66%)" : value,
            }}
            className="press size-11 rounded-full ring-1 ring-inset ring-black/10 outline-2 outline-offset-3 outline-transparent aria-pressed:outline-primary"
          />
        ))}
      </div>
      <label className="flex min-h-13 items-center justify-between gap-4 rounded-2xl bg-muted px-4">
        <span className="min-w-0 truncate">Show the name &ldquo;{title}&rdquo;</span>
        <Switch checked={named} onCheckedChange={setNamed} />
      </label>
      <div className="flex gap-2.5">
        <Button
          asChild
          variant={canShare ? "outline" : "default"}
          className={canShare ? "h-13 px-5" : "h-13 flex-1"}
        >
          <a
            href={result?.url}
            download={result?.file.name}
            aria-disabled={!result}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-45"
          >
            <Download /> Save
          </a>
        </Button>
        {canShare && (
          <Button
            className="h-13 flex-1 text-base"
            disabled={!result}
            onClick={() =>
              share(result!.file, title).catch(() =>
                toast.error("Sharing didn't open.", { description: "Save the image instead." }),
              )
            }
          >
            <Share2 /> Share
          </Button>
        )}
      </div>
    </>
  );
}
