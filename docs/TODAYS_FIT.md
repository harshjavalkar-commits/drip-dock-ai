# Today's fit

One outfit each morning, chosen for the weather, worn by a character that turns around, on a phone that stands on a
shelf. The idea comes from the "my tv picks my outfits" reel. Here a phone replaces the custom hardware, and the
character is dressed automatically instead of by hand in Blender.

## Built

| Part | How it works |
| --- | --- |
| Daily pick (`src/lib/today.ts`) | Rules on the device, no AI. Same outfit all day. Today's plan always wins. Tops worn in the last 6 days rest. An unsuitable piece is only used when its slot has nothing else. |
| Weather (`src/lib/weather.ts`) | Open-Meteo, for a city the person types, saved in `profiles.home_city`. The day's first forecast decides the outfit, so later changes don't swap it. With no city or no answer, the season decides and Home says so. |
| Character (`src/lib/figure.ts`) | A 3D figure whose clothes are shaped by category. The front is painted with the real cutout. Pixel or smooth style, with skin tone, hair and hair colour. |
| Phone display (`/today`) | Full screen, keeps the screen on, changes at midnight, checks for changes every 5 minutes, dims from 11 PM to 6 AM, and drifts a few pixels to protect OLED screens. Portrait and landscape. |
| Home card | The same outfit, with Wear this, Swap, Open in Studio, Phone display and Settings. |

**Wear this** saves the outfit as today's plan and logs the wear, so every device then shows the same one. A **swap**
stays on the device where it was made until then. Character settings are also per device.

## Honest limits of the character

- It is a stylised figure, not a fitting. It shows colour, print and type of garment, not fit or drape.
- Only the front of each garment is photographed. The back uses the main colour, or repeats the front for stripes,
  checks and similar patterns. A back photo would fix this.
- A photo that still has its background is not painted on. The garment's labelled colour is used.
- Earrings, rings and other small accessories are listed by name but not drawn.
- MiniYou pictures are flat images, so they can't turn. The figure is separate for now.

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
- The figure avoids shadows and effects, draws about 170 pixel rows in pixel style, and is limited to 25 frames a
  second to keep an always-on phone cool. Heat over a full day needs checking on the real phone.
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
