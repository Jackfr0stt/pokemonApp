# pokemonApp
Radical Red and Emerald Imperium helper mobile app

## Sync your Radical Red box from mGBA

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

## REDex: the game and calculator in one window

`desktop/` is REDex, a Windows app with mGBA built in, for Radical Red and
Emerald Imperium. It works without internet.

It opens on the logo: click the left half for Radical Red or the right half for
Emerald Imperium. Each game asks for its ROM once. To change game later, use
**Main menu** under the game. It closes the game, so save first.

With Radical Red 4.1, My Box follows the game beside it, with no script or
connection to set up. Emerald Imperium has the calculator, but the box and the
battle panel do not follow the game.

In Radical Red the game has the whole window while you explore. When a fight starts, wild or
against a trainer, a panel opens beside it with both teams, who moves first and
what every move does, and it closes when the fight ends. The full calculator is
one click away, with the opponent already selected.

If the save is in Hardcore Mode, the trainer list and the calculator switch to
the teams from that mode by themselves.

Click a Pokémon in either team to compare with it. Right-click one to turn its
picture black and white, to keep track of who is still standing.

**New run** in the settings menu starts the game from the beginning and empties
its box in the calculator. The save you had is kept in the save folder, with the
date in its name; **Use another save** brings it back.

Press F for maximum speed and again to go back, or hold Space for 3×. Every key
and controller button can be changed in the settings, under **Change controls**.

Build it (needs internet the first time):

```bash
npm install
cd desktop
npm install
npm run build
```

The results are in `desktop/release/`: `REDex-Setup.exe` installs the app, and
`REDex-Portable.exe` runs without installing. Both use the same saves.

ROMs are not included: open your own `.gba` file. The first time, the `.sav`
next to it is copied, and the original is never changed. The app's own saves are
in `%APPDATA%\REDex\saves`, with a backup from the start of each session. A
`Radical Red Companion` folder, from the app's old name, is renamed to `REDex`
the first time the app starts.
