# Game Studio

**Make your own Pokémon-style game, or a hack of one you own, and share it as a
normal app for Windows, Mac or Linux. No code, and no internet needed.**

![A double battle: Rimeizard, a made-up Pokémon, uses the made-up move Aurora Breath](docs/images/battle.png)

**[Download the test version](https://github.com/theReuben/global-rom-editor/releases)**
· [Try it in your browser](https://thereuben.github.io/global-rom-editor/)
· [Edit a ROM directly](#edit-a-rom-directly)

Nearly every picture here is from *Pokémon Frostfall*, an example game made for this
guide. Its town, blue Charizard, Aurora type, moves and trainer aren't in any
official game. The [recipes](#recipes) show how to make things like them.

**Contents**

1. [Install it](#1-install-it)
2. [Get some Pokémon](#2-get-some-pokémon)
3. [Start a game](#3-start-a-game)
4. [Find your way around](#4-find-your-way-around)
5. [Recipes](#recipes): [a town](#build-a-town) · [wild Pokémon](#choose-the-wild-pokémon) · [a new Pokémon](#invent-a-pokémon) · [an evolution](#add-an-evolution) · [a new type](#invent-a-type) · [a move](#invent-a-move) · [an ability](#invent-an-ability) · [a story scene](#write-a-scene-with-choices) · [a boss](#make-a-boss-trainer) · [the look](#change-the-look) · [your own files](#use-your-own-art-and-music)
6. [Test it](#test-it)
7. [Export and share](#export-and-share)
8. [Edit a ROM directly](#edit-a-rom-directly)
9. [Questions and problems](#questions-and-problems)

## 1. Install it

| Your computer | Download from the [releases page](https://github.com/theReuben/global-rom-editor/releases) |
|---|---|
| Windows | `Game-Studio-Windows.exe` |
| Mac with an M1 chip or newer | `Game-Studio-Mac-arm64.dmg` |
| Older Mac with an Intel chip | `Game-Studio-Mac-x64.dmg` |
| Linux | `Game-Studio-Linux.AppImage` |

This early version isn't signed, so your computer will warn you the first time:

- **Windows:** choose **More info**, then **Run anyway**.
- **Mac:** try to open it once, then go to **System Settings → Privacy &
  Security** and choose **Open Anyway**.
- **Linux:** allow the file to run as a program in its properties, then open it.

The browser version has the same editor, but only the desktop app can export
games.

## 2. Get some Pokémon

The studio comes with original starter art and no Pokémon. You add those
yourself, once, and can then use them in every game without the internet.

**From the community.** In **Assets**, choose **Add emerald-expansion assets**.
This brings in 1,571 Pokémon and forms, plus characters, trainers, maps and
music, from
[pokeemerald-expansion](https://github.com/rh-hideout/pokeemerald-expansion).
Its artists are added to your game's credits.

<img src="docs/images/get-expansion.png" width="480" alt="The Add emerald-expansion assets window, with the version, download size and credits">

**From your own ROM.** Choose **Import from a ROM** and pick a Ruby, Sapphire,
Emerald, FireRed or LeafGreen file, or a hack of one. The file never leaves your
computer. Hacks that change the game a lot may only import in part.

After that, choose **Add from library** in the Maps, Pokémon or Trainers tab.
You can search by name or type.

![Searching the library for Ice types](docs/images/library.png)

## 3. Start a game

Choose **New game** and pick a starting point:

| Start with | Good for |
|---|---|
| **Small example game** | Seeing how things are done, then changing them |
| **Empty map** | A completely new game |
| **Hoenn, with its story** | A hack of Emerald. Needs emerald-expansion |
| **Your ROM, with its story** | A hack of a game you own. Needs a ROM import |

New to this? **Make your first game step by step** points at what to press. It
takes about ten minutes and needs no downloads.

> **Example: a quick hack.** Start with **Hoenn, with its story**. In
> **Trainers**, find a Gym Leader and swap their team. On the first few routes,
> change the wild Pokémon under **Map settings**. Press **Play**, then
> **Export**.

## 4. Find your way around

![The map editor with the snow town Frosthollow open](docs/images/map-editor.png)

| Tab | What you do there |
|---|---|
| **Maps** | Paint places; add people, doors, signs and items |
| **Pokémon** | Change or invent Pokémon: pictures, stats, moves, evolutions |
| **Trainers** | Teams, speech and prize money |
| **Items** | Medicine, evolution stones, key items |
| **Moves** | Your own moves, abilities and animations |
| **Story** | Shared events, badges and story switches |
| **Assets** | Your tilesets, characters and music, and the library |
| **Settings** | Rules, types, starting place, look and credits |

- Your work saves by itself, and **Undo** (Ctrl+Z) works everywhere.
- **Problems**, at the top, lists anything that could trip up a player, such as
  a door that leads nowhere.
- On the first screen, the export button beside a game saves a copy as one file.
  It's a good idea to keep a few.

## Recipes

### Build a town

*Example: Frosthollow, a snow town. Its ground and cliffs come from a Kanto ice
cave, and its buildings from three different Hoenn towns.*

1. In **Maps**, choose **+** for a new map. Use **Add from library** to bring in
   maps with scenery you like.
2. To borrow a building, open the map it's on and choose **Select**. Drag over
   the building, starting on an empty tile, then press Ctrl+C.
3. Open your own map and press Ctrl+V to place it. Its tileset comes with it.
4. Paint the ground with the **Terrain** or **Tiles** tab. **On the ground**, **On
   top of the ground** and **Above people** decide what covers what.
5. Use **Walkable** to mark where the player can't go.
6. Under **People & events**, drag a **Door** onto each entrance and choose where
   it leads.
7. In **Map settings**, set the **Weather** to snow and pick the **Music**.

To join maps so the player walks from one to the next, choose **See the whole
world** and drag them together.

<img src="docs/images/world.png" width="640" alt="The World window, with Glimmer Pass joined to the north of Frosthollow">

### Choose the wild Pokémon

*Example: Glimmer Pass has Snom, Galarian Ponyta, Bergmite and Hisuian Sneasel
by day, and Hisuian Zorua and Froslass at night.*

1. Open the map and choose **Map settings**, then scroll to **Wild Pokémon**.
2. Use **Add a Pokémon…**, then set its levels and how common it is.
3. Change **Where** to set different Pokémon for night, surfing or each rod.

Night follows the player's own clock. To darken the screen at night too, or to make
days pass faster, change **Day and night** in **Settings → Rules**.

![Wild Pokémon settings for Glimmer Pass](docs/images/wild.png)

### Invent a Pokémon

*Example: Rimeizard, an Ice and Aurora Charizard that attacks with light.*

1. In **Pokémon**, find one that's close to your idea and choose **Duplicate**.
   Or choose **New Pokémon** to start from nothing.
2. Drop your own PNGs onto **Front**, **Back** and **Icon**. Rimeizard is a
   recoloured Charizard, and the original orange one is now its shiny form.
3. Change the name, types, stats, abilities and **Moves learned**.

![Rimeizard's page in the Pokémon tab](docs/images/pokemon.png)

### Add an evolution

*Example: Charmeleon still becomes Charizard at level 36. With a Rime Stone, in
Frosthollow, it becomes Rimeizard instead.*

1. In **Items**, choose **New item** and set its **Effect** to **Makes a Pokémon
   evolve**.
2. Open Charmeleon in **Pokémon** and use **Add an evolution…** to pick Rimeizard.
3. Choose **using** and your stone.
4. For a twist, choose **Add a condition**, such as where the player is.

![Charmeleon's two evolutions](docs/images/evolution.png)

### Invent a type

*Example: Aurora is strong against Dragon, Dark and Ghost, and weak to Steel and
Poison.*

1. In **Settings → Types**, choose **New type**, then give it a name and colour.
2. Choose **What beats what…** and click the squares to change them. Squares
   you've changed get an outline.

<img src="docs/images/type-chart.png" width="640" alt="The type chart with a new Aurora row and column">

You can change the official match-ups here too.

### Invent a move

*Example: Aurora Breath has 90 power, and may freeze like Ice Beam does.*

1. In **Moves → Your own moves**, choose **New move**.
2. Under **Extra effect**, pick an existing move to behave like. Then set your
   own type, power, accuracy and PP.
3. Choose **Give it an animation**, then **Start empty**.
4. Under **Add a move's animation…**, pick any existing move. Give it a new
   colour, change its size or speed, or use only part of it. Add as many as you
   like, one after another or at the same time. Aurora Breath is a green Ice Beam
   and a violet Flamethrower together.
5. Choose **Add an effect** for simpler things, such as a glow or shaking ground.
6. Add the move to a Pokémon's **Moves learned**.

![Building the Aurora Breath animation](docs/images/animation.png)

The original animations come with the emerald-expansion assets. If you added
those before this was possible, add them again, then choose **Review update** in
your game. Without them, you can still build from the studio's own animations.

### Invent an ability

*Example: Permafrost makes Ice moves 1.3 times stronger, lowers foes' Attack on
coming in, and prevents freezing.*

In **Moves → Your own abilities**, choose **New ability**. Then use **Add
something it does…** for each part, and choose the ability on a Pokémon's page.

![The Permafrost ability, made from three parts](docs/images/ability.png)

### Write a scene with choices

*Example: Professor Birch offers Cetoddle, Dreepy or Larvitar, then has something
new to say afterwards.*

<img src="docs/images/starters.png" width="480" alt="The player choosing between Cetoddle, Dreepy and Larvitar">

1. Under **People & events**, drag a person onto the map and click them.
2. Under **When talked to**, use **Add a step** to choose **Only if…**. Have it check
   a story switch, such as “Chose a partner”.
3. Under **Then**, add what they say once the choice is made.
4. Under **Otherwise**, add **Say something**, then **Offer choices**.
5. Under each choice, add **Give a Pokémon**, then **Set a story switch** to turn
   the switch on.

![Birch's scene as steps in the editor](docs/images/event.png)

There are more than 70 steps, including walking people around, moving the
camera, battles, shops, badges and contests. To use one scene in several places,
make it a shared event in **Story**.

### Make a boss trainer

*Example: Frost Warden Isolde blocks the road north and fights two against two.*

1. Click a person on the map and tick **Is a trainer**. **Sees this far** sets how
   close the player can get.
2. Choose **Edit team and speech**, then set the class, battle music and prize
   money.
3. Set **How well they battle** to **Clever**, and tick **Double battle**.
4. Build the team. Each Pokémon can have its own moves, held item, ability and
   nature.

![Isolde's page in the Trainers tab](docs/images/trainer.png)

A double battle needs the player to have two Pokémon that can fight.

### Change the look

| <img src="docs/images/title.png" width="400" alt="Frostfall's title screen"> | <img src="docs/images/follower.png" width="400" alt="Rimeizard following the player through Frosthollow"> |
|---|---|
| Title screen | Rimeizard following the player |

In **Settings**:

- **Look** has the screen style, title picture, text box frame, font, colours and
  battle backgrounds. Without a title picture, the first three Pokémon in your
  game appear.
- **Rules** has battle rules from Gen 3 to today, day and night, and **The first
  Pokémon follows the player**.
- **Opening scene** lets you make a scene that plays before the title.

![Look settings with a snowy text box frame](docs/images/look.png)

### Use your own art and music

Drop files onto the **Assets** tab:

| File | Notes |
|---|---|
| Tilesets | Tiles of 16 × 16 pixels, or 32 × 32 (shrunk to fit) |
| Characters | Walking sheets, including the usual 4 × 4 layout, or one still picture |
| Music and sounds | OGG, MP3, WAV, M4A, FLAC or Opus |
| Maps | Made in [Tiled](https://www.mapeditor.org): TMJ, TMX or JSON, with their tilesets |

Drop battle sprites and item pictures on the Pokémon, trainer or item they
belong to. **Save to library** lets you use your creations in other games.

## Test it

Press **Play** (F5) to start from the beginning, or choose **Play here** and click
the map to start there. **Walk anywhere** and **No battles** help you get around.

<img src="docs/images/battle-moves.png" width="480" alt="Choosing Aurora Breath in a double battle">

| Key | Does |
|---|---|
| Arrow keys | Move |
| Z, Space or Enter | Talk or choose |
| X or Backspace | Go back |
| Esc or M | Open the menu |
| Shift | Run |

Controllers work too, and players can change the keys in the game's options.

## Export and share

Choose **Export**, then who it's for. You get a ZIP file; players unzip it and
open the game, without needing the studio.

<img src="docs/images/export.png" width="480" alt="The Export window, with Windows, Mac and Linux">

- Exporting for another kind of computer downloads about 110 MB the first time.
  After that it works offline.
- Exported games aren't signed, so players see a warning too. Tell them to expect
  it.
- Players can trade and battle through **Friends** in the menu, on the same
  network or over the internet. Internet play is new and lightly tested. Its
  invitations contain the player's internet address, so they should only go to
  people they know.

Before you share a game with Pokémon in it, read [Legal](#legal).

## Edit a ROM directly

The studio makes apps, not `.gba` files. To change a ROM itself and share a
**patch**, use the ROM editor: choose **Edit an existing ROM file instead** on the
first screen.

![The ROM editor with a sturdier Charizard, whose Attack is now 120](docs/images/rom-editor.png)

*Example: a slower, tougher Charizard.*

1. Open your ROM. It stays on your computer.
2. In **Pokémon**, pick Charizard and move the sliders.
3. In **Save & Patches**, export a patch to share, or save the ROM for yourself.

It works with Game Boy, Game Boy Color, Game Boy Advance and some DS Pokémon
games. How much you can change depends on the game: see the
[full table](docs/ROM-EDITOR.md#what-it-does-today).

| | Game Studio | ROM editor |
|---|---|---|
| You share | An app | A patch for the original game |
| Runs on | Windows, Mac, Linux | Consoles and emulators |
| New types, moves, Pokémon | As many as you like | Limited by the original game |

## Questions and problems

**Can I turn a studio game back into a `.gba`?** No. Use the ROM editor for that.

**Is everything from my ROM imported?** Pokémon, people, trainers, items, maps,
music and most story scenes are. Custom game code isn't, and some scenes may need
fixing by hand.

**Will an emerald-expansion update change my game?** Only if you agree. You see
what would change first, and your own edits are kept.

**I added assets before, but something is missing.** Older imports have less in
them. Add emerald-expansion or your ROM again.

**Something went wrong.** [Open an issue](https://github.com/theReuben/global-rom-editor/issues)
saying what you did and what you saw. Please don't attach ROMs.

## For developers

```bash
npm ci
npx install-electron   # first time only
npm run desktop        # opens the studio
npm run dev            # or run it in a browser
npm test
```

[How the studio works](docs/STUDIO.md) ·
[How the ROM editor works](docs/ROM-EDITOR.md) ·
[Working notes](docs/HANDOFF.md)

## Legal

This is an unofficial fan project, not connected with Nintendo, Game Freak or
The Pokémon Company. Pokémon, and the Pokémon art in this guide's screenshots,
belong to them and to the community artists who made it, credited by
[pokeemerald-expansion](https://github.com/rh-hideout/pokeemerald-expansion).
The studio itself includes none of it.

Use only ROMs you legally own. Share ROM hacks as patches, never as full ROMs.
Exported games contain the art you imported, and rights holders have had fan
games taken down before, so think about that before you publish one.

## Licence

The code and the original starter art are under the [MIT licence](LICENSE).
Exported games include the licence notices they need. The licence doesn't cover
anything you import, or the Pokémon art in this guide's screenshots; those
belong to their owners.
