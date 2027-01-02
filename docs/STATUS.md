# DripDock status

Baseline audit and progress log. Last updated 2027-01-02.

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
| `mini_you_profiles.style` missing in the live database | Saving a MiniYou style fails | Fixed by `dock_studio.sql`, run on 2027-01-01 |
| Deleting a garment leaves its photos in storage | Private files linger | Fixed in app 0.14, tested. Older leftovers can be deleted from Profile |
| Quick match gave coats in summer and at 25° | Wrong suggestions | Fixed in 0.14, tested. It follows notes, then the occasion, then the forecast at home |
| With no connection, a wear or plan gave no sign and was lost if the app closed | Lost records | Fixed in 0.14, tested. Kept on the device and sent later (`src/lib/outbox.ts`) |
| Insights gave a cost per wear to clothes never worn; Ski packed a skirt; Home opened under a daytime sky at night | Wrong or odd | Fixed in 0.15. The first frame at night was not seen on a phone yet |
| Found in the 0.15 test: a slow start, "Add your city" with a city set, Standard face keeping the photo's hair and skin, Outfits in daylight at night, a note staying over the next look, an undone shuffle's occasion staying, the wrong hint in Insights | Wrong or odd | Fixed in 0.16. The one start over 5 s was not caught in the act: every server answer that start waited for now has a copy on the device |
| Packing needed the website's server | Broken in the phone app | Fixed in 0.14, tested. Made on the device |
| Leaked-password check is off; `handle_new_user` is callable through the API | Supabase security warnings | Open |

Plans saved east of UTC before the fix may sit one day early. They were not changed.

## Feature inventory

| Feature | State |
| --- | --- |
| Email and Google sign-in, password reset, profile | Built earlier, not retested |
| Five-part navigation, Home | Done, tested |
| Today's fit: daily pick, weather, swap, wear logging | Done on branch `claude/todays-fit`, tested with a simulated wardrobe and forecast |
| 3D character dressed from the wardrobe | Done, tested. Front only, no fit or drape. See [limits](TODAYS_FIT.md) |
| Phone display that stays on | Done, tested in an emulated phone. **Not tried on a real phone** |
| Android app, with Today's fit as the charging or docked screen saver | Built on branch `claude/phone-app`. See [Phone app](PHONE_APP.md) for how it was tested. **Not tried on a real phone** |
| Demo with sample clothes | Done, tested |
| Upload: camera, gallery, drop, paste, up to 12 at a time | Working, tested |
| Background removal | **Partial.** Lifts plain backdrops only, plus an erase brush. No garment detection |
| Clothes finder: pieces, category and colour from everyday photos | Built, tested on desktop. Coarse categories, no layers. See [CLOTHES_FINDER.md](CLOTHES_FINDER.md) |
| Garment details, search, filters, favourites | Working. Secondary colours, size and subcategory missing |
| Sorting, archive, bulk edit, several photos per item, duplicate detection | Missing |
| Outfits: dress the character from the wardrobe, one piece per place, locks, undo, chosen model | Done in 0.15, tested. Replaces Dock Studio, which was removed on 2027-01-02 at Harsh's request. Saved looks and their canvas data are kept, and the code is in Git up to `2fe59fe` |
| Dresses and other clearly gendered clothes go on the matching character | Done in 0.15, tested. By name and type (`src/lib/made-for.ts`); common clothes stay on the person's own. Settings > "Any clothes on any character" turns it off |
| Share the character as an image, post or story size, six backgrounds | Done in 0.15, tested in a browser. Android's share sheet through `SharedPicture.java` |
| Opens without waiting for the server, and offline, also with an expired sign-in | Done in 0.16, tested in a browser with a slow, a missing and a failing server. Offline, the character and all names show; pictures of pieces do not |
| Smart shuffle with locks, exclusions and alternatives | Done, tested |
| Save, rename, duplicate, delete, tag, describe and favourite looks | Done. Tested, except favouriting. `dock_studio.sql` is on the live database |
| Collections of looks | Missing |
| Quick cards: editorial card as PNG | Done, tested |
| Outfit generator: occasion, season, colour, formality, pattern | Done without AI, tested. Weather at home counts in Today's fit, the Stylist and the shuffle in Outfits. Style input missing |
| AI stylist | Partial. Three outfits for an occasion; not a conversation. Not tested |
| Planner, "I wore this", wear history | Month view works, tested. No week view or repeat detection |
| Packing lists | Done without AI, tested |
| Wishlist, insights | Working. Amounts show in the home city's currency or the one picked in Profile, and are never converted |
| MiniYou | Built earlier, not retested |
| Opening the app with no connection | **Partial.** Waiting wears and plans are kept, but the wardrobe itself can't be read |
| Sharing links, public profiles, community, remix, challenges | Missing |
| Virtual try-on | Missing. Unused backend exists |

## Roadmap

1. **Publish Dock Studio.** `migrations/dock_studio.sql` is on the live database and `claude/dock-studio` is in `main` (2027-01-01). Publishing in Lovable is left.
2. **Today's fit on the real phone.** Built. Needs a day on the actual device. See [Today's fit](TODAYS_FIT.md).
3. **Clothes without manual photos.** Find garments in photos the person already has, with category and colour suggested. In progress on its own branch; it replaces the earlier "better cutouts" step.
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
- **2026-12-31**: Today's fit: weather-aware daily pick, 3D character, phone display and Home card. 9 more unit tests and a browser test. Added `three` for the character; it loads only where the character is shown.
- **2026-12-31**: Rebuilt the character after feedback that it looked basic and chopped: sculpted body and clothes, drawn face, outlines, hair in locks, weather scene.
- **2027-01-01**: Recut the character's clothes after feedback that the outfit looked questionable: no more stain-like shading, clean hems and necklines, full-length sleeves, longer body, fabric texture and seams. Round prints stay round.
- **2027-01-01**: Android app built from the same source, a screen saver for charging or docked phones, and a demo that needs no account. Fixed a 17-pixel sideways scroll in Wardrobe on phones, and being signed out when offline.
- **2027-01-01**: After feedback that clothes looked unfinished: cloth now covers the whole piece, front, back and sleeves, and follows the photo's neckline, sleeves and length. Added male and female models (Settings on Home or Phone display).
- **2027-01-01**: Garments are redrawn clean from their photo (`src/lib/garment-recipe.ts`): flat cloth colour, print or logo on the front, even stripes and patterns. Shadows, hands and background no longer reach the character.
- **2027-01-01**: From the OnePlus 5T test of 0.4: garment photos are read about twice as fast, and finished drawings are kept on the device (`src/lib/fabric-store.ts`, emptied on sign-out), so the character appears sooner. A garment is strapless only if its name says so. The screen saver steps say "While charging", and the iPhone tip shows only on iPhone and iPad.
- **2027-01-01**: The character wears a garment's clean shop picture itself when there is one, with a long-sleeved dress shape (`gown`) and straight hems. Backs and sleeves stay in the plain cloth colour, because the pictures show only the front. Making the pictures needs the `clean-garment` server step, not installed yet.
- **2027-01-01**: Today's fit and the character are always shown. They used to need a whole outfit (a top with a bottom, or a dress with one more piece), so a wardrobe with one piece showed nothing. Plain grey stand-ins, labelled as not owned and never saved, fill the gaps.
- **2027-01-01**: 0.10 and 0.11: wide trousers are wide from hip to hem; they now end just above each top's own hem, so no skin shows at the waist (`tests/figure-gaps.mjs` checks every top with every bottom). The sample app opens the real app's add screen. New app icon. The redesigned screens are merged in from `claude/redesign`.
- **2027-01-01**: Trips can be planned in the phone app. Packing lists are made on the device from owned clothes, by weather, trip and length (`src/lib/packing.ts`); what is missing is marked "Not in your wardrobe". The website keeps its AI as a second button. The Stylist's notes now count in Quick match (`src/lib/outfit-notes.ts`), and the page says what it understood. The separate sample app is gone; the web demo stays. Not yet tried on the 5T.
- **2027-01-02**: 0.14 passed on the 5T except three small faults. 0.15: Outfits replaces Studio, clothes choose the model, the character can be shared as an image, and those faults are fixed.
- **2027-01-02**: 0.15 passed on the 5T without blocking faults. 0.16 fixes what it found and opens from a copy of the wardrobe on the device.
