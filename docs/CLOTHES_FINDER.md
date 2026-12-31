# Clothes finder

Adds a wardrobe from everyday outfit photos, so nobody has to photograph each garment.

Status: built and tested with simulated answers. **Not deployed, and not yet tried with Gemini or real photos.**
How well it recognises and outlines real clothes is unknown until then.

## How it works

1. On `/upload`, the person picks up to 40 photos at a time.
2. The browser sends a 1280-pixel JPEG copy of each to the `find-garments` Edge Function, two at a time.
3. The function checks the session and daily limit, then asks Gemini for each piece: name, category, colour, pattern, box and outline.
4. The browser cuts each piece from the larger photo along its outline. Pixels are kept or removed, never redrawn.
5. The person reviews every piece. Only ticked pieces are saved.

- With no usable outline, a piece falls back to a rectangular crop and says so. **Tidy edges** opens the erase brush.
- Likely repeats, within the batch or against the wardrobe, are shown but not ticked. This compares category, colour and pattern only.
- Pieces from one photo share one stored original. **Any future "delete photos with the garment" work must check that no other
  piece still uses the file.**
- The function neither stores nor logs photos.
- Until the function is live and has a key, the button stays hidden.

## Why not Google Photos Wardrobe

Google's Library API returns only items an app created, and its Picker returns only photos a person selects.
No Wardrobe API or bulk export was found (checked 2026-12-31). Its item pictures are also AI redrawings.

## Switching it on

1. Run `migrations/garment_scans.sql`. It adds one table and one function for the daily limits: 80 photos a person, 300 overall.
2. Add `GEMINI_API_KEY` to the Supabase project's Edge Function secrets. Use a paid-tier key: Google's pricing page says
   free-tier content is used to improve its products. The unused `image-studio` function reads the same key.
3. Deploy `supabase/functions/find-garments` with JWT verification off. The handler checks the session itself.
4. Try about 10 real photos before relying on it.

`FIND_GARMENTS_MODEL` changes the model (default `gemini-3.8-flash`). Google's image guide shows outlines from this family,
but developers quote release notes saying Gemini 3 does not support segmentation. If outlines are poor, try another model here first.

## Tests

`npm test` covers answer checking, limits and refusals. `node tests/finder-smoke.mjs` covers the screen against a local dev server.
