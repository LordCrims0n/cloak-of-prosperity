# Cloak of Prosperity

> **Personal project.** This is LordCrims0n's own creation, made for personal use in his home Dungeon Crawler Crimson campaign. It is **not monetized in any way**: it isn't sold, there are no paid tiers, donations or ads, and it's not part of any commercial product.

> **AI-created.** This module was written by Claude (Anthropic) for the Dungeon Crawler Crimson campaign.

**Install in Foundry:** Setup → Add-on Modules → Install Module → paste this Manifest URL:
`https://raw.githubusercontent.com/LordCrims0n/cloak-of-prosperity/main/module.json`

A Foundry VTT v14 add-on for the **CrawlSpace** system, made for Dungeon Crawler Crimson.

## What it adds
- **Cloak slot on the paper doll** (top right). The Cloak is an **Equipment** item. Equip it from the inventory, drop it on the Cloak slot, or drop it on any doll slot, and it always goes into the Cloak slot (never a gear or accessory slot). Click the slot to open the Cloak.
- **Cloak window** (also opened from the vest button in the crawler's Inventory toolbar):
  - **Change Form:** the Cloak becomes any cloak or jacket you want (duster, trench coat, leather jacket, or anything you type). You can also give each form its own image: paste a link, browse the server, upload a file, paste an image from the clipboard, or drop one on the dialog. (Players need the **Upload New Files** permission to upload; links always work.)
  - **Zones:** Left Sleeve 3, Left Chest 2, Right Chest 2, Right Sleeve 3, Back Panel 10. A patch has to fit inside one zone.
  - **Pocket:** holds unsewn patches. Drop patches on it from the inventory, the Items sidebar or a compendium.
  - Patch buttons: **Show**, **Use** (one-shot patches burn off; permanent ones stay on as trophies and keep their space), and **Rip Off** (destroys the patch, permanent trophies included).
  - Every sew, use and rip posts a chat message. Sewing messages include how long it takes.
- **Item sheet menu → "Prosperity: Cloak or Patch"** (GM only). Mark any item as a Cloak or a Patch and set its rarity, size and whether it's permanent.
- **Items sidebar button** to create a new Cloak of Prosperity.
- Patches on the worn Cloak are hidden from the normal inventory list. You can turn this off in the settings.

Patches made by the Prosperity macro (`flags.world.prosperity`) work without any changes.

## Prosperity Patch boxes
CrawlSpace's **Custom** loot box kind rolls the Prosperity Patch tables in this campaign. The module names those boxes **Prosperity Patch** boxes (for example, *Bronze Prosperity Patch Box*), both new ones and ones that already exist. You can change or clear that name in the settings. The Loot Box Manager still calls the kind "Custom", because that label is built into CrawlSpace.

## Settings
Configure Settings → Cloak of Prosperity: hide patches from inventory, sewing minutes per point of size, and the space in each zone.

## Install
Copy the `cloak-of-prosperity` folder into `Data/modules/` on your Foundry server, restart Foundry, then turn the module on under **Manage Modules**.

## Boost patches (v1.6.0+, Effects tab since v1.7.0)

42 timed boost patches: Gym Rat (STR), Thick Skull (CON), Quick Feet (DEX), Big Brain (INT), Silver Tongue (CHA), Ironclad (DR) and Mana Battery (max Mana), each at Common, Uncommon, Rare, Epic, Legendary and Celestial.

- Used like any one-shot patch: sew it on, use it from the Cloak window, it burns off.
- Adds a buff Active Effect for 30 in-dungeon hours of game time (108,000 seconds), counted from use. Bonuses go to `attributes.<stat>.bonus`, `dr.bonus` and `mana.bonus`, which CrawlSpace recalculates every time, so base values never change.
- Same family doesn't stack: stronger replaces weaker, same refreshes the timer, weaker is refused and not used up.
- The GM's client removes expired boosts when game time moves and when the world loads, and whispers a "wore off" message. Current Mana is lowered to the new max when Mana Battery or Big Brain ends.
- **Each patch's bonus is on its Effects tab** (an "On target" Effect, so carrying the patch does nothing). Using the patch from the Cloak applies that Effect: edit the number, the Stat it changes or the duration text ("30 hours", "2 days") there to change one patch.
- CrawlSpace's own **Use** button (inventory, hotbar, hotlist) is blocked for every Prosperity Patch, so patches can only be used from the Cloak window.
- Values live in `BOOST_CONFIG` in `scripts/main.js`. After changing them, run `CloakOfProsperity.generateBoostPatches({ resetEffects: true })` as a GM to rebuild every patch's text and Effect. Without `resetEffects` it refreshes text, art and tables but keeps your Effects tab edits. It never makes duplicates.
- Art goes in `assets/ProsperityPatches/boosts/<rarity>/<family-name>.webp|png|jpg`. `CloakOfProsperity.boostArtManifest()` lists every path.

## v1.8.0

- Players only see the Cloak button (inventory) and the CLOAK slot (paper doll) once their crawler carries a Cloak of Prosperity. GMs always see both.
- Boost patches are named family then rarity, e.g. **Big Brain - Common**.

## v1.8.1

- New patches go straight into the Cloak's Pocket when the crawler has a Cloak (setting: "Put new patches in the Cloak's Pocket", on by default).

## v1.8.2

- A patch's Sew menu only lists zones big enough for it, with free space shown; zones without room right now are greyed out. A patch too big for every zone shows "Too big".

## v1.8.3

- The Sew menu only lists zones the patch can go on right now (big enough and with room). If none, it shows "No room" or "Too big".

## v1.8.4

- Boost patch art is also read from `assets/ProsperityPatches/new42/<rarity>-<family>.png` (e.g. `rare-big-brain.png`).
