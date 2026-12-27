# Cap wall

A web app for bottle cap collectors. It opens with a real collection: 352 caps (351 different) on five wooden map boards.

- Every cap has its own page: picture, maker, kind, lettering, notes and where it hangs.
- Click a cap on a board to open it, or an open hole to add one there.
- Search and filter by name, maker, country, color, kind or board.
- Add caps with a photo, name the unknown ones, track condition, spares and where each came from.
- Download everything as a spreadsheet or a backup file.

## Run it

There is nothing to install or build. The page loads its data with `fetch`, so it needs a web server:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

To put it online, use any static host. For GitHub Pages: Settings, Pages, deploy from a branch, root folder.

## Where changes are saved

| Where the app runs | Changes are saved |
| --- | --- |
| Published on claude.ai | With the page, on every device |
| Anywhere else | In that browser only (IndexedDB) |

Use the Backup page to move changes from one to the other. The files in `data/` are never changed by the app.

## Files

| Path | What it holds |
| --- | --- |
| `data/caps.json` | One cap per line |
| `data/makers.json` | Breweries, bottlers and brands |
| `data/boards.json` | The five boards and their open holes |
| `img/caps/` | One picture per cap, named by its `id` |
| `img/boards/` | Each board, cut out from the photos |
| `js/collection.js` | Merges saved changes with the built-in caps, search and filters |
| `js/store.js` | Saving, on claude.ai or in the browser |
| `js/cropper.js` | Photo crop and zoom |
| `js/app.js` | Pages and events |

In `data/caps.json`, `sure` is how firm the name is: `yes` (read from the cap), `guess` (matched by its design) or `no` (not identified). `at` is the spot on a board: board, then left, top and radius in percent of the board's width and height (radius is percent of width). `partial` marks a cap the photo cut off.

Brand names and logos belong to their owners.
