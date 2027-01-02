import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Shirt } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

export function useSignedUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ["signed-url", path],
    enabled: !!path,
    retry: 1,
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 55,
    queryFn: async () => {
      if (!path) return null;
      if (path.startsWith("http")) return path;
      const { data, error } = await supabase.storage
        .from("wardrobe")
        .createSignedUrl(path, 60 * 60);
      // Asked again when the connection is back.
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

/** Pictures already shown once. They appear at once the next time instead of fading in again. */
const shown = new Set<string>();

/** A picture that fades in when it has arrived, so nothing pops or paints from top to bottom. */
export function Picture({
  url,
  alt,
  className,
}: {
  url: string | null | undefined;
  alt: string;
  className?: string;
}) {
  const [ready, setReady] = useState(() => !!url && shown.has(url));
  if (!url)
    return (
      <span className="grid h-full w-full place-items-center text-muted-foreground/60">
        <Shirt className="size-6" strokeWidth={1.25} aria-hidden />
      </span>
    );
  const done = () => {
    shown.add(url);
    setReady(true);
  };
  return (
    <img
      src={url}
      alt={alt}
      draggable={false}
      loading={shown.has(url) ? "eager" : "lazy"}
      decoding={shown.has(url) ? "sync" : "async"}
      onLoad={done}
      onError={done}
      className={cn(
        "h-full w-full transition-opacity duration-300",
        className,
        !ready && "opacity-0",
      )}
    />
  );
}

export function ItemImage({
  path,
  alt,
  className,
}: {
  path: string | null | undefined;
  alt: string;
  className?: string;
}) {
  const { data: url } = useSignedUrl(path);

  return (
    <div className={cn("relative overflow-hidden bg-muted", className)}>
      <Picture
        url={url}
        alt={alt}
        // A cutout is the whole garment. Cropping it would hide the sleeves.
        className={
          /(sticker\.png|^sample\/\d+)$/.test(path ?? "") ? "object-contain p-2" : "object-cover"
        }
      />
    </div>
  );
}
