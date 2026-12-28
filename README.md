# Cap wall

A web app for bottle cap collectors. It opens with a real collection: 352 caps (351 different) on five wooden map boards.

- Every cap has its own page: picture, maker, kind, lettering, notes and where it hangs.
- Click a cap on a board to open it, or an open hole to add one there.
- Open a board full screen to zoom, move and tilt it in 3D.
- Search and filter by name, maker, country, color, kind or board.
- See where they come from on a world map, by country, US state and brewery.
- Point the camera at a cap in a store to see if it is already in the collection.
- Add caps with a photo, name the unknown ones, track condition, spares and where each came from.
- Download everything as a spreadsheet or a backup file.

## Run it

There is nothing to install or build. The page loads its data with `fetch`, so it needs a web server:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Put it online

Any static host works. For GitHub Pages: Settings, Pages, Deploy from a branch, pick the branch and the root folder. Every push to that branch then updates the site. On a free GitHub plan the repository has to be public.

## Put it on an iPad or phone

Open the site in Safari, tap Share, then Add to Home Screen. Always use it from that icon: Safari and the home screen app each keep their own changes. Open it once on Wi-Fi and leave it open for about a minute: it keeps a copy of itself and every cap picture, and then opens without a signal. When online, it always uses the newest files. Left in the background for 20 minutes or more, it loads the newest version when reopened.

## Boards full screen

| | Touch | Mouse | Keys |
| --- | --- | --- | --- |
| Tilt | Drag | Drag, or right-drag at any time | Arrows, or Shift and arrows |
| Zoom | Pinch, or double tap the wood | Wheel, or double click the wood | + and - |
| Move | Drag once zoomed in | Drag once zoomed in | Arrows once zoomed in |
| Start over | Reset | Reset | 0 |

The Tilt and Move buttons fix what dragging does. The wood edge and the raised caps are drawn from the flat board picture, so a board needs no extra files. Up close, the separate cap pictures are used because they are sharper. It needs WebGL 2 (Safari 15 or newer); without it, the board only has a Zoom in button.

## Checking a cap with the camera

The camera needs `https` (or `localhost`). The photo is compared on the device and is not uploaded or kept. The app shows the closest caps next to the photo, with one of three answers:

| Score of the best match | Answer |
| --- | --- |
| 0.70 or more | Looks like you have it |
| 0.55 to 0.70 | Not sure, compare these |
| Under 0.55 | No close match, it may be new |

The scores were measured on 413 cap views from 38 new photos of the boards, leaving out the view each cap picture was made from. The right cap came first 91% of the time and was in the top three 94% of the time. At 0.70, 83% got the top answer. If the cap had not been in the collection, 10% would still have got it, mostly from the same design in another color. That is why the pictures are always shown side by side. Strong glare from a lamp is the main cause of misses. Seven loose caps on a table were also tried: the two that are in the collection got the top answer, and none of the other five did.

A photo of a cap added in the app is used for matching as well, on the device where it was added.

## Where changes are saved

| Where the app runs | Changes are saved |
| --- | --- |
| Published on claude.ai | With the page, on every device |
| Anywhere else | On that device, in that browser or home screen app only (IndexedDB) |

Use the Backup page to move changes from one to the other. The files in `data/` are never changed by the app, and updating the site does not touch saved changes. They are matched to caps by `id`, so do not rename an `id`.

## Files

| Path | What it holds |
| --- | --- |
| `data/caps.json` | One cap per line |
| `data/makers.json` | Breweries, bottlers and brands |
| `data/boards.json` | The five boards and their open holes |
| `data/world.json` | Country and US state shapes, and where each maker is. Built by `tools/map.cjs` |
| `img/caps/` | One picture per cap, named by its `id` |
| `img/boards/` | Each board, cut out from the photos |
| `js/collection.js` | Merges saved changes with the built-in caps, search and filters |
| `js/store.js` | Saving, on claude.ai or in the browser |
| `js/cropper.js` | Photo crop and zoom |
| `js/map.js` | The world map |
| `js/full.js` | Boards full screen, in 3D |
| `js/match.js` | Compares a photo with the cap pictures |
| `js/check.js` | The camera page |
| `js/app.js` | Pages and events |
| `sw.js` | The copy kept for opening without a signal. New files the app loads must be added to its list |

In `data/caps.json`, `sure` is how firm the name is: `yes` (read from the cap), `guess` (matched by its design) or `no` (not identified). `at` is the spot on a board: board, then left, top and radius in percent of the board's width and height (radius is percent of width). `partial` marks a cap the photo cut off.

Map shapes are from Natural Earth (public domain). City locations are from GeoNames (CC BY 4.0).

Brand names and logos belong to their owners.
