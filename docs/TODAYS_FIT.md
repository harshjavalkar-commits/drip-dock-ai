# Today's fit: proposal

Status: planned, not built. Inspired by the "my tv picks my outfits" reel, seen as stills only, without sound.

## What the reel shows

A small desk display that shows one outfit each morning at 7. A character wears it and turns through 360 degrees,
beside the garment names, the feels-like temperature and an umbrella hint. The maker photographs clothes front and
back, then models every outfit by hand in Blender and captures it every few degrees.

## What to take from it

- **One answer, not a gallery.** Home gives three ideas today. A single confident pick is quicker to act on.
- **The weather is the reason.** "Feels like 9°, rain later" explains a coat better than a match score.
- **It is there every morning** without being asked for.
- **Seeing it on a person** is more fun than seeing it laid flat.

The hand-made 3D doesn't carry over: nobody will model their own wardrobe. Nor should the pixel-art TV look, since
DripDock needs its own identity. Hardware is out of scope.

## Steps

### 1. Today's fit on Home

One large card at the top of Home: the outfit, the feels-like temperature, rain, and one line of reasoning.
Actions: **Wear this** (logs it), **Swap** (next pick, keeping locked pieces) and **Open in Studio**.

- An outfit already planned for today always wins.
- The pick stays the same all day, and avoids what was worn in the last week.
- The styling engine gains temperature and rain: layers when cold, no sandals in rain, no shorts below a set temperature.
- The person types a city, kept in the existing `profiles.home_city`. No location tracking. Only the city goes to the weather service.
- With no city or no weather, the card still works from the season and says so.
- `MiniYou` stands beside the real garment cutouts. It is not shown wearing them yet.

No AI is needed, and nothing is invented.

### 2. MiniYou wearing it

Generate one illustration of MiniYou in today's outfit. The recovered `image-studio` backend already does this,
with a daily limit of 10, caching, and approval by the person before anything is kept.

- Always labelled as an illustration, with the real garments shown beside it.
- Made when the person taps, not automatically, since each image costs money.
- Used only for MiniYou pictures. Its other mode, which replaces a garment's own photo with a generated one, stays off:
  it breaks the rule that garment photos are never redrawn.

### 3. Morning reminder

A notification at a time the person picks. On iPhone, web notifications work only after adding the app to the Home Screen.

### 4. Turning around

A 360-degree view needs a back photo for each garment and many matching images per outfit. Generated angles tend to
disagree with each other, so a logo or a pattern would shift as the figure turns. Collect optional back photos first,
offer a front and back flip, and revisit a full spin if quality allows.

## Needed before starting

- **A weather service.** The reel's screen credits Open-Meteo. Its [free service](https://open-meteo.com/en/terms) is for
  non-commercial use only; an app with subscriptions or adverts needs a paid plan.
- **For step 2,** a Gemini API key on the Supabase project, and a spending limit.
- **Good cutouts, colours and categories.** The pick is only as good as the wardrobe details.
