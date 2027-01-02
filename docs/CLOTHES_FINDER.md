# Clothes finder

Adds a wardrobe from everyday outfit photos, so nobody has to photograph each garment. Free: no key, no server, no cost per photo.

Status: built and tested in desktop Chromium. It runs on a OnePlus 5T; only one of the owner's own photos has been tried so far.

## How it works

1. On `/upload`, the person takes a photo or picks up to 40. The camera, the library, Google Photos, paste and drag and drop all lead to the same review.
2. `garment-models.ts` runs two Google MediaPipe models in the browser: one labels clothes, skin and accessories; the other finds body points.
   `garment-finder.ts` runs all of this in a background worker (`garment-worker.ts`), so the page doesn't freeze. It falls back to the page
   where a worker can't start. On a OnePlus 5T a photo took about 10 seconds on the page, and the worker doesn't make the reading itself faster.
3. `garment-vision.ts` does the rest in ordinary code: splits top from bottom where the cloth changes, finds shoes, hats and bags,
   and suggests a name, category, colour and pattern.
4. `garment-cut.ts` cuts each piece from the real photo. Pixels are kept or removed, with one exception: on a plain top or dress, a gap of up
   to 30% of the chest (a hand, a strap) is filled with the cloth colour around it. Hair lying over a
   mostly one-colour top is filled the same way, so part of a print under it is lost. The card says so, and the original photo is kept.
5. Pieces that would be hard to recognise are set aside as unclear: seated or bent poses, slivers, covered garments, partly seen shoes.
   They sit behind a "Show unclear pieces" button and are never ticked for the person.
   For a piece laid flat, `garment-backdrop.ts` also follows cords and straps that lie out on the backdrop. A dark object that touches the
   piece can't be told from it and stays in the cutout.
   The outline of a flat piece or ready cutout gives the right type less than half the time (measured on about 300 hand-cut garments), so
   it is never used on its own. The AI names the piece, and if it can't, the card asks for the type before adding.
   A picture that is already cut out skips the models (`readyPiece` in `garment-cut.ts`). A photo that can't be read can be tried again or
   cut out by hand. The demo swaps `garment-finder.ts` for `phone/demo/no-finder.ts`, which needs no downloads and takes one piece at a time.
6. The person reviews every piece. Only ticked pieces are saved.

- Likely repeats, within the batch or against the wardrobe, are shown but not ticked. This compares category, colour and pattern only.
- A card shows the picture and the name. **Edit** opens the type, name, colour and edges, for the few that need it.
- The likely types are small pictures, so a wrong type takes one tap. **More** lists every type. The automatic name follows
  the correction; a name the person typed is never changed. The type matters most: it picks the character's 3D shape in Today's fit.
- **Tidy edges** opens the erase brush for any piece.
- Pieces from one photo share one stored original. **Any future "delete photos with the garment" work must check that no other
  piece still uses the file.**

## How good it is

Of the pieces ticked for the person, 77 of 93 (83%) match a real garment; before the unclear check it was 137 of 198 (69%). The cost is that
about half of the pieces found are set aside, including 64 that did match. Photos of someone standing, facing the camera, work best.

The table counts every piece found, unclear ones included.

Measured on 100 labelled photos from the Fashionpedia validation set. Rules were tuned on 40 others, though one rule (trousers that taper) came from looking at this set. A match means at least half
overlap with the hand-drawn outline. These are mostly fashion and street photos of women, so expect different results on others.

| Piece | Found |
| --- | --- |
| Dress or jumpsuit | 34 of 42 |
| Trousers, jeans, shorts, skirt | 42 of 53 |
| Top worn without a layer over it | 23 of 31 |
| Jacket, coat or other outer layer | 20 of 27 |
| Any top, including ones under a jacket | 29 of 60 |
| Shoes | 25 of 61 |
| Hat | 5 of 5 |
| Bag | 3 of 13 |

These count finding the piece, not naming its category correctly.

Known limits:

- Cutouts show clothes as worn, with their folds and pose. They are not flat catalogue pictures. Very dark clothes lose detail.
- Edge bits of trousers, skirts and dresses that match the surroundings and not the garment are taken off. Cloth hidden by a hand or a tie
  at the edge leaves a notch.
- **Layers are not separated.** A shirt under an open jacket comes out as one piece.
- Categories are coarse: T-shirt, shirt, coat, dress, skirt, shorts, jeans, trousers, shoes, cap, bag. Hoodies, sweaters, jackets, polos
  and ethnic wear need the category changed by hand. Watches, belts, glasses and jewellery are not found.
- A dress can be split in two, and matching separates can be read as a dress.
- Pattern is only ever suggested as "Solid"; anything else is left blank.
- Without a person, only one piece on a plain backdrop can be read (`garment-backdrop.ts`). Uneven light and soft shadows are fine; a busy room is refused.
  The type is guessed from the outline and the card says so. Checked on drawn and composed pictures, not yet on real flat photos.
  Cloth close to the backdrop's own colour loses parts of its edge, and gaps enclosed by the piece keep the backdrop.

About 1.1 seconds a photo on a desktop processor. Not measured on a phone.

## Clean shop pictures

Each ticked piece is redrawn by itself, whichever way the photo came in. "Don't wait" adds the pieces with their own cutouts. When the day's free pictures run out, the page says so and gives the time new ones come. The tick box on `/upload` turns cleaning off on that device.

The result is a smooth, front-on picture. The person sees it beside their own cutout and can switch back with one tap. Both are stored with the original photo, so the choice can also be changed later.

1. `src/lib/clean-picture.ts` sends the cutout (504 px) to the `clean-garment` function on Supabase.
2. The function checks the sign-in and the day's limits (60 a person, 80 in total), then asks Gemma 4 26B to name and describe the piece, and FLUX.2 klein 4B to redraw it. Both run on Cloudflare Workers AI. One picture takes about 117 of the 10,000 free units a day.
3. The picture comes back on sky blue, or on coral for blue clothes. `src/lib/garment-screen.ts` takes that backdrop and its shadow away on the device. `garment-match.ts` then moves its main colours back to those of the cutout, because the model lets them drift.
   With `look: true` the function only names the piece, in about a second and for a few units. The app uses this for ready cutouts, which are not redrawn
   unless asked, and for pieces that could not be cleaned. One look in 16 counts as a picture, and looks go on up to a count of 84.
4. Name and type come from the same look at the piece. For a piece laid flat the AI's type is used. For a worn piece only a likely mix-up is corrected, and otherwise the card asks the person to check the type. The AI also names the next most likely type. When it is not sure, or the two differ only in length or size (jacket or coat, ring or bracelet), the card offers both and one tap switches.

To install: run `migrations/clean_pictures.sql`, deploy `supabase/functions/clean-garment` with JWT verification off (it checks the sign-in itself), and set the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Until then the finder says that clean pictures can't be reached and keeps the cutouts.

Limits seen on ten test garments: lettering that is cut off or covered comes out wrong, small details can be invented (pockets, buttons), hidden drawstrings or bunched hems can be lost when the describing model misses them, and trouser legs cut off by the photo may come back too short.

## A model that recognises finer types (tested, not added)

[TinyCLIP ViT-39M/16](https://github.com/wkcn/TinyCLIP) (MIT, Microsoft) compares a picture with written descriptions, so no clothing photos
are needed to teach it. Shrunk to 40 MB and tried on 427 garments cut out by hand in Fashionpedia photos, 2027-01-01:

| Choosing between | First guess right | In the first three |
| --- | --- | --- |
| 8 kinds of top, jacket or coat (202) | 62% | 89% |
| Jeans, trousers, shorts, skirt (180) | 74% | 95% |

Shirts, T-shirts, sweaters and jackets are still confused, both polos were missed, and no ethnic wear was in the test. The descriptions were
adjusted while looking at these photos, so expect a little less on others. The 9 MB version was much weaker (41% for tops). Adding it needs a
place to host the file and about 40 MB more on first use, plus the program that runs it.

## Privacy and licences

- Photos are not uploaded to be read. With clean pictures on, which is the default, the cutout of each ticked piece goes to Cloudflare. The browser test checks that nothing is sent before saving when they are off.
- MediaPipe reports usage and performance metrics to Google, not photos. Its README asks apps to obtain consent where the law requires it.
  The screen tells people; review this before a public launch.
- The models come from Google's model host on first use (about 26 MB, plus a 14 MB program file) and are then kept in the browser's cache.
- MediaPipe and the clothes model are Apache 2.0. Google does not publish what the clothes model was trained on.
- Rejected: `segformer_b2_clothes` (its licence bars commercial use), and `yolos-fashionpedia` (MIT, but its training images carry separate
  terms from several photo sites).
- Fashionpedia was used only to measure. None of its images or labels are in this repository.

## Why not Google Photos Wardrobe or Gemini

- Wardrobe: no API or bulk export was found (checked 2026-12-31), and its item pictures are AI redrawings.
- Gemini: the paid version was built first and replaced because the owner wanted a free one. It is in Git at `7e677ff`.

## Tests

`npm test` covers splitting, colours and repeats, and the clean redraw (`garment-recipe.ts`), on drawn figures. `node tests/finder-smoke.mjs` runs the real models against a local dev server.
