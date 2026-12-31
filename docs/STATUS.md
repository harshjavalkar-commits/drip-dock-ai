# DripDock status

Baseline audit and progress log. Last updated 2026-12-31.

**Tested** means an automated browser or unit test exercises it, with Supabase simulated. Nothing below has been
tested with a real account since the 2026-10-06 check described in `LOOK_STUDIO.md`.

## Baseline, 2026-12-31 (`70fed6f`)

- One branch, 111 commits, no tags. It type-checks, builds and passes its own browser test.
- The live site runs an older build: it has no `/looks` screen, which `main` has had since 2026-10-03.
- The Supabase project was paused for inactivity, so sign-in on the live site could not work. Resumed the same day.
- The database holds an AI image backend that was never in Git. Recovered to `recovered/image-studio`.

### Bugs found

| Bug | Effect | State |
| --- | --- | --- |
| Notifications were never mounted | Every success and error message in the app was invisible | Fixed, tested |
| Planner used UTC dates | In India and anywhere east of UTC, plans were stored one day early | Fixed, tested |
| Brand fonts never loaded | System fonts replaced Instrument Serif and DM Sans | Fixed |
| "Log wear" could count twice a day | Inflated wear counts, wrong cost per wear | Fixed, tested in the planner |
| Landing page description was garbled | Broken text in search results and link previews | Fixed |
| `mini_you_profiles.style` missing in the live database | Saving a MiniYou style fails | Fixed in `dock_studio.sql`, **not yet run** |
| Deleting a garment leaves its photos in storage | Private files linger | Open |
| Leaked-password check is off; `handle_new_user` is callable through the API | Supabase security warnings | Open |

Plans saved east of UTC before the fix may sit one day early. They were not changed.

## Feature inventory

| Feature | State |
| --- | --- |
| Email and Google sign-in, password reset, profile | Built earlier, not retested |
| Five-part navigation, Home | Done, tested |
| Upload: camera, gallery, drop, paste, up to 12 at a time | Working, tested |
| Background removal | **Partial.** Lifts plain backdrops only, plus an erase brush. No garment detection |
| Clothes finder: pieces, category and colour from everyday photos | Built, tested on desktop. Coarse categories, no layers. See [CLOTHES_FINDER.md](CLOTHES_FINDER.md) |
| Garment details, search, filters, favourites | Working. Secondary colours, size and subcategory missing |
| Sorting, archive, bulk edit, several photos per item, duplicate detection | Missing |
| Dock Studio: drag, resize, rotate, multi-select, group, layers, lock, guides, grid, zoom, undo, text, sizes, backgrounds | Done. Tested, except grid snapping and pinch zoom |
| Structured and freeform layouts | Done, tested |
| Smart shuffle with locks, exclusions, selected pieces and alternatives | Done. Tested, except shuffling a selection |
| Save, rename, duplicate, delete, tag, describe and favourite looks | Done. Tested, except favouriting. **Needs `dock_studio.sql` on the live database** |
| Collections of looks | Missing |
| PNG export at double size, transparent, titled or labelled | Done. Titles and labels not tested |
| Outfit generator: occasion, season, colour, formality, pattern | Done without AI, tested. Style and weather inputs missing |
| AI stylist | Partial. Three outfits for an occasion; not a conversation. Not tested |
| Planner, "I wore this", wear history | Month view works, tested. No week view or repeat detection |
| Packing lists, wishlist, insights, MiniYou | Built earlier, not retested |
| Sharing links, public profiles, community, remix, challenges | Missing |
| Virtual try-on | Missing. Unused backend exists |

## Roadmap

1. **Ship this.** Run `migrations/dock_studio.sql`, then merge and publish. The order matters: saving in Studio needs the new columns.
2. **Better cutouts.** Real garment segmentation on the device, with automatic category and colour suggestions. Everything visual depends on cutout quality, and the engine depends on colours being filled in.
3. **Today's fit.** One weather-aware outfit each morning, with MiniYou. See [the proposal](TODAYS_FIT.md).
4. **Wardrobe at scale.** Thumbnails, bulk edit, sorting, archive, duplicates. Today every grid loads full-size cutouts.
5. **Conversational stylist** that reads the wardrobe, saved and rejected looks, and weather.
6. **Collections, week view, repeat detection.**
7. **Sharing**, starting with private-by-default links, then profiles and remix.

## Known limits

- Wear logging makes several requests; a dropped connection midway can leave a count one behind its log.
- Saving a look from two devices keeps the last save.
- The styling engine is a set of rules. Its match score is a guide, not a measurement.
- Touch was tested in an emulated phone, not on a real iPhone or Android device.
- Lint reports several hundred formatting errors in older files. New files are clean.

## Log

- **2026-12-31**: Audit, backup and backend recovery. Dock Studio, styling engine, Home, new navigation, bug fixes above, 19 unit tests and a Studio browser test.
