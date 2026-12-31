# Recovered: image-studio

Found on 2026-12-31 in the app's Supabase project (`sdkkoovlyrcwtuagftnj`) and not in Git:

- `index.ts`, `prompts.ts`: the deployed `image-studio` Edge Function, version 2.
- `schema.sql`: the `image_studio` migration applied on 2026-10-06 (`fashion_renders` table and two functions).

This is a reference copy. It is kept outside `supabase/functions` so that no tool deploys it by accident.
No screen in this repository calls it, so the feature is backend-only today. It needs a `GEMINI_API_KEY`
secret on the Supabase project; whether one is set has not been checked.

It sends whole garment photos to an image model and lets an approved result become the garment's main image.
That conflicts with the identity rule in `docs/ATELIER_AUTOMATION.md` (models may only touch pixels outside
the garment), so settle that before wiring it to the interface.
