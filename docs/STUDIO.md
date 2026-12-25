# Game studio: design plan

A local, offline app for making Pokémon-style games without code. Finished
games are standalone apps, not `.gba` files. The original ROM patch editor
stays available as a separate mode (`rom.html`).

## Decisions

| Topic | Decision |
| --- | --- |
| ROM hacks | A ROM is something to import from. Output is a standalone app. |
| Art | The app ships only original starter art. Community art arrives through an importer, with credits. |
| Generation | Gen 3 look first. Gens 4 and 5 are later work, in 2D. |
| Rules | Pick a generation's battle rules, then mix freely. |
| Platforms | Windows, macOS and Linux. |

## Shape

- `src/engine/`: project format, smart terrain, world rules, battles
  (`@pkmn/sim`), and the canvas runtime. No React.
- `src/starter/`: original art and the demo game.
- `src/player/` + `play.html`: the finished game's page.
- `src/studio/` + `index.html`: the editor.
- `desktop/`: the Electron shell and the exporter.

The editor's test window and the exported app run the same engine, so what you
test is what you ship. A project is plain JSON plus files. Every edit is one
undo step, and saving is automatic.

## Principles for the interface

- Drag it, or click it: every drag has a click and a keyboard route.
- Undo instead of "are you sure?".
- Plain words, no ids or hex.
- Problems are listed with a link to the place that fixes them.

## Milestone 1

A small complete game made in the editor and exported as an app: two joined
maps, a house, an NPC event, wild battles and catching, a trainer, and saving.

## After milestone 1, in this order

### 1. emerald-expansion importer
- Accepts a folder or a ZIP.
- Brings in sprites, characters, trainers and Pokémon data.
- Artist credits carry through to exported games.

### 2. Shared asset library
- Import once, then use the assets in every project, offline.

### 3. One-click "Add emerald-expansion assets"
- On the new-game screen and in the asset library.
- Shows what it is, the download size and the credits before downloading.
- Downloads the approved version from GitHub and verifies its checksum.
- "Choose a folder or ZIP" stays as the offline option.

### 4. Automated update pipeline (GitHub Actions, weekly)
- Finds new tagged releases and runs the real importer on them.
- Tests expected files and image sizes; Pokémon, move and character counts;
  broken references; a sample game that loads, battles and exports; and sprite
  comparisons with the last approved version.
- **Clean pass:** commits the version and checksum straight to the
  approved-version file, without a pull request. The app reads that file, so no
  app release is needed.
- **Failure:** keeps the last good version and opens an issue saying what broke.
- **Held back:** anything that removes Pokémon or sprites, or changes a lot of
  stats, opens an issue for the owner to approve.
- The file keeps the previous approved version, so a rollback is one line.

Proposed meaning of "a lot": more than 2% of existing Pokémon (at least 10)
with any changed base stat, type or ability, or any single base stat moving by
more than 30.

### 5. Safeguards
- Existing projects never update unless the user agrees.
- CI never commits or uploads expansion assets, including screenshots. Reports
  contain names, counts and hashes only.

## Later
Importing expansion maps, importing from a ROM, DS-style looks, custom window
icons on Windows, signed builds.
