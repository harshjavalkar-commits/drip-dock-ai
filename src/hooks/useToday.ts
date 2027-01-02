import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { localDate } from "@/lib/lookbook";
import { useItems, usePlans } from "@/lib/queries";
import { slotOf } from "@/lib/styling";
import { supabase } from "@/lib/supabase";
import { logWears, savePlan, WAITING } from "@/lib/sync";
import { nextToAdd, pickToday, type TodayFit } from "@/lib/today";
import type { ClothingItem } from "@/lib/wardrobe";
import { getWeather, type Weather } from "@/lib/weather";

/** Small per-device setting that survives reloads. */
export function useDeviceState<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved ? (JSON.parse(saved) as T) : fallback;
    } catch {
      return fallback;
    }
  });
  const store = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Private browsing: the setting lasts until the page closes.
      }
    },
    [key],
  );
  return [value, store] as const;
}

/** The current time, updated on the minute. Drives the clock and the change of day. */
export function useMinute() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const next = () => {
      timer = window.setTimeout(
        () => {
          setNow(new Date());
          next();
        },
        60_050 - (Date.now() % 60_000),
      );
    };
    // Timers are paused while the phone sleeps, so catch up on return.
    const wake = () => document.visibilityState === "visible" && setNow(new Date());
    next();
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  return now;
}

/** Plain grey clothes for the character where the wardrobe has none. Never saved, never logged. */
const STAND_INS: Record<string, { name: string; category: string }> = {
  top: { name: "Plain top", category: "T-Shirts" },
  bottom: { name: "Plain trousers", category: "Trousers" },
  shoes: { name: "Plain shoes", category: "Sneakers" },
};

const ORDER = ["outer", "full", "top", "bottom", "shoes", "accessory"];

export function useHomeCity() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["home-city", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("home_city")
        .eq("id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return (data as { home_city: string | null } | null)?.home_city || null;
    },
  });
}

/** The home city, its forecast, and the day's first forecast, which outfits are picked by. */
export function useHomeWeather(date: string) {
  const city = useHomeCity();
  const weather = useQuery({
    queryKey: ["weather", city.data, date],
    enabled: !!city.data,
    staleTime: 1000 * 60 * 30,
    refetchInterval: 1000 * 60 * 30,
    queryFn: () => getWeather(city.data!),
  });

  // Forecasts drift during the day. The first one decides the outfit, so the pick stays put.
  const [morning, setMorning] = useDeviceState<{ key: string; weather: Weather } | null>(
    "dripdock:today-weather",
    null,
  );
  const key = `${date}:${city.data}`;
  const pickWeather = !city.data
    ? null
    : morning?.key === key
      ? morning.weather
      : (weather.data ?? null);
  useEffect(() => {
    if (weather.data && city.data && morning?.key !== key)
      setMorning({ key, weather: weather.data });
  }, [weather.data, city.data, morning, key, setMorning]);
  return { city, weather, pickWeather };
}

export function useToday({
  live = false,
  mixed = false,
}: { live?: boolean; mixed?: boolean } = {}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const now = useMinute();
  const date = localDate(now);
  const wardrobe = useItems();
  const plans = usePlans();
  const [swap, setSwap] = useDeviceState("dripdock:today-swaps", { date, count: 0 });
  const swaps = swap.date === date ? swap.count : 0;

  const { city, weather, pickWeather } = useHomeWeather(date);

  // An unattended display has to notice plans, new clothes and wears made on another device.
  const { refetch: refetchItems } = wardrobe;
  const { refetch: refetchPlans } = plans;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(
      () => {
        void refetchItems();
        void refetchPlans();
      },
      1000 * 60 * 5,
    );
    return () => clearInterval(timer);
  }, [live, refetchItems, refetchPlans]);

  const items = useMemo(() => wardrobe.data ?? [], [wardrobe.data]);
  const plan = plans.data?.find((p) => p.plan_date === date && p.item_ids.length);
  // A forecast that takes long arrives later. Until then the season decides.
  const waits = !!city.data && !pickWeather && !weather.isError;
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!waits) return;
    const timer = setTimeout(() => setLate(true), 4000);
    return () => clearTimeout(timer);
  }, [waits]);
  // Hold the pick until plans, city and weather have answered, or the outfit would change on screen.
  const settled =
    !!wardrobe.data && !plans.isLoading && !city.isLoading && !!user && (!waits || late);
  const picked = useMemo(
    () => (settled ? pickToday({ items, date, weather: pickWeather, plan, swaps, mixed }) : null),
    [settled, items, date, pickWeather, plan, swaps, mixed],
  );
  // While a new city's or a new day's forecast loads, the previous outfit stays on screen.
  const [shown, setShown] = useState<TodayFit | null>(null);
  useEffect(() => {
    if (settled) setShown(picked);
  }, [settled, picked]);
  const fit = settled ? picked : shown;
  const ready = settled || !!shown;
  const pieces = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    return (fit?.ids ?? [])
      .map((id) => byId.get(id))
      .filter((item) => !!item)
      .sort((a, b) => ORDER.indexOf(slotOf(a.category)) - ORDER.indexOf(slotOf(b.category)));
  }, [items, fit]);
  const standIns = useMemo(
    () =>
      (fit?.missing ?? []).map(
        (slot) =>
          ({ ...STAND_INS[slot]!, id: `stand-in-${slot}`, color: "stand-in" }) as ClothingItem,
      ),
    [fit],
  );
  const wearing = useMemo(() => [...pieces, ...standIns], [pieces, standIns]);

  const saveCity = useMutation({
    mutationFn: async (label: string | null) => {
      const { error } = await supabase
        .from("profiles")
        .update({ home_city: label })
        .eq("id", user!.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["home-city"] }),
    onError: (error: Error) =>
      toast.error("Couldn't save the city", { description: error.message }),
  });

  const wear = useMutation({
    mutationFn: async () => {
      if (!user || !fit) throw new Error("Nothing to log yet");
      // Saved as today's plan too, so every device then shows the same outfit.
      const saved = await Promise.all([
        fit.source === "pick"
          ? savePlan(queryClient, {
              user_id: user.id,
              plan_date: date,
              title: fit.title,
              occasion: null,
              outfit_id: null,
              item_ids: fit.ids,
            })
          : 0,
        logWears(queryClient, user.id, fit.ids, date),
      ]);
      return saved.includes("waiting");
    },
    onSuccess: (waiting) =>
      waiting
        ? toast.success("Logged as worn today", { description: WAITING })
        : toast.success("Logged as worn today"),
    onError: (error: Error) =>
      toast.error("Couldn't log this outfit", { description: error.message }),
  });

  return {
    now,
    date,
    ready,
    failed: wardrobe.isLoadingError,
    empty: wardrobe.data?.length === 0,
    fit,
    pieces,
    standIns,
    /** Everything on the character: owned pieces, then stand-ins. */
    wearing,
    next: fit ? nextToAdd(fit.missing, items) : null,
    city: city.data ?? null,
    weather: weather.data ?? null,
    /** Why there is no weather, when there is none. */
    noWeather:
      weather.isError || city.isLoadingError
        ? ("failed" as const)
        : city.data === null
          ? ("no-city" as const)
          : ("coming" as const),
    worn: pieces.length > 0 && pieces.every((p) => p.last_worn_at?.slice(0, 10) === date),
    swap: () => setSwap({ date, count: swaps + 1 }),
    saveCity,
    wear,
  };
}
