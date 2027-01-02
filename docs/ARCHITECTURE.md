# DripDock architecture

TanStack Start (React 19, Vite, Tailwind 4) with Supabase for sign-in, Postgres and private storage.
Lovable hosts it and syncs with `main`, so `main` must always work and its history must not be rewritten.

## Where things live

| Area | Files |
| --- | --- |
| Navigation and page frame | `src/components/AppShell.tsx` |
| Screens | `src/routes/_authenticated/*` (sign-in required), `src/routes/{index,auth,reset-password}.tsx` |
| Garment photos | `src/lib/atelier.ts` (decode, background lift), `src/lib/stickers.ts` (save), `src/components/StickerEditor.tsx` |
| Look model | `src/lib/studio.ts`: pure functions for pieces, locks, undo. Keeps the canvas format that Studio saved |
| Copy on the device | `src/lib/kept.ts`: items, looks, plans, city and name of the signed-in account in `localStorage`. Shown at once, then replaced by the server's answer. Gone on sign-out |
| Outfits screen | `src/routes/_authenticated/outfits.tsx`, `src/components/outfits/*`. `/studio` redirects there |
| Which model wears it | `src/lib/made-for.ts` |
| Images to share | `src/lib/share-outfit.ts` (character), `src/lib/export-look.ts` (Quick cards) |
| Styling engine | `src/lib/styling.ts`: on-device rules, no AI |
| AI stylist and packing | `src/lib/stylist.functions.ts`, `src/lib/ai.server.ts` (Lovable AI gateway) |
| Saved looks and wear logging | `src/lib/outfits.ts` |

`src/lib/studio.ts` and `src/lib/styling.ts` import nothing from React or Supabase, so Node can test them directly.

## Decisions

- **A lock means one thing.** A locked piece can't be moved, resized, deleted, cleared, rearranged or shuffled away. Layer order can still change around it.
- **One gesture, one undo step.** A drag stays in local state until release, then commits once. Undo keeps 100 steps.
- **A look is one JSON document** in `outfits.canvas`, checked with Zod on load. `item_ids` is kept beside it, so the planner, stylist and Quick cards still work.
- **Drafts are kept on the device** in local storage as you edit. Save writes to the account.
- **Suggestions are honest.** The engine returns only ids it was given, and gives reasons only from details recorded on the garment. Colour, occasion and season matching improve as people fill those in.
- **Quick cards (`/looks`) stays.** It is the earlier six-piece card maker and still works.

- **Today's fit is rules plus drawing, not AI.** `today.ts` picks, `weather.ts` fetches, `figure.ts` draws. `figure.ts` imports three, so load it lazily and import options from `figure-look.ts` instead.

## Database

The app uses Supabase project `sdkkoovlyrcwtuagftnj`, set in `src/lib/supabase.ts`. The `.env` values point to a
different, unused Lovable Cloud project, and `supabase/migrations` belongs to that one.

SQL for the real project is in `migrations/`, run in this order: `dripdock_full_schema`, `atelier_images`,
`atelier_refinement`, `mini_you`, `dock_studio`.

| Table | Holds | Notes |
| --- | --- | --- |
| `profiles` | Name, style notes | Created by a trigger at sign-up |
| `clothing_items` | Garments, image paths, wear count | |
| `outfits` | Saved looks | `dock_studio.sql` adds `canvas`, `description`, `tags`, `favorite`, `updated_at` |
| `wear_logs` | One row per piece per day worn | |
| `calendar_plans` | Planned days | |
| `packing_lists`, `wishlist_items` | Trips, wishlist | |
| `mini_you_profiles` | Avatar | Live database lacks `style` until `dock_studio.sql` runs |
| `fashion_renders` | AI image drafts | No screen uses it. See `recovered/image-studio` |

Every table has row-level security limiting rows to their owner. Photos are in the private `wardrobe` bucket
under `<user id>/…`, reached by signed links that last an hour.

## Development

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
npm test               # styling engine and canvas model
npm run typecheck
npm run test:browser   # needs the dev server; every Supabase call is mocked
```

`npx playwright install chromium` is needed once. Set `DRIPDOCK_CHROMIUM_PATH` to use an installed Chromium instead.
Screenshots go to `/tmp/dripdock-test-artifacts`. Lovable installs with Bun, so update both lockfiles when adding a package.
`bunfig.toml` refuses packages less than a day old; keep it that way.
