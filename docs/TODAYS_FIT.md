# Today's fit

One outfit each morning, chosen for the weather, worn by a character that turns around, on a phone that stands on a
shelf. The idea comes from the "my tv picks my outfits" reel. Here a phone replaces the custom hardware, and the
character is dressed automatically instead of by hand in Blender.

## Built

| Part | How it works |
| --- | --- |
| Daily pick (`src/lib/today.ts`) | Rules on the device, no AI. Same outfit all day. Today's plan always wins. Tops worn in the last 6 days rest. An unsuitable piece is only used when its slot has nothing else. |
| Weather (`src/lib/weather.ts`) | Open-Meteo, for a city the person types, saved in `profiles.home_city`. The day's first forecast decides the outfit, so later changes don't swap it. With no city or no answer, the season decides and Home says so. |
| Character (`src/lib/figure.ts`, `scripts/figure`) | A sculpted 3D figure drawn like an illustration: three flat tones, ink outlines and a drawn face that blinks. Cloth has softer shading, a weave (denim, knit, jersey, wool), seams and stitching. 24 clothing and accessory shapes with collars, cuffs, folds, buttons and soles, five hairstyles, skin tone and hair colour. The front of a garment is painted with its real cutout. An optional pixel style. |
| Scene (`src/components/today/Scene.tsx`) | The backdrop follows the day's sky and the hour: clear, cloudy, rain, snow, dusk and night. |
| Phone display (`/today`) | Full screen, keeps the screen on, changes at midnight, checks for changes every 5 minutes, dims from 11 PM to 6 AM, and drifts a few pixels to protect OLED screens. Portrait and landscape. |
| Home card | The same outfit, with Wear this, Swap, Share, Change this outfit, Phone display and Settings. |

**Wear this** saves the outfit as today's plan and logs the wear, so every device then shows the same one. A **swap**
stays on the device where it was made until then. Character settings are also per device.

## Honest limits of the character

- It is a stylised figure, not a fitting. It shows colour, print and type of garment, not fit or drape.
- No photo is pasted on. `src/lib/garment-recipe.ts` reads each cutout and draws the cloth again: one even colour, its
  stripes, its pattern, or its print in flat colours. Folds, hands and hair don't reach the character. Pockets,
  buttons, rips and fading on the real piece are not drawn either. A part of a print that was covered in the photo stays missing.
- Only the front of each garment is photographed. The back is plain cloth, or the same stripes or pattern. A print on
  the back is unknown. A back photo would fix this.
- A photo that still has its background can't be read. The garment's labelled colour is used.
- Earrings, rings and other small accessories are listed by name but not drawn.
- MiniYou pictures are flat images, so they can't turn. The figure is separate for now.
- Clothes take their cut from the photo (`src/lib/figure-fabric.ts`): sleeveless, strapless or short sleeved, the
  neckline, and dress length. This covers T-shirts, tops and dresses; other types keep their own cut. The back is never
  photographed, so it is the same pattern, or plain cloth when the front has a print.
- The male and female models share one set of shapes. The vertex shader changes the build of body and clothes together.
- Not read from photos: long sleeves on T-shirts and tops, cropped tops, asymmetric necklines.

## A character that looks like the person

Settings > Character > **Look like me** reads one photo of a face and sets the options. Every option can be changed by hand.

- `src/lib/face-reader.ts` runs two MediaPipe models on the device (face points 3.8 MB, hair 0.8 MB, downloaded once).
  The photo isn't sent or stored. MediaPipe sends Google usage statistics.
- `src/lib/likeness.ts` turns points and pixels into `FigureLook`: skin, hairstyle and colour, beard, glasses, and
  `face`, 14 numbers from -1 to 1 plus a few colours. It runs in plain Node, without the models.
- `figure.ts` draws `face`: width, jaw and chin in the vertex shader, the rest in `drawFace`. Hair, beards and glasses
  are shapes. Without `face` the character looks exactly as before.
- It is a likeness in the character's own style, like a cartoon avatar, not a portrait. It suits a clear photo from the
  front. Hairstyle is a choice out of 12, so a ponytail or braids come out as the nearest one.
- Tuned on 24 made-up faces, never on a real person's. Known mistakes: shadow taken for stubble, thin moustaches and
  thin frames missed, white hair a little yellow in warm light. Skin follows the light in the photo.
- `tests/likeness-smoke.mjs` covers it with two made-up people.

## Changing the shapes

The body, clothes and hair are written as formulas in `scripts/figure/shapes.ts` and `locks.ts`. `npm run figure` turns
them into the files in `public/figure`; add names to rebuild only some, such as `npm run figure coat hoodie`. The app only
loads the shapes an outfit needs. Three things to keep, learned from feedback that the clothes looked wrong:

- Folds are smooth waves placed by hand. Random noise turns into blotches under flat-tone shading.
- `mesh.ts` thins triangles by direction as well as position, or the shading breaks into patches.
- Shapes are sculpted at doll proportions; `figure.ts` lengthens legs and trunk and shrinks the head when drawing.

No outside models are used, so there is nothing to license.

## Setting up the phone

1. Open DripDock in the phone's browser, sign in, and choose **Phone display** on Home.
2. Turn off battery saver, plug the phone in, and tap **Start**.
3. Optional: choose **Add to Home screen** in the browser menu.

### OnePlus 5T

From published specifications, not tried on the phone itself:

- Its [last official version is Android 10](https://www.gsmarena.com/oneplus_5t-8912.php), and
  [Chrome needs Android 10 or later](https://support.google.com/chrome/a/answer/7100626?hl=en). A phone still on
  Android 8 or 9 needs updating first. When Chrome drops Android 10, the installed version should keep working for a
  while without security updates.
- Keeping the screen on has worked [since Chrome 84](https://developer.chrome.com/docs/capabilities/web-apis/wake-lock).
- An outfit is about 35,000 to 65,000 triangles, drawn twice for the outlines, with no shadow maps or effects. The figure
  is limited to about 30 frames a second to keep an always-on phone cool. Heat over a full day needs checking on the real phone.
- Leaving any old phone charging all the time wears its battery. A timer plug helps.

## Next

1. **Try it on the real phone** for a day: smoothness, heat, and whether it stays on overnight.
2. **Clothes without manual photos.** In progress separately. The character is only as good as the cutouts, categories
   and colours that this step produces.
3. **Back photos,** where the import can find one.
4. **Morning reminder** on the person's main phone.
5. **MiniYou wearing the outfit,** as a labelled AI illustration through `recovered/image-studio`. It costs money per
   picture and needs a Gemini key.

Open-Meteo's [free service](https://open-meteo.com/en/terms) is for non-commercial use. If DripDock gets subscriptions
or adverts, it needs their paid plan or another provider.
