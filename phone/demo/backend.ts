import { supabase } from "@/lib/supabase";
import { SAMPLES } from "./wardrobe";

/**
 * Stands in for the database in the demo, so it can be tried without an account. It answers the
 * few kinds of request the app makes, from memory, and keeps everything in this browser.
 */
type Row = Record<string, unknown> & { id: string };
type State = { tables: Record<string, Row[]>; files: Map<string, Blob> };

const USER = "00000000-0000-4000-8000-000000000001";
const CITY = "Mumbai, Maharashtra, India";
const user = {
  id: USER,
  aud: "authenticated",
  role: "authenticated",
  email: "demo@dripdock.example",
  created_at: "2027-01-01T00:00:00Z",
  app_metadata: {},
  user_metadata: { display_name: "there" },
};
// Part of the page itself, as data: addresses, so the demo is a single file.
const pictures = import.meta.glob<string>("./pictures/*.webp", {
  eager: true,
  query: "?inline",
  import: "default",
});
const shapes = import.meta.glob<string>("../../public/figure/*.bin", {
  eager: true,
  query: "?inline",
  import: "default",
});
function decode(data: string) {
  const [head = "", body = ""] = data.split(",");
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: head.slice(5).split(";")[0] });
}

const day = (offset: number) =>
  new Intl.DateTimeFormat("en-CA").format(new Date(Date.now() + offset * 864e5));

function fresh(): State {
  const items = SAMPLES.map((sample, i): Row => ({
    id: `sample-${i}`,
    user_id: USER,
    name: sample.name,
    category: sample.category,
    color: sample.color,
    pattern: sample.pattern ?? null,
    brand: null,
    material: null,
    fit: null,
    notes: null,
    occasions: [],
    seasons: [],
    favorite: [0, 8, 12].includes(i),
    wear_count: sample.wears ?? 0,
    last_worn_at: new Date(Date.now() - (3 + ((i * 5) % 17)) * 864e5).toISOString(),
    purchase_date: null,
    purchase_price: null,
    archived: false,
    image_url: `sample/${i}`,
    original_image_url: null,
    extracted_image_url: `sample/${i}`,
    image_processing_status: "ready",
    image_processing_stage: "complete",
    created_at: new Date(Date.now() - i * 36e5 - 864e5).toISOString(),
    updated_at: new Date().toISOString(),
  }));
  const outfit = (n: number, title: string, occasion: string, pieces: number[]): Row => ({
    id: `outfit-${n}`,
    user_id: USER,
    title,
    occasion,
    score: null,
    explanation: null,
    description: null,
    tags: [],
    favorite: n === 0,
    canvas: null,
    item_ids: pieces.map((p) => `sample-${p}`),
    created_at: new Date(Date.now() - n * 864e5).toISOString(),
    updated_at: new Date().toISOString(),
  });
  return {
    files: new Map(),
    tables: {
      clothing_items: items,
      outfits: [
        outfit(0, "Weekend layers", "Casual", [1, 6, 8, 12]),
        outfit(1, "Dinner", "Dinner", [3, 9, 14]),
      ],
      calendar_plans: [
        {
          id: "plan-0",
          user_id: USER,
          plan_date: day(1),
          title: "Dinner",
          occasion: "Dinner",
          outfit_id: "outfit-1",
          item_ids: ["sample-3", "sample-9", "sample-14"],
          created_at: new Date().toISOString(),
        },
      ],
      wear_logs: [],
      packing_lists: [],
      wishlist_items: [],
      mini_you_profiles: [],
      profiles: [{ id: USER, display_name: "there", home_city: CITY }],
    },
  };
}

/* One record in IndexedDB. Private browsing may refuse it; the demo then lasts one visit. */
const open = () =>
  new Promise<IDBDatabase>((done, fail) => {
    const request = indexedDB.open("dripdock-demo", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("state");
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error);
  });
async function load(): Promise<State> {
  try {
    const db = await open();
    const saved = await new Promise<State | undefined>((done, fail) => {
      const get = db.transaction("state").objectStore("state").get("v1");
      get.onsuccess = () => done(get.result as State | undefined);
      get.onerror = () => fail(get.error);
    });
    return saved ?? fresh();
  } catch {
    return fresh();
  }
}
async function keep(state: State) {
  try {
    const db = await open();
    db.transaction("state", "readwrite").objectStore("state").put(state, "v1");
  } catch {
    // Nothing to do: see above.
  }
}

const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/** Sample weather. The demo makes no requests to other sites. */
function forecast(url: URL) {
  if (url.hostname.startsWith("geocoding"))
    return json({
      results: [
        {
          name: url.searchParams.get("name"),
          admin1: "sample weather",
          country: "demo",
          latitude: 19,
          longitude: 73,
        },
      ],
    });
  return json({
    current: { apparent_temperature: 21, weather_code: 2 },
    daily: {
      temperature_2m_max: [25],
      temperature_2m_min: [17],
      apparent_temperature_max: [25],
      apparent_temperature_min: [17],
      precipitation_probability_max: [10],
      weather_code: [2],
    },
  });
}

export async function start() {
  const state = await load();
  const real = window.fetch.bind(window);

  const matching = (table: string, url: URL) =>
    (state.tables[table] ??= []).filter((row) =>
      [...url.searchParams].every(([key, value]) => {
        if (["select", "order", "limit", "offset", "columns", "on_conflict"].includes(key))
          return true;
        const cell = String(row[key]);
        if (value.startsWith("eq.")) return cell === value.slice(3);
        if (value.startsWith("in."))
          return value
            .slice(4, -1)
            .split(",")
            .map((v) => v.replace(/^"|"$/g, ""))
            .includes(cell);
        throw new Error(`The demo can't answer ${key}=${value}`);
      }),
    );

  async function table(name: string, url: URL, request: Request) {
    const method = request.method;
    const one = request.headers.get("accept")?.includes("pgrst.object");
    const prefer = request.headers.get("prefer") ?? "";
    let rows: Row[];
    if (method === "POST") {
      const body = (await request.json()) as Partial<Row> | Partial<Row>[];
      const key = url.searchParams.get("on_conflict") ?? "id";
      rows = (Array.isArray(body) ? body : [body]).map((value) => {
        const all = (state.tables[name] ??= []);
        const old = prefer.includes("merge-duplicates")
          ? all.find((row) => row[key] === value[key])
          : undefined;
        if (old) return Object.assign(old, value);
        const now = new Date().toISOString();
        const row: Row = {
          ...(name === "clothing_items"
            ? { occasions: [], seasons: [], favorite: false, wear_count: 0, last_worn_at: null }
            : {}),
          created_at: now,
          updated_at: now,
          ...value,
          id: value.id ?? crypto.randomUUID(),
        };
        all.push(row);
        return row;
      });
    } else {
      rows = matching(name, url);
      if (method === "PATCH") {
        const change = (await request.json()) as Partial<Row>;
        rows.forEach((row) => Object.assign(row, change));
      } else if (method === "DELETE") {
        state.tables[name] = state.tables[name]!.filter((row) => !rows.includes(row));
      } else {
        const [by, way] = (url.searchParams.get("order") ?? "").split(".");
        if (by)
          rows = [...rows].sort(
            (a, b) =>
              String(a[by] ?? "").localeCompare(String(b[by] ?? "")) * (way === "desc" ? -1 : 1),
          );
        rows = rows.slice(0, Number(url.searchParams.get("limit")) || undefined);
      }
    }
    if (method !== "GET" && method !== "HEAD") await keep(state);
    if (method !== "GET" && !prefer.includes("return=representation"))
      return json(null, method === "POST" ? 201 : 204);
    if (!one) return json(rows);
    return rows[0]
      ? json(rows[0])
      : json({ code: "PGRST116", details: "The result contains 0 rows", message: "No rows" }, 406);
  }

  window.fetch = async (input, init) => {
    const href = input instanceof Request ? input.url : String(input);
    const url = new URL(href, document.baseURI);
    if (url.hostname.endsWith("open-meteo.com")) return forecast(url);
    const shape = href.match(/figure\/([\w-]+)\.bin$/)?.[1];
    if (shape) return new Response(decode(shapes[`../../public/figure/${shape}.bin`]!));
    if (!url.hostname.endsWith(".supabase.co")) return real(input, init);
    const request = new Request(input, init);
    const name = url.pathname.match(/\/rest\/v1\/(\w+)/)?.[1];
    if (name) return table(name, url, request);
    if (url.pathname.endsWith("/auth/v1/user")) return json(user);
    return json({});
  };

  // Files: kept as they are, and shown through addresses that only exist on this page.
  const urls = new Map<string, string>();
  const address = (path: string) => {
    const sample = path.match(/^sample\/(\d+)$/)?.[1];
    if (sample) return pictures[`./pictures/${sample}.webp`] ?? null;
    const file = state.files.get(path);
    if (file && !urls.has(path)) urls.set(path, URL.createObjectURL(file));
    return urls.get(path) ?? null;
  };
  const missing = { data: null, error: new Error("File not found") };
  Object.assign(Object.getPrototypeOf(supabase.storage.from("wardrobe")) as object, {
    createSignedUrl: async (path: string) => {
      const signedUrl = address(path);
      return signedUrl ? { data: { signedUrl }, error: null } : missing;
    },
    download: async (path: string) => {
      const kept = state.files.get(path);
      if (kept) return { data: kept, error: null };
      const data = address(path);
      return data ? { data: decode(data), error: null } : missing;
    },
    upload: async (path: string, file: Blob) => {
      state.files.set(path, file);
      await keep(state);
      return { data: { path }, error: null };
    },
    list: async (folder = "") => ({
      data: [...state.files.keys()]
        .filter(
          (path) => path.startsWith(`${folder}/`) && !path.slice(folder.length + 1).includes("/"),
        )
        .map((path) => ({ id: path, name: path.slice(folder.length + 1) })),
      error: null,
    }),
    remove: async (paths: string[]) => {
      paths.forEach((path) => state.files.delete(path));
      await keep(state);
      return { data: [], error: null };
    },
  });

  // Signed in from the start. Nothing here is a real account or token.
  const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, "");
  const session = {
    access_token: `${part({ alg: "none" })}.${part({ sub: USER, exp: 4102444800 })}.demo`,
    refresh_token: "demo",
    expires_at: 4102444800,
    expires_in: 3600,
    token_type: "bearer" as const,
    user,
  };
  Object.assign(supabase.auth, {
    getSession: async () => ({ data: { session }, error: null }),
    getUser: async () => ({ data: { user }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  });
}
