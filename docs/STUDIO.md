# Game studio: design plan

A local, offline app for making Pokémon-style games without code. Finished
games are standalone apps, not `.gba` files. The original ROM patch editor
stays available as a separate mode (`rom.html`).

## Decisions

| Topic | Decision |
| --- | --- |
| ROM hacks | A ROM is something to import from. Output is a standalone app. |
| Art | The app ships only original starter art. Community art arrives through an importer, with credits. |
| Generation | Gen 3 look first. Gens 4 and 5 are styles in 2D; no 3D maps. |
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

Status: all five are built.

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
more than 30. Maps are watched too: over 2% fewer people, items or presents on
them also waits for the owner.

### 5. Safeguards
- Existing projects never update unless the user agrees.
- CI never commits or uploads expansion assets, including screenshots. Reports
  contain names, counts and hashes only.

## How the emerald-expansion pieces fit together

| Piece | Where |
|---|---|
| Importer (pure TypeScript, reads a folder or ZIP) | `src/import/expansion.ts`, with `cpp.ts` for the C tables and `png.ts` for palettes |
| Adding to and updating a project, "My assets" | `src/import/library.ts` |
| Library storage and screens | `src/studio/library/`, `desktop/library.ts` |
| Approved version | `community/emerald-expansion.json`, read from `main` through raw.githubusercontent.com; the copy built into the app is the fallback |
| Weekly check | `.github/workflows/emerald-expansion.yml`, `scripts/expansion/` |

The C sources are read by a small preprocessor, not by patterns, so config
switches, macros and ternaries resolve the way the real build resolves them.
Checked on 1.17.3 and 1.18.0: 1,571 Pokémon and forms. Stats, types and dex
numbers agree with Pokémon Showdown for all 1,443 that exist in both; three
Mega/Unbound weights differ.

**Versions in projects.** Pack files live in `packs/<pack>-<content hash>/`
and each project records the version plus a fingerprint of every entry as it
was added. An update is only offered, never applied by itself. It skips
anything edited or deleted since, and undo works because the old files keep
their own paths until the project is next opened.

**Running the check.** `npm run check:expansion` does the whole thing locally
and changes nothing (needs `npm run desktop:build`, `tsx desktop/build.ts
--runtime`, and a display such as `xvfb-run`).

- *Approve a held version:* Actions → Check emerald-expansion → Run workflow →
  type the version. Broken versions can't be approved this way.
- *Roll back:* change `"use": "current"` to `"use": "previous"`. The next
  release that passes switches it back to `current`.
- *Also held:* more than 10% of Pokémon (at least 30) redrawn, or the importer
  having to leave out something new, such as a move the battle engine lacks.
- The job that handles downloaded files can only read this repository. A second
  job, which never sees those files, does the commit or opens the issue.
- GitHub runs schedules only from the default branch, and pauses them after 60
  days without activity in a public repository.

## Maps from emerald-expansion
`src/import/maps.ts` turns each map into an ordinary studio map, so everything
on it can be edited: tiles, walls, ledges, doors, neighbours, people, trainers
and what they say, shops, healing, signs, items on the ground and wild Pokémon
in grass and caves.

- A tileset becomes two pictures (shared tiles and the place's own tiles). Each
  16×16 block gives a ground tile and, if needed, one drawn over people.
- Choosing a map also brings its buildings and what they use. Links to maps
  that aren't in the game stay open, and join up when those maps are added.
- "Add everything" leaves maps out: there are more than 900.
- Without the story, people say what they'd say at the start of the game, and
  those who only appear later are left out.

### The original story
"Hoenn, with its story" on the new-game screen, or "Include the original story"
under Maps in the library. `src/import/story.ts` turns scripts into the same
events people make themselves: jumps become "if", the original's flags and
variables become named switches and numbers, and several people can walk at
once. A map's own scripts become triggers for arriving, stepping, or just
before the map is seen.

- What only the original's code can do is left out and counted in the notes.
  `extras.ts` rebuilds the small side scenes: the fan club, reporters,
  phrase-picking and size records. Contests, coin games, Secret Bases and link play use the studio's
  own versions (`engine/attractions.ts`, `engine/friends.ts`).
- **Tutors:** ROMs number tutor moves separately; `findTutors` finds the list by
  who can learn them. Menus with a price on each line become a shop or lessons.
- **Berry powder:** the original makes it with friends. Here the person who
  wants it lends a crusher (`crush`).
- **Light:** gyms that brighten with each win use `light`, which lasts until the
  player leaves. Contest winners are painted for the museum by themselves.
- **Furniture:** dolls use their sprites; everything else is drawn from the top
  layer of the Secret Base tiles (`furniturePic`). It can stand, lie flat or hang
  on a wall, and fill several squares. `rom-decor.ts` finds the list in a ROM.
- `Story.rare` writes out the code behind one-off scenes as ordinary steps:
  tides, the tower and island that come and go, the lottery, the bike race, and
  the caves that open in strange weather. Mirage Island shows up 1 day in 24;
  the original's odds are 1 in 65,536.
- Constants come from the headers listed in `readMaps` and from `.equ`/`.set`
  in the scripts. A comparison with an unknown name is quietly false, so a new
  header has to be added to both that list and `wanted` in `expansion.ts`.
- The Battle Frontier, Battle Tents and Trainer Hill (`import/frontier.ts`)
  bring their opponents, leaders and prize counters. The people at the desks
  get events in our own words. From emerald-expansion only, not from a ROM.
- Gym puzzles that run as code are read from it (`import/puzzles.ts`): gates,
  beams, bins. Tile swaps in scripts become `tile` steps.
- An event that could only ever start itself again stops instead (`unstick`),
  so a missing menu can't trap the player.
- Checked by an automatic player that goes from New Game to the Hall of Fame:
  Emerald's story from the source and from a ROM, and FireRed's from a ROM.
  Its team was boosted, wild battles were off, and it follows a list of goals,
  so optional scenes and difficulty weren't covered. Kanto's story from the
  emerald-expansion source hasn't been played.

### Things scripts rely on
- *Boulders:* a trigger can wait for a boulder (`when: 'push'`); a boulder with
  a script falls down a door it is pushed onto and runs it.
- *Lifts:* a door's `sets` keeps a number, so a shared room knows the way back.
- *Items:* `sets` turns a switch on when picked up, kept only where the story asks.
- *Waking up:* `rest` says where; `heal` with `stay` leaves it alone.
- *Ferries:* the harbour's list comes from the code (`findFerry`, `seagallop.c`).

A present is given once. `src/import/gifts.ts` wraps it in a story switch, and
the same script followed again with the game's own flags set gives what the
person says afterwards.

## Importing from a ROM
`importRom` in `src/import/rom.ts` turns a `.gba` file into an ordinary pack
(id `rom-…`), so the library, updates and credits work as they do for
emerald-expansion. The file never leaves the computer and isn't kept.

- Tables come from the ROM editor's readers in `src/core`, which find them by
  content. Extra ones (icons, portraits, Pokédex pages) are in `rom-bytes.ts`.
  What can't be found is left out and named in the pack's notes.
- `rom-scripts.ts` follows each person's script as the game would the first
  time you talk to them, and turns it into blocks.
- `rom-tables.ts` holds names and command sizes for each family of games. It is
  generated: `python3 scripts/gen-rom-tables.py <pokeemerald> <pokefirered>
  <pokeruby> <pokeemerald-expansion> > src/import/rom-tables.ts`.
- Checked by importing ROMs built from the sources and comparing every map,
  trainer and Pokémon with the sources themselves.

- `rom-story.ts` turns the ROM's compiled scripts back into the lines the source
  has, so both go through the same `story.ts`. Command sizes, menus, trades,
  waking-up places and ferry stops are found by shape, never by address.

- `rom-frontier.ts` finds the Battle Frontier and phone contacts the same way:
  each list by its shape, then checked against another one. If two places fit
  equally well, neither is used.
- People told apart by name in the source (reporters, the quiz lady…) are found
  by the routines they call. Lines that can't be traced use our own words.
- Ruby and FireRed call some routines by older names; `NOW` in `rom-story.ts`
  matches them up.

Not imported: custom code, and names for single buildings (a ROM only has the
town's name, so rooms are numbered).

## Music and sounds
Imported songs stay as notes and instruments, not recordings. That keeps each
one small and makes it repeat without a gap.

- `src/engine/song.ts` holds the format (`.song` files) and the player, which
  follows the games' own sound driver. `audio.ts` keeps it two seconds ahead.
- `src/import/songs.ts` reads MIDI files the way `mid2agb` does, and song data
  from ROMs. `music.ts` gives songs names and picks battle music for trainers.
- A ROM's song table is only trusted when nearly every song its maps ask for
  can be read from it.
- Songs share recordings: `audio[id].samples` lists the files a song plays.
- Maps and trainers bring their own music. A game's first imported map also
  sets the title and battle music, unless you've chosen some (Settings, Music).
- Checked in two ways: the same songs read from the source and from a ROM built
  from it come out identical, note for note. The sound was compared with
  recordings from the mGBA emulator, one instrument at a time.

## Evolutions
`src/engine/evolution.ts` decides. An evolution can need a time of day (the
computer's clock), a held item, a map, a move, friendship, gender, nature,
party members, items in the bag, steps walked, or luck fixed per individual.
If several fit, the one with most conditions wins. There is no trading, so
trade evolutions use an item, by default the Linking Cord. Where the source
names a place, the maker picks the map; until then it doesn't happen. The few
that count things during battle, need map weather, or belong to a story event
import as "doesn't happen by itself".

## Getting around
Surf, Waterfall, Cut, Rock Smash and Strength work outside battle when a party
member knows the move, or the bag holds an item with the "field move" effect.
Surfing isn't a saved state: whoever stands on a water tile is surfing. Things
in the way are characters with an `obstacle`; they return when you come back.
Maps keep separate wild Pokémon for land, surfing and each of three rods.

## Mega Evolution
`species.mega` lists forms, each by a held item (effect `mega`) or a known
move. A form is an ordinary Pokémon entry, so its stats and pictures can be
edited like any other. `GameDex` gives the simulator an item per stone. The
change lasts for one battle and is never written to the save.

## Battle forms, Tera and Dynamax
Forms that come and go in battle, such as with weather or low HP, revert
afterwards. Terastallizing and Dynamaxing are off until a project names the key
item that allows them (`rules.tera`, `rules.dynamax`).

## Phone and television
A shared event can be someone to call (`phone`) or a programme (`tv`), each
once a condition holds. With `soon`, it calls once by itself that many steps
later. `engine/phone.ts` has the menu, the calls and the built-in shows.

## Berry trees and timed steps
The `every` block runs its steps once, then again after some real-world hours.
Imported berry trees are characters that use it. Berry patches (`patch`)
are planted, watered and picked; what grows and how fast is on the item (`grows`).

## Double battles
A trainer can be double, bring a second trainer, or fight beside a partner, and
wild Pokémon can come in pairs. Battle events carry the slot they belong to.
Trainers' Pokémon can have a set ability, nature, IVs, EVs and shininess, and
trainers can carry medicine.

## Eggs, following and saves
`nursery.ts` looks after Pokémon and lays eggs. An egg is a party member with
steps left and no HP, so it can never battle. 
`rules.follow` lets the first Pokémon walk behind the player. Games keep three
save files; older single saves still open.

## Your own abilities
`project.abilities`: each is a list of parts (stronger moves, protection, stat
changes on coming in, weather and so on), and can also do what a built-in one
does. `engine/battle/abilities.ts` turns them into simulator handlers; handlers
for the same moment run in turn. Ids start with `custom`. Built-in abilities the
simulator knows only by name, such as Levitate, can't be built upon.

## Playing with a friend
`friends.ts` trades and battles over `link.ts`: the desktop app finds others on
the same network, and two browser tabs can talk for testing. Over the internet,
one player sends an invite and the other sends back a reply, by any chat; the
games then talk directly (WebRTC). Finding a way through asks a public STUN
server, which sees both addresses; nothing else leaves the computer, and only
when someone chooses to play this way. There is no relay, so some networks
can't connect. Both copies must
be the same version of the same game (`stampOf`). Whatever arrives is checked
and rebuilt before use (`readMon`).

## Look and types
`Project.look` holds the title picture, box colours and battle scenes.
`Project.types` and `Project.matchups` add types and change the chart.

- *Style:* `look.style` is Generation 3's unless set to `gen4` or `gen5`. It
  changes box shapes and colours (`panel`), adds ground shadows and, for Gen 5,
  makes Pokémon breathe in battle. Choosing one also sets the DS screen
  (256 × 192). Maps from DS games can't be imported; they are 3D.
- *Moving Pokémon:* a picture made of three or more square frames, below or
  beside each other, plays as a loop in battle (`frameOf`). Any size works.

## Screens: frames, backgrounds and fonts
- `project.art` holds artwork by id; the look, maps and scenes name an id (or,
  in older projects, a file). `engine/art.ts` resolves both.
- `import/screens.ts` reads them from emerald-expansion: `text_window/N.png`
  (3 × 3 squares of 8), battle backgrounds as tiles + map + three palettes
  (`battle_environment.h` says which go together, and which special maps use
  which), and letter sheets with widths from `src/fonts.c` and the order from
  `charmap.txt`. Backgrounds have places to stand drawn on them (`pads`), so
  wider views slide the halves apart and stand Pokémon on them.
- A game's first imported map brings the four usual backgrounds with it.
- Frames replace plain boxes only; coloured boxes, such as HP, stay as they are.
- Own fonts: TTF, OTF, WOFF, or a sheet 16 letters across. Anything a font
  lacks falls back to the built-in letters. From a ROM,
  `rom-screens.ts` finds all three by shape; Ruby and Sapphire list their fonts
  another way, which `findOlder` reads.

## Opening scene
`engine/opening.ts` draws `project.opening`: shots of pictures that go from one
pose to another. It plays once, before the title. Time follows the music's own
clock when sound is on. Shots snap to the tempo, read from imported songs.

## Move animations
`engine/battle/anims.ts`: an animation is a list of steps (throw, beam, burst…).
A move uses its own (`project.anims[move]`), else the maker's for its type and
kind (`Fire/Special`), else the original
recording for it or the move it's based on (`project.clips`, unless `plainAnims`),
else a ready-made one by name or type. Screen flashes
swell once and stay below half strength; players can turn effects off.

A `move` step plays another move's animation, with its own colours, speed, size,
stretch and sides. `cast` follows those to what they're made of; a move borrowing
from itself gets the original, so it can't go round in circles.

**Recordings.** `import/anims.ts` runs emerald-expansion's own animation code and
writes down where every picture is, frame by frame, once from each side.
`c-machine.ts` is a small C interpreter (no `eval`), `gas.ts` assembles the
scripts, `cpp.ts` handles the macros. `engine/battle/clips.ts` stores and plays
them. Not recorded: waves that bend a picture line by line, and Power Shift and
Triple Arrows, which never finish. ROMs don't provide recordings. Screens fade no
faster than a sixteenth per frame, slower than the original, because quick
flashes can hurt people. Changing which files the importer reads changes `content`
in `community/emerald-expansion.json`: work it out again for both versions.

## Testing
The test window can turn off walls or battles (`PlayOptions.testing`). Exported
games never set it.

## Special rules for events
- *Safari:* lends balls and steps; wild Pokémon are met with balls, bait and
  rocks. Bait and rocks shift the odds the way FireRed does. How often a
  Pokémon flees is ours: 1 turn in 5 if it's hard to catch, else 1 in 10.
- *Roaming:* the Pokémon moves next door when the player changes maps (1 time in
  16 anywhere), shows up in 1 of 4 encounters where it is, and flees after a turn.
- *Series:* fights copies of the party, so nothing is lost or gained. It can be
  a row, a tournament, rooms with doors, or a maze built from your own maps.
- *Catching lesson:* a wild battle someone else fights; its ball always holds.
- *Eggs* know moves both parents know and it would learn anyway, plus moves only
  parents can pass on.

## Later
Custom window icons on Windows, signed builds.


## Two builds of every game
Test ROM reading on both builds the decomps can make: the matching one
(`make compare`, byte for byte the retail game, needs agbcc) and `_modern`.
The compilers lay data out differently: only one rounds byte lists up to four,
and tables come in another order. The imports of both should be the same apart
from addresses.

## Checking on every system
`.github/workflows/desktop.yml` runs on real Windows, Mac and Linux machines
when the desktop code changes. `scripts/play-export.ts` exports the starter
game, unzips it as that system would, plays, saves and reopens it, then the
installer is built and the studio opened. Only original art is used.

## Releasing the studio

1. Set the new version in `package.json` (`npm version --no-git-tag-version x.y.z`).
2. Merge it to `main`. `release.yml` builds the installers, opens the studio on
   all four systems, then tags the commit and publishes a pre-release with
   checksums. A version that already has a release is left alone.

The site links to the version in `package.json`, so for the few minutes until
the release is up those links don't work.

File names are set in `electron-builder.yml`; `src/studio/Downloads.tsx` and
`.github/release-notes.md` use the same ones.

## The first-game guide

`src/studio/guide-steps.ts` lists the steps. Each looks at the real project to tell
whether it's done, so people can do them in any way or order. `at` lists the
controls to outline (`data-g` attributes). Progress is kept per project on this
computer, never in the project file.
