import { z } from "zod";

/**
 * Weather for the city a person typed. Only that city, then its coordinates, are sent to
 * Open-Meteo: no account details, no device location.
 * Terms: free for non-commercial use, with credit. https://open-meteo.com/en/terms
 */

const placeSchema = z.object({
  name: z.string(),
  admin1: z.string().optional(),
  country: z.string().optional(),
  latitude: z.number(),
  longitude: z.number(),
});
export type Place = { label: string; latitude: number; longitude: number };

const forecastSchema = z.object({
  current: z.object({ apparent_temperature: z.number(), weather_code: z.number() }),
  daily: z.object({
    temperature_2m_max: z.array(z.number()).min(1),
    temperature_2m_min: z.array(z.number()).min(1),
    apparent_temperature_max: z.array(z.number()).min(1),
    apparent_temperature_min: z.array(z.number()).min(1),
    precipitation_probability_max: z.array(z.number().nullable()).min(1),
    weather_code: z.array(z.number()).min(1),
  }),
});
export type Weather = {
  /** Feels-like temperature now, in °C. */
  now: number;
  high: number;
  low: number;
  /** One feels-like number to dress for: closer to the day's high than its low. */
  dressFor: number;
  /** 0 to 100, or null when the forecast doesn't give one. */
  rain: number | null;
  sky: string;
  snow: boolean;
};

export function describeSky(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code <= 48) return "Fog";
  if (code <= 57) return "Drizzle";
  if (code <= 67) return "Rain";
  if (code <= 77) return "Snow";
  if (code <= 82) return "Showers";
  if (code <= 86) return "Snow showers";
  return "Thunderstorms";
}
const isSnow = (code: number) => (code >= 71 && code <= 77) || code === 85 || code === 86;

export function parseWeather(raw: unknown): Weather {
  const { current, daily } = forecastSchema.parse(raw);
  const high = daily.apparent_temperature_max[0]!;
  const low = daily.apparent_temperature_min[0]!;
  return {
    now: current.apparent_temperature,
    high: daily.temperature_2m_max[0]!,
    low: daily.temperature_2m_min[0]!,
    dressFor: low + (high - low) * 0.65,
    rain: daily.precipitation_probability_max[0]!,
    sky: describeSky(current.weather_code),
    snow: isSnow(daily.weather_code[0]!),
  };
}

async function getJson(url: URL): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`Weather service answered ${response.status}`);
  return response.json();
}

export async function findPlaces(query: string): Promise<Place[]> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({ name: query.trim(), count: "8" }).toString();
  const { results = [] } = z
    .object({ results: z.array(placeSchema).optional() })
    .parse(await getJson(url));
  return results.map(({ name, admin1, country, latitude, longitude }) => ({
    label: [name, admin1, country].filter(Boolean).join(", "),
    latitude,
    longitude,
  }));
}

/** Where the city lies never changes, so the device remembers it and opening the app asks once less. */
async function placeOf(city: string): Promise<Place> {
  try {
    const saved = JSON.parse(localStorage.getItem("dripdock:place") ?? "null");
    if (saved?.city === city)
      return placeSchema
        .extend({ name: z.string().optional() })
        .transform((p) => ({ ...p, label: city }))
        .parse(saved);
  } catch {
    // Looked up again.
  }
  const places = await findPlaces(city.split(",")[0]!);
  const place = places.find((p) => p.label === city) ?? places[0];
  if (!place) throw new Error("City not found");
  try {
    localStorage.setItem("dripdock:place", JSON.stringify({ ...place, city }));
  } catch {
    // Storage is full or blocked.
  }
  return place;
}

/** `city` is a label from findPlaces, as saved in profiles.home_city. */
export async function getWeather(city: string): Promise<Weather> {
  const place = await placeOf(city);
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: "apparent_temperature,weather_code",
    daily:
      "temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,weather_code",
    forecast_days: "1",
    timezone: "auto",
  }).toString();
  return parseWeather(await getJson(url));
}
