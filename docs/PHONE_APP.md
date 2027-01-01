# Phone app

DripDock's own screens inside an Android app, so that an old phone, or a current one on a charger or dock, can show
Today's fit. The website's code is shared, not copied: the app is the same React source built without a server.

| Part | Where |
| --- | --- |
| Serverless build of the site | `vite.phone.config.ts`, `phone/`, `npm run build:phone` |
| Android shell: one WebView, photo picker, camera, downloads | `android/`, `./android/build.sh` |
| Screen saver (`DisplayDream`) | Android starts it when the phone charges or docks, if the person chose DripDock |
| Demo with sample clothes and no account | `npm run build:demo` gives one file, `dist-demo/index.html` |
| Sample app, with its own icon and a "Sample" mark on every screen | `SAMPLE=1 DEMO=1 ./android/build.sh`. Adding clothes there points to the real app |
| Emulator test | `.github/workflows/android.yml`, `tests/android/run.sh` |

The app uses the same account and database as the site. Its files are inside the APK, so a change reaches phones only
when a new APK is installed.

## Use it as a display

1. Install the APK, open DripDock and sign in.
2. Open **Phone display** from Home and choose **Show this whenever the phone is charging**. Android's screen saver
   settings open. Choose **DripDock**, then set **When to start** to **While charging**. "While docked and charging" ignores an ordinary charger. The wording
   differs by phone.
3. Plug the phone in and let the screen turn off by itself.

Some makers hide the screen saver setting. **Phone display** in the app still works there: it keeps the screen on
while it is open.

## Limits

- Android 8 or later. iPhones can't install it, so they use the website.
- The AI stylist and packing lists need the site's server and are hidden in the app.
- The APK is signed with a key made on the machine that built it. An APK built elsewhere won't install over it: remove
  the old one first (the wardrobe is in the account, not on the phone). A store release needs a permanent key.
- The wardrobe and the day's weather need a connection when the app starts.

## Tested

On an emulated Android 14 phone: the app opens on the sign-in page, and with sample clothes Home and the screen saver
show Today's fit. Signed out, the screen saver asks the person to sign in. The in-app
button opens the phone's screen saver settings. In one of about ten starts the screen saver was not running after 45
seconds; the cause was not found. Since then it restarts its page if Android ends it. Not tested: a real phone, signing in,
camera and gallery upload inside the app, downloads, Android 8 to 13.
