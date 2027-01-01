# REDex and pokemonApp

Trainer teams, items and a damage calculator for Pokémon Radical Red and Emerald
Imperium, in two forms:

- **REDex**, a Windows app with the game and the calculator in one window.
- **pokemonApp**, the calculator as a mobile app.

## Download REDex

| | |
|---|---|
| [**REDex-Setup.exe**](https://github.com/Jackfr0stt/pokemonApp/releases/latest/download/REDex-Setup.exe) | Installs REDex, with a Start menu entry and a desktop shortcut. Starts faster. |
| [**REDex-Portable.exe**](https://github.com/Jackfr0stt/pokemonApp/releases/latest/download/REDex-Portable.exe) | Nothing to install. Keeps everything in a `REDex` folder beside it. |

For 64-bit Windows 10 or newer. Windows may warn about an unknown publisher,
because the files are not signed. All versions are on the
[releases page](https://github.com/Jackfr0stt/pokemonApp/releases).

**ROMs are not included.** You need your own `.gba` file of each game. Set it up
once, in either way:

- Click a game in REDex and choose its `.gba` file. It is copied into REDex's
  `ROMs` folder.
- Or put the files in the `ROMs` folder yourself. Radical Red 4.1 and Emerald
  Imperium 1.3.1 are recognised whatever the files are called.

## Using REDex

REDex has mGBA built in and works without internet. It opens on the logo: click
the left half for Radical Red or the right half for Emerald Imperium. To change
game later, use **Main menu** under the game. It closes the game, so save first.

With Radical Red 4.1 and Emerald Imperium 1.3.1, My Box follows the game beside
it, with no script or connection to set up. Other versions of the games still
play, but the calculator cannot follow them.

The game has the whole window while you explore. When a fight
starts, wild or against a trainer, a panel opens beside it with both teams, who
moves first and what every move does, and it closes when the fight ends. The full
calculator is one click away, with the opponent already selected.

Open **Battle** between fights and it shows the next boss or mini-boss your save has
not beaten, compared with your party. The arrows and the list go to the others,
including the ones you skipped.

If a Radical Red save is in Hardcore Mode, the trainer list and the calculator
switch to the teams from that mode by themselves. In Emerald Imperium they follow
Easy Mode (bosses 2 levels lower) and Minimal Grinding Mode (no EVs), and the box
and the battle panel take the Ability Randomizer into account.

The level in My Box, which trainers with scaled levels go by, follows the game's
level cap: it goes up with each badge and story fight that raises it. You can still
set it by hand, and it stays until the cap changes.

Click a Pokémon in either team to compare with it. Right-click one to turn its
picture black and white, to keep track of who is still standing.

**New run** in the settings menu starts the game from the beginning and empties
its box in the calculator. The save you had is kept in the save folder, with the
date in its name; **Use another save** brings it back.

Press F for maximum speed and again to go back, or hold Space for 3×. Every key
and controller button can be changed in the settings, under **Change controls**.

### Your files

| | ROMs, saves and settings are in |
|---|---|
| Portable | the `REDex` folder beside `REDex-Portable.exe` |
| Installed | `%APPDATA%\REDex` |

`ROMs` has your games and `saves` your saves, with a backup from the start of each
session. **Show ROM folder** and **Show save folder** in the settings menu open them.

To take the portable version to another PC or a USB drive, move the `.exe` and its
`REDex` folder together. Updating or uninstalling the installed version keeps your
files.

If there is a `.sav` next to a ROM the first time you open it, REDex plays on a copy
and never changes the original. The portable version also starts from a copy of what
an installed or older REDex has on the same PC. From then on, the two are separate.

## Mobile app: sync your Radical Red box from mGBA

The calculator can read your party and PC boxes from a running game. It needs
Radical Red 4.1 and mGBA 0.10 or newer on a PC.

1. Open the game in mGBA and load your save.
2. Go to **Tools > Scripting**, then **File > Load script**, and choose
   `mgba/radical-red-sync.lua`. If Windows Firewall asks, allow private networks.
3. Run `ipconfig` on the PC and note the IPv4 address, such as `192.168.1.20`.
4. With the phone on the same Wi-Fi, open **Calc**, choose Radical Red, tap the
   sync button in **My Box**, enter the address and tap **Connect**.

Load the script again each time you restart mGBA. The app needs a build that
includes `plugins/withLocalHttp.js`, which allows local network connections.

The script only reads game memory. Anyone on the same network can read your box
while it runs. Pokémon you add by hand are never changed.

## Credits

REDex includes [mGBA](https://mgba.io) and other software, listed in
[desktop/THIRD-PARTY.txt](desktop/THIRD-PARTY.txt). This is a fan project, not
affiliated with Nintendo, Game Freak, The Pokémon Company or the makers of
Radical Red and Emerald Imperium.

## For developers: build REDex

Playing needs none of this. `desktop/` holds REDex. Building it needs Node.js, and
internet the first time:

```bash
npm install
cd desktop
npm install
npm run build
```

`REDex-Setup.exe` and `REDex-Portable.exe` end up in `desktop/release/`.
