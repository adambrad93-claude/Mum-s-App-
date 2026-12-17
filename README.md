# Calories: a simple calorie counter

A very simple calorie-tracking app for Android phones, made for someone who isn't technical.

- **Big number on the home screen:** "calories left today", with a progress bar.
- **One tap to log favourite foods.** Anything added through "Add something else" becomes a button.
- **No weighing:** about 500 everyday UK foods come with household portions (1 slice, 1 mug, 1 medium, 1 tablespoon).
- **Barcode scanning** for packaged food (needs an internet signal).
- **Weekly weigh-in** with a simple chart, in stones and pounds or kilograms.
- **A gentle protein tally** (not a target).
- **Works with no signal, no account, no login.** Everything stays on the phone, and you can save a backup file.

It's an installable web app (PWA), hosted on GitHub Pages.

---

## Part 1: Put it online (one-off, about 5 minutes)

1. Push this repository to GitHub (it is already set up to deploy from the `main` branch).
2. On GitHub, open the repository and go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. Go to the **Actions** tab. The "Test and deploy to GitHub Pages" workflow runs on every push to `main`. If it hasn't run yet, open it and press **Run workflow**.
5. When it shows a green tick, the app's address is shown on the workflow run and under **Settings → Pages**. It looks like:
   `https://YOUR-GITHUB-NAME.github.io/REPOSITORY-NAME/`

Write that address down; you'll type it into Mum's phone.

## Part 2: Install it on Mum's Android phone

Do this with the phone in your hand, connected to Wi-Fi.

1. Open **Chrome** (the round red, yellow and green icon). Make sure it's Chrome and not another browser such as Samsung Internet.
2. Tap the address bar at the top, type the app's address from Part 1, and tap **Go** (or the arrow key).
3. The app opens and shows **Welcome**. Don't fill it in yet; install it first.
4. Tap the **three dots ⋮** in the top-right corner of Chrome.
5. Tap **Add to Home screen** (on some phones it says **Install app**).
6. If asked, choose **Install** (not "Create shortcut"), then tap **Install** or **Add** again to confirm.
7. Go to the phone's home screen. There's a new icon: a **green apple on a blue square**, called **Calories**. If you can't see it, swipe through the home screens or look in the app drawer, then press and hold the icon and drag it where she'll find it.
8. Tap the icon. The app opens full screen, without Chrome's address bar.
9. Fill in the **Welcome** screen:
   - **Daily calories:** the number agreed with her GP, or the figure from the [NHS Weight Loss Plan](https://www.nhs.uk/better-health/lose-weight/). The app never suggests a number itself. Below 1,200 it shows a gentle reminder to check with the GP.
   - **Show my weight in:** stones and pounds, or kilograms.
   - Tap **Start**.
10. Add her usual breakfast once (**Add something else → search "porridge" → 1 bowl**). From then on it's a big button on the home screen.
11. If you'd like to use barcodes: tap **Add something else → Scan a barcode**. Chrome asks to use the camera; tap **Allow** (or "While using the app").

**Tip:** while you're there, set up 5 or 6 of her regular foods and drinks (tea, toast, her usual lunch). This fills the home screen with one-tap buttons, so she'll rarely need to search.

### Updates
When you push changes, the phone picks them up automatically the next time she opens the app with a signal. It may take one extra open-and-close.

## Part 3: Backups and changing phone

All her information is stored only on her phone. To keep it safe:

1. In the app, tap **More → Save a backup file**. A file called `calorie-backup-YYYY-MM-DD.json` is saved in the phone's **Downloads** folder.
2. Copy that file somewhere safe: email it to yourself, or save it to Google Drive (open the **Files** app → **Downloads** → press and hold the file → **Share**).

**On a new phone:**
1. Install the app as in Part 2 and complete the Welcome screen.
2. Put the backup file on the new phone (for example, download it from your email).
3. In the app, tap **More → Restore from a backup file**, choose the file, then tap **Yes, restore it**.

Doing a backup every month or so is plenty. The More screen shows when the last one was made.

> Note: uninstalling the app or using Chrome's "Clear browsing data → Site settings / Cookies and site data" deletes the information on the phone. Make a backup first.

---

## How it works (for developers)

Plain HTML, CSS and JavaScript (ES modules). There's no framework, no build step and no npm dependencies. Everything in `public/` is deployed as-is.

```
public/
  index.html, styles.css, manifest.webmanifest, sw.js (offline cache)
  js/app.js        screens, navigation, actions
  js/db.js         IndexedDB (settings, entries, favourites, scanned products, weights)
  js/calc.js       calorie, portion, weight and favourite-ranking maths (pure, unit tested)
  js/search.js     food search (pure, unit tested)
  js/backup.js     backup file format and validation (pure, unit tested)
  js/off.js        Open Food Facts lookup (unit tested with a fake network)
  js/scanner.js    camera + BarcodeDetector, with ZXing as fallback
  js/chart.js      SVG weight chart
  data/foods.json  generated food database (~200 KB, ~55 KB compressed)
  vendor/zxing.min.js  ZXing barcode library (@zxing/library 0.21.3, Apache-2.0)
data-src/
  cofid-2021.xlsx         original CoFID 2021 spreadsheet from gov.uk
  everyday-foods.json     ~500 everyday foods: plain name, search words, CoFID code, household portions
scripts/
  build_foods.py   converts the two files above into public/data/foods.json (Python standard library only)
  make_icons.mjs   draws the app icons (needs Playwright)
tests/
  *.test.mjs            JavaScript unit tests (node --test)
  test_build_foods.py   CoFID conversion tests (unittest)
  layout-360.mjs        browser check at a 360px-wide phone screen (needs Playwright)
```

### Food data
- `build_foods.py` reads the **1.3 Proximates** sheet and keeps the food code, name, calories (kcal) per 100 g and protein per 100 g. "Tr" (trace) counts as 0; foods with no calorie figure ("N") are left out.
- Each everyday food in `data-src/everyday-foods.json` points to one CoFID food code, so its numbers come from CoFID. Composite items use CoFID's own composite foods (for example "Tea, infusion, average, with semi-skimmed milk"). The build fails if a code doesn't exist.
- Household portion weights are typical UK amounts, chosen by hand. They are sensible estimates, not exact measurements. For drinks the "grams" are millilitres; CoFID gives alcoholic drinks per 100 ml.
- To change foods or portions, edit `data-src/everyday-foods.json` (one food per line), then run:

```
python3 scripts/build_foods.py
```

  A test fails if `foods.json` is out of date.

### Running locally
```
cd public && python3 -m http.server 8000     # then open http://localhost:8000
```

### Tests
```
node --test tests/*.test.mjs                 # maths, search, backup, barcode lookup
python3 -m unittest discover -s tests        # CoFID conversion
node tests/layout-360.mjs                    # optional: full browser check at 360px wide (needs Playwright + Chromium)
```
GitHub Actions runs the first two on every push, and only deploys if they pass.

### Privacy
No accounts, analytics or tracking. The only network request the app makes is to Open Food Facts when a barcode is scanned; it sends only the barcode number.

## Licences and attribution
- **Food composition data:** McCance and Widdowson's *Composition of Foods Integrated Dataset* (CoFID) 2021, Public Health England / Office for Health Improvement and Disparities. Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- **Barcode product data:** [Open Food Facts](https://world.openfoodfacts.org), available under the [Open Database Licence (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/).
- **ZXing** barcode library: Apache License 2.0 (`public/vendor/ZXING-LICENSE.txt`).

These attributions are also shown in the app under **More → About**.
