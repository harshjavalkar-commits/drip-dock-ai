import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Camera, Loader2, ScanFace, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Segments } from "@/components/ui/segments";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useDeviceState, type useToday } from "@/hooks/useToday";
import { tick } from "@/lib/feel";
import { followsClothes, withBody } from "@/lib/made-for";
import { findPlaces } from "@/lib/weather";
import { cn } from "@/lib/utils";
import {
  BEARDS,
  BODIES,
  DEFAULT_LOOK,
  GLASSES,
  HAIR_COLORS,
  HAIR_STYLES,
  SKIN_TONES,
  beforeLikeness,
  rememberLook,
  type FigureLook,
} from "@/lib/figure-look";

/** Loads the 3D library, so only once it is asked for. */
const FacePreview = lazy(() => import("@/components/today/FacePreview"));

export function useFigureLook() {
  const [saved, save] = useDeviceState<Partial<FigureLook>>("dripdock:figure", DEFAULT_LOOK);
  // A look saved by an earlier version may lack newer options.
  const look = useMemo<FigureLook>(() => ({ ...DEFAULT_LOOK, ...saved }), [saved]);
  return [look, save] as const;
}

export function TodaySettings({
  today,
  look,
  onLook,
  children,
}: {
  today: ReturnType<typeof useToday>;
  look: FigureLook;
  onLook: (look: FigureLook) => void;
  children?: React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const search = useMutation({ mutationFn: findPlaces });

  return (
    <Dialog>
      <DialogTrigger asChild>
        {children ?? (
          <Button variant="outline">
            <SlidersHorizontal size={16} /> Settings
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Today's fit</DialogTitle>
          <DialogDescription>
            Your city is saved to your profile. The character is set on each device.
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-3">
          <h3 className="eyebrow">City for the weather</h3>
          {today.city && (
            <p className="fade flex min-h-13 items-center justify-between gap-3 rounded-2xl bg-accent pl-4 pr-1.5 font-medium">
              <span className="min-w-0 truncate">{today.city}</span>
              <Button variant="ghost" size="sm" onClick={() => today.saveCity.mutate(null)}>
                Remove
              </Button>
            </p>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (query.trim().length > 1) search.mutate(query);
            }}
          >
            <Input
              aria-label="City"
              value={query}
              maxLength={80}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search for a city"
              enterKeyHint="search"
            />
            <Button type="submit" className="h-12" disabled={search.isPending}>
              {search.isPending ? (
                <Loader2 className="animate-spin" aria-label="Searching" />
              ) : (
                "Search"
              )}
            </Button>
          </form>
          {search.isError && (
            <p role="alert" className="text-sm text-destructive">
              The weather service didn't answer. Try again in a moment.
            </p>
          )}
          {search.data?.length === 0 && <p className="text-sm">No city found with that name.</p>}
          <ul className="overflow-hidden rounded-2xl bg-muted empty:hidden [&>li+li]:border-t">
            {search.data?.map((place) => (
              <li key={`${place.label}${place.latitude}`}>
                <button
                  className="row text-[0.9375rem]"
                  onClick={() =>
                    today.saveCity.mutate(place.label, {
                      onSuccess: () => {
                        search.reset();
                        setQuery("");
                      },
                    })
                  }
                >
                  {place.label}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Only the city is sent to{" "}
            <a
              className="underline"
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
            >
              Open-Meteo
            </a>
            , which provides the forecast.
          </p>
        </section>

        <section className="space-y-4 border-t pt-5">
          <h3 className="eyebrow">Character</h3>
          <Preview look={look} />
          {!import.meta.env["VITE_DEMO"] && <LookLikeMe look={look} onLook={onLook} />}
          <Choices
            label="Model"
            options={Object.entries(BODIES)}
            value={look.body}
            onChange={(body) => onLook(withBody(look, body as FigureLook["body"]))}
          />
          <label className="flex min-h-13 items-center justify-between gap-4 rounded-2xl bg-muted px-4 py-2.5">
            <span>
              <span className="block text-[0.9375rem] font-medium">
                Any clothes on any character
              </span>
              <span className="block text-[0.8125rem] leading-snug text-muted-foreground">
                {followsClothes(look)
                  ? "Off: a dress goes on the woman and a sherwani on the man. T-shirts, jeans and other common clothes stay on your own character."
                  : "On: your own character wears everything."}
              </span>
            </span>
            <Switch
              checked={!followsClothes(look)}
              onCheckedChange={(any) => onLook({ ...look, match: !any })}
            />
          </label>
          <Swatches
            label="Skin"
            colors={withOwn(look.face?.skin, SKIN_TONES)}
            value={look.skin}
            onChange={(skin) => onLook({ ...look, skin })}
          />
          <Chips
            label="Hair"
            options={Object.entries(HAIR_STYLES)}
            value={look.hair}
            onChange={(hair) => onLook({ ...look, hair: hair as FigureLook["hair"] })}
          />
          <Swatches
            label="Hair colour"
            colors={withOwn(look.face?.hair, HAIR_COLORS)}
            value={look.hairColor}
            onChange={(hairColor) => onLook({ ...look, hairColor })}
          />
          <Chips
            label="Beard"
            options={Object.entries(BEARDS)}
            value={look.beard ?? "none"}
            onChange={(beard) => onLook({ ...look, beard: beard as keyof typeof BEARDS })}
          />
          <Choices
            label="Glasses"
            options={Object.entries(GLASSES)}
            value={look.glasses ?? "none"}
            onChange={(glasses) => onLook({ ...look, glasses: glasses as keyof typeof GLASSES })}
          />
          <Choices
            label="Style"
            options={[
              ["pixel", "Pixel"],
              ["smooth", "Smooth"],
            ]}
            value={look.pixel ? "pixel" : "smooth"}
            onChange={(style) => onLook({ ...look, pixel: style === "pixel" })}
          />
        </section>
      </DialogContent>
    </Dialog>
  );
}

const withOwn = (own: string | undefined, colors: string[]) =>
  own && !colors.includes(own) ? [own, ...colors] : colors;

/** The character's face, up close. It comes once the sheet has arrived, which keeps that smooth. */
function Preview({ look }: { look: FigureLook }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 450);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="relative h-60 overflow-hidden rounded-3xl bg-accent">
      {ready && (
        <Suspense>
          <FacePreview look={look} />
        </Suspense>
      )}
    </div>
  );
}

/** Reads a selfie on this device and turns it into the options below. */
function LookLikeMe({ look, onLook }: { look: FigureLook; onLook: (look: FigureLook) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const current = useRef(look);
  current.current = look;
  const read = useMutation({
    mutationFn: async (file: File) => (await import("@/lib/face-reader")).readFace(file),
    onSuccess: (likeness) => {
      tick();
      const { body } = current.current;
      // A shadow on the upper lip is easily taken for stubble. On this model that is the likelier one.
      const beard = body === "female" && likeness.beard === "stubble" ? "none" : likeness.beard;
      onLook({
        ...current.current,
        ...likeness,
        beard,
        before: rememberLook(current.current),
      });
    },
  });
  return (
    <div className="space-y-2.5">
      {[input, camera].map((ref) => (
        <input
          key={ref === camera ? "camera" : "photo"}
          ref={ref}
          type="file"
          aria-label={ref === camera ? "Take a selfie" : "Choose a photo of yourself"}
          accept="image/*"
          capture={ref === camera ? "user" : undefined}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) read.mutate(file);
          }}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        <Button className="flex-1" disabled={read.isPending} onClick={() => input.current?.click()}>
          {read.isPending ? <Loader2 className="animate-spin" /> : <ScanFace />}
          {read.isPending ? "Reading your face" : look.face ? "Use another photo" : "Look like me"}
        </Button>
        <Button
          variant="outline"
          className="pointer-fine:hidden"
          disabled={read.isPending}
          onClick={() => camera.current?.click()}
        >
          <Camera /> Selfie
        </Button>
        {look.face && !read.isPending && (
          <Button variant="outline" onClick={() => onLook(beforeLikeness(look))}>
            Standard face
          </Button>
        )}
      </div>
      {read.isError && (
        <p role="alert" className="text-sm text-destructive">
          {read.error.message}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {look.face
          ? "Not quite you? Change anything below."
          : "Use a bright photo of your face from the front, with no cap or sunglasses. It is read on this device. DripDock doesn't send or keep it, though a new selfie stays in your gallery. The first time downloads up to 9 MB. Google's MediaPipe, which does the reading, sends Google usage statistics but never your photo."}
      </p>
    </div>
  );
}

function Swatches(props: {
  label: string;
  colors: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="space-y-2.5">
      <span className="block text-[0.9375rem] font-medium">{props.label}</span>
      <div className="flex flex-wrap gap-3">
        {props.colors.map((color, i) => (
          <button
            key={color}
            aria-label={`${props.label} ${i + 1}`}
            aria-pressed={props.value === color}
            onClick={() => {
              tick();
              props.onChange(color);
            }}
            style={{ background: color }}
            className="press grid size-11 place-items-center rounded-full ring-1 ring-inset ring-black/10 outline-2 outline-offset-3 outline-transparent aria-pressed:outline-primary"
          />
        ))}
      </div>
    </div>
  );
}

/** One of many, on as many lines as they need. */
function Chips(props: {
  label: string;
  options: [string, string][];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="space-y-2.5">
      <span className="block text-[0.9375rem] font-medium">{props.label}</span>
      <div className="flex flex-wrap gap-2">
        {props.options.map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === props.value}
            onClick={() => {
              if (key === props.value) return;
              tick();
              props.onChange(key);
            }}
            className={cn(
              "press h-11 rounded-full px-4 text-[0.9375rem] font-medium",
              key === props.value
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground",
            )}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** One of a few, side by side, with a plate that slides to the chosen one. */
function Choices(props: {
  label: string;
  options: [string, string][];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="space-y-2.5">
      <span className="block text-[0.9375rem] font-medium">{props.label}</span>
      <Segments {...props} />
    </div>
  );
}
