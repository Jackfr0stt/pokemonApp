# Emerald Imperium: check and plan

Checked on 29 and 30 December 2026 against the hack's own documents, linked from
<https://emeraldimperium.pages.dev/>:

- [Documentation folder](https://drive.google.com/drive/folders/1auRPBg8Ts50NByIskMy6b2XHnmNqIKtV) (changelogs, cheat codes, credits)
- [Boss Battles](https://docs.google.com/spreadsheets/d/1A9iN3N2bZ8-0YCVrhfeZ0qo2runkbHd-HCgaH_TVyr4)
- [Items and NPC locations](https://docs.google.com/spreadsheets/d/15CtHW7ISoxWuaZBN8elffq068-RdsAd-Onoovzde4ow)
- [1.3.1 changes: stats, types, abilities, moves](https://docs.google.com/spreadsheets/d/1I23lskt92VetNFBGnhQEoveSiJjwHVtysYQHGKAsadQ)

The newest version in the documents is 1.3.1. What we use from them is in
`etl/emerald-imperium-1.3.1.json`.

## Already correct

- TMs and HMs, the three move helpers, the 19 level caps.

## Fixed on 30 December

- Mega Stones: the 70 official ones, in place of Radical Red's list.
- The note about level caps is no longer stored as a move.
- Stats, types and abilities of 614 Pokémon and forms, and 124 moves.
- Every custom Mega can be picked in the calculator, with its stats.
- Move powers that were cut off or were the Z-Move's: Icicle Spear, Sucker
  Punch, Headlong Rush, Raging Fury, Last Resort, Hex, Weather Ball and others.
- Rules: Iron Fist, Mega Launcher, Liquid Voice, Illusion, Water Compaction,
  Corrosion, Bone Zone, Quick Feet, Flower Gift, Explosion, Draco Barrage.
- Nine trainer Pokémon that had another Pokémon's stats, or a typo, in the
  official trainer sheet. The 1.3.1 sheet decides.
- Trainer teams: 95 Pokémon of 60 trainers were lost when the sheet was read. All
  teams now have the Pokémon the game gives them.
- The `Mega` code, and the credits: iriv24 and soupercell.

`node etl/validate_ei.js` checks all of this.

## Not certain

- Roar of Time has 80 power in our data. The documents do not mention it.
- Kyurem Black and White, and two Oricorio, are swapped in the 1.3.1 sheet. We
  keep the normal games' values; a trainer's Kyurem Black agrees with that.

## Live from the game

REDex reads the party, boxes and battles of version 1.3.1, and follows Easy Mode,
Minimal Grinding Mode and the Ability Randomizer.

## Next

- Play a normal run in REDex; so far the Pokémon and fights were made by script.
- The 13 Hot House fights are not matched to the trainer list.
- The Species Randomizer is not tested.
- A few custom items and abilities, such as Kicking Shoes, do nothing in the
  calculator.
- The phone app's mGBA script only knows Radical Red.
