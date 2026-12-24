/* Cloak of Prosperity — a CrawlSpace add-on for Dungeon Crawler Crimson.
 * Adds a Cloak slot to the paper doll, a Cloak window with patch zones and a
 * Pocket, and a "Prosperity" header control on item sheets to mark items as
 * a Cloak or a Patch. */

const MOD = "cloak-of-prosperity";
/** Flag scope. Always the module id in normal use. */
const SCOPE = MOD;

const ZONE_DEFS = [
  { id: "leftSleeve", label: "Left Sleeve", cap: 3 },
  { id: "leftChest", label: "Left Chest", cap: 2 },
  { id: "rightChest", label: "Right Chest", cap: 2 },
  { id: "rightSleeve", label: "Right Sleeve", cap: 3 },
  { id: "back", label: "Back Panel", cap: 10 },
];

const FORMS = [
  "Hooded Cloak", "Duster", "Trench Coat", "Leather Jacket", "Suit Jacket",
  "Denim Battle Vest", "Racing Jacket", "Letterman Jacket", "Bomber Jacket",
  "Lab Coat", "Poncho", "Hoodie", "Cape",
];

const RARITIES = ["Common", "Uncommon", "Rare", "Epic", "Heroic", "Mythic", "Relic", "Legendary", "Celestial", "Special"];
const SIZE_BY_RARITY = { common: 1, uncommon: 1, rare: 2, epic: 2, heroic: 3, mythic: 3, relic: 4, legendary: 6, celestial: 10, special: 1 };
const RARITY_COLORS = {
  common: "#9aa0a6", uncommon: "#4caf50", rare: "#2196f3", epic: "#9c27b0", heroic: "#ff9800",
  mythic: "#e91e63", relic: "#00bcd4", legendary: "#ffc107", celestial: "#f06292", special: "#d4af37",
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function zones() {
  return ZONE_DEFS.map((z) => ({ ...z, cap: Number(game.settings.get(MOD, `cap.${z.id}`)) || z.cap }));
}

function isCloak(item) {
  return !!item?.getFlag?.(SCOPE, "cloak");
}

function patchData(item) {
  if (!item) return null;
  const own = item.getFlag?.(SCOPE, "patch");
  const legacy = item.flags?.world?.prosperity;
  if (!own?.isPatch && !legacy?.patch) return null;
  const rarity = String(own?.rarity || legacy?.rarity || item.system?.rarity || "Common");
  const size = Number(own?.size || legacy?.size || SIZE_BY_RARITY[rarity.toLowerCase()] || 1);
  const permanent = own?.permanent ?? legacy?.permanent ?? false;
  return { rarity, size, permanent: !!permanent, color: RARITY_COLORS[rarity.toLowerCase()] || "#d4af37" };
}

const isPatch = (item) => !!patchData(item);

function locationOf(item) {
  return item?.getFlag?.(SCOPE, "loc") ?? null; // { cloak, where: "pocket" | zoneId, used }
}

function equippedCloak(actor) {
  const id = actor?.getFlag?.(SCOPE, "cloakId");
  const item = id ? actor.items.get(id) : null;
  return isCloak(item) ? item : null;
}

function patchesOn(actor, cloak) {
  if (!actor || !cloak) return [];
  return actor.items.filter((i) => isPatch(i) && locationOf(i)?.cloak === cloak.id);
}

function zoneUsage(actor, cloak) {
  const out = Object.fromEntries(zones().map((z) => [z.id, 0]));
  for (const p of patchesOn(actor, cloak)) {
    const where = locationOf(p).where;
    if (where in out) out[where] += patchData(p).size;
  }
  return out;
}

function canEdit(actor) {
  return actor?.isOwner;
}

async function chat(actor, html) {
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="cop-chat">${html}</div>`,
  });
}

async function resolveDroppedItem(event) {
  const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
  if (data?.type !== "Item" || !data.uuid) return null;
  return fromUuid(data.uuid);
}

/** Make sure the item is owned by the actor; copy it in if it came from elsewhere. */
async function ensureOwned(actor, item, extraFlags = {}) {
  if (item.parent === actor) return item;
  const data = item.toObject();
  delete data._id;
  foundry.utils.setProperty(data, `flags.${SCOPE}`, foundry.utils.mergeObject(data.flags?.[SCOPE] ?? {}, extraFlags));
  const [created] = await actor.createEmbeddedDocuments("Item", [data]);
  return created;
}

/* ------------------------------------------------------------------ */
/* Cloak actions                                                       */
/* ------------------------------------------------------------------ */

const FORM_IMAGE_DIR = "cloak-of-prosperity-forms";

function filePicker() {
  return foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
}

/** Upload an image file to the server and return its path. */
async function uploadFormImage(file, actor) {
  const FP = filePicker();
  if (!game.user.can("FILES_UPLOAD")) {
    ui.notifications.warn("You don't have permission to upload files. Ask the GM, or paste a link to an image instead.");
    return null;
  }
  if (!file?.type?.startsWith("image/")) {
    ui.notifications.warn("That file isn't an image.");
    return null;
  }
  try { await FP.createDirectory("data", FORM_IMAGE_DIR); } catch (_e) { /* already exists */ }
  const safe = file.name.replace(/[^\w.-]+/g, "_");
  const named = new File([file], `${actor?.id ?? "cloak"}-${Date.now()}-${safe}`, { type: file.type });
  const res = await FP.upload("data", FORM_IMAGE_DIR, named, {}, { notify: false });
  if (!res?.path) {
    ui.notifications.error("The image upload failed.");
    return null;
  }
  return res.path;
}

/** Wire up the image controls in the Choose a Form dialog. */
function bindFormImageControls(root, actor) {
  const input = root.querySelector("input[name='img']");
  const preview = root.querySelector(".cop-form-preview");
  const file = root.querySelector("input.cop-form-file");
  if (!input || !preview) return;
  const show = () => {
    const v = input.value.trim();
    preview.src = v || preview.dataset.fallback;
    preview.classList.toggle("cop-form-preview-empty", !v);
  };
  preview.addEventListener("error", () => { preview.src = preview.dataset.fallback; });
  input.addEventListener("input", show);

  const setPath = (path) => { if (path) { input.value = path; show(); } };

  root.querySelector("[data-cop-img='browse']")?.addEventListener("click", (e) => {
    e.preventDefault();
    const FP = filePicker();
    new FP({ type: "image", current: input.value || FORM_IMAGE_DIR, callback: setPath }).render(true);
  });
  root.querySelector("[data-cop-img='upload']")?.addEventListener("click", (e) => { e.preventDefault(); file?.click(); });
  file?.addEventListener("change", async () => {
    if (file.files?.[0]) setPath(await uploadFormImage(file.files[0], actor));
    file.value = "";
  });
  root.querySelector("[data-cop-img='clear']")?.addEventListener("click", (e) => { e.preventDefault(); input.value = ""; show(); });

  // Paste an image straight from the clipboard, or drop an image file on the dialog
  input.addEventListener("paste", async (e) => {
    const img = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
    if (!img) return; // a pasted link is handled as normal text
    e.preventDefault();
    setPath(await uploadFormImage(img, actor));
  });
  const box = root.querySelector(".cop-form-image");
  box?.addEventListener("dragover", (e) => { e.preventDefault(); box.classList.add("cop-over"); });
  box?.addEventListener("dragleave", () => box.classList.remove("cop-over"));
  box?.addEventListener("drop", async (e) => {
    box.classList.remove("cop-over");
    const img = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith("image/"));
    const url = e.dataTransfer?.getData("text/uri-list") || "";
    if (!img && !url) return;
    e.preventDefault(); e.stopPropagation();
    setPath(img ? await uploadFormImage(img, actor) : url.split("\n")[0].trim());
  });
  show();
}

async function chooseForm(cloak) {
  const actor = cloak.parent;
  const current = cloak.getFlag(SCOPE, "form") || "";
  const currentImg = cloak.getFlag(SCOPE, "formImg") || "";
  const options = FORMS.map((f) => `<option value="${esc(f)}" ${f === current ? "selected" : ""}>${esc(f)}</option>`).join("");
  const custom = current && !FORMS.includes(current) ? current : "";
  const canUpload = game.user.can("FILES_UPLOAD");
  const canBrowse = game.user.can("FILES_BROWSE");
  const marker = `cop-form-${foundry.utils.randomID()}`;
  Hooks.once("renderDialogV2", (app, el) => {
    const root = el instanceof HTMLElement ? el : el?.[0];
    const body = root?.querySelector(`.${marker}`);
    if (body) bindFormImageControls(body, actor);
  });
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: "Cloak of Prosperity: Choose a Form", icon: "fa-solid fa-vest-patches" },
    position: { width: 460 },
    content: `<div class="${marker} cop-form-dialog">
      <p class="cop-hint">The Cloak takes whatever shape you want while you wear it.</p>
      <div class="form-group"><label>Form</label><select name="form"><option value="">— pick one —</option>${options}</select></div>
      <div class="form-group"><label>Or describe your own</label><input type="text" name="custom" value="${esc(custom)}" placeholder="e.g. Sequined Bolero"></div>
      <fieldset class="cop-form-image">
        <legend>Image (optional)</legend>
        <div class="cop-form-image-row">
          <img class="cop-form-preview" src="${esc(currentImg || cloak.img)}" data-fallback="${esc(cloak.img)}" alt="">
          <div class="cop-form-image-controls">
            <input type="text" name="img" value="${esc(currentImg)}" placeholder="Paste a link to an image">
            <div class="cop-form-image-buttons">
              ${canBrowse ? `<button type="button" data-cop-img="browse"><i class="fa-solid fa-folder-open"></i> Browse</button>` : ""}
              ${canUpload ? `<button type="button" data-cop-img="upload"><i class="fa-solid fa-upload"></i> Upload</button>` : ""}
              <button type="button" data-cop-img="clear"><i class="fa-solid fa-xmark"></i> Clear</button>
            </div>
            <input type="file" class="cop-form-file" accept="image/*" hidden>
            <p class="cop-hint">${canUpload
              ? "Paste a link, upload a file, paste an image from your clipboard, or drop one here."
              : "Paste a link to an image. (Uploading needs the GM to give players the Upload New Files permission.)"}</p>
          </div>
        </div>
      </fieldset>
    </div>`,
    buttons: [{
      action: "ok", label: "Wear It", icon: "fa-solid fa-check", default: true,
      callback: (_e, button) => {
        const f = button.form.elements;
        return { form: f.custom.value.trim() || f.form.value || "Hooded Cloak", img: f.img.value.trim() };
      },
    }, { action: "cancel", label: "Cancel" }],
    rejectClose: false,
  });
  if (!result || result === "cancel") return null;
  await cloak.update({ [`flags.${SCOPE}.form`]: result.form, [`flags.${SCOPE}.formImg`]: result.img || null }, { copInternal: true });
  return result;
}

async function equip(actor, item) {
  if (!canEdit(actor)) return;
  item = await ensureOwned(actor, item);
  if (!isCloak(item)) return ui.notifications.warn(`${item.name} isn't a Cloak of Prosperity.`);
  const form = await chooseForm(item);
  if (!form) return;
  const others = actor.items.filter((i) => isCloak(i) && i.id !== item.id && i.system?.equipped);
  if (others.length) await actor.updateEmbeddedDocuments("Item", others.map((o) => ({ _id: o.id, "system.equipped": false })), { copInternal: true });
  await actor.setFlag(SCOPE, "cloakId", item.id);
  if (item.type === "equipment") await item.update({ "system.equipped": true, "system.slot": "accessory" }, { copInternal: true });
  await chat(actor, `<h3>Cloak of Prosperity</h3><p><strong>${esc(actor.name)}</strong>'s Cloak of Prosperity takes the form of a <strong>${esc(form.form)}</strong>.</p>`);
  CloakWindow.open(actor);
}

async function unequip(actor) {
  if (!canEdit(actor)) return;
  const cloak = equippedCloak(actor);
  await actor.unsetFlag(SCOPE, "cloakId");
  if (cloak?.system?.equipped) await cloak.update({ "system.equipped": false }, { copInternal: true });
}

async function toPocket(actor, item) {
  const cloak = equippedCloak(actor);
  if (!cloak) return ui.notifications.warn("Equip a Cloak of Prosperity first.");
  if (!isPatch(item)) return ui.notifications.warn(`${item.name} isn't a Prosperity Patch.`);
  const loc = locationOf(item);
  if (item.parent === actor && loc && loc.where !== "pocket") {
    return ui.notifications.warn("Sewn patches can't come off without being destroyed. Use Rip Off instead.");
  }
  const owned = await ensureOwned(actor, item);
  await owned.setFlag(SCOPE, "loc", { cloak: cloak.id, where: "pocket", used: false });
}

async function takeOut(actor, item) {
  await item.unsetFlag(SCOPE, "loc");
}

async function sew(actor, item, zoneId) {
  const cloak = equippedCloak(actor);
  if (!cloak) return ui.notifications.warn("Equip a Cloak of Prosperity first.");
  const pd = patchData(item);
  if (!pd) return ui.notifications.warn(`${item.name} isn't a Prosperity Patch.`);
  const zone = zones().find((z) => z.id === zoneId);
  if (!zone) return;
  const loc = item.parent === actor ? locationOf(item) : null;
  if (loc && loc.where !== "pocket" && loc.cloak === cloak.id) {
    return ui.notifications.warn("That patch is already sewn on. Pulling it off would destroy it.");
  }
  const limit = automationFor(item)?.limitSewn;
  if (limit) {
    const already = patchesOn(actor, cloak).filter((p) => p.name === item.name && locationOf(p).where !== "pocket" && p.id !== item.id).length;
    if (already >= limit) return ui.notifications.warn(`You can only have ${limit} ${item.name} sewn on at a time.`);
  }
  const used = zoneUsage(actor, cloak)[zone.id];
  if (pd.size > zone.cap) {
    return ui.notifications.warn(`${item.name} is size ${pd.size}. It's too big for the ${zone.label} (max ${zone.cap}).`);
  }
  if (used + pd.size > zone.cap) {
    return ui.notifications.warn(`Not enough room on the ${zone.label}: ${zone.cap - used} space left, patch is size ${pd.size}.`);
  }
  const owned = await ensureOwned(actor, item);
  await owned.setFlag(SCOPE, "loc", { cloak: cloak.id, where: zone.id, used: false });
  const minutes = pd.size * Number(game.settings.get(MOD, "minutesPerSize"));
  await chat(actor, `<h3><i class="fa-solid fa-scissors"></i> Patch Sewn</h3>
    <p><strong>${esc(actor.name)}</strong> sews <strong style="color:${pd.color}">${esc(owned.name)}</strong> onto the <strong>${esc(zone.label)}</strong>.</p>
    <p class="cop-hint">Size ${pd.size} · ${minutes} minutes out of combat (or instant for a fee from a saferoom Bopca).</p>`);
}

async function usePatch(actor, item) {
  const pd = patchData(item);
  const loc = locationOf(item);
  if (!pd || !loc || loc.where === "pocket") return ui.notifications.warn("Only sewn patches can be used.");
  if (loc.used) return ui.notifications.warn("That patch has already been used. It stays on as a trophy.");
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: `Use ${item.name}?` },
    content: `<p>${pd.permanent
      ? "This is a <strong>permanent</strong> patch. It stays sewn on as a trophy and keeps its space."
      : "This patch <strong>burns off</strong> when used and frees its space."}</p>`,
    rejectClose: false,
  });
  if (!ok) return;
  const auto = await runAutomation(actor, item);
  if (auto === CANCEL) return;
  await chat(actor, `<h3><i class="fa-solid fa-bolt"></i> ${esc(item.name)}</h3>
    <p class="cop-hint" style="color:${pd.color}">${esc(pd.rarity)} Prosperity Patch</p>
    ${auto}
    <details><summary>Patch text</summary>${item.system?.description || ""}</details>
    <p><em>${pd.permanent ? "The patch glows, then goes still. It stays on the Cloak as a trophy." : "The thread unravels and the patch burns away in a puff of glitter."}</em></p>`);
  if (pd.permanent) {
    await item.setFlag(SCOPE, "loc", { ...loc, used: true });
  } else if ((Number(item.system?.quantity) || 1) > 1) {
    await item.update({ "system.quantity": Number(item.system.quantity) - 1 });
  } else {
    await item.delete();
  }
}

async function ripOff(actor, item) {
  const pd = patchData(item);
  const used = locationOf(item)?.used;
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: `Rip off ${item.name}?` },
    content: `<p>Pulling off a sewn patch <strong>destroys it</strong>. This can't be undone.</p>${pd?.permanent
      ? `<p class="cop-hint">${used ? "Its permanent effect has already been applied. You'll only lose the trophy and free up its space." : "This permanent patch hasn't been used yet. Ripping it off now wastes it."}</p>` : ""}`,
    rejectClose: false,
  });
  if (!ok) return;
  await chat(actor, `<p><strong>${esc(actor.name)}</strong> rips <strong>${esc(item.name)}</strong> off their Cloak. It's ruined.</p>`);
  await item.delete();
}

/* ------------------------------------------------------------------ */
/* Cloak window                                                        */
/* ------------------------------------------------------------------ */

class CloakWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ["cop-window"],
    window: { title: "Cloak of Prosperity", icon: "fa-solid fa-vest-patches", resizable: true },
    position: { width: 780, height: "auto" },
  };

  constructor(actor, options = {}) {
    super({ id: `cop-cloak-${actor.id}`, ...options });
    this.actor = actor;
  }

  static open(actor) {
    const id = `cop-cloak-${actor.id}`;
    const existing = foundry.applications.instances.get(id);
    if (existing) return existing.render({ force: true });
    return new CloakWindow(actor).render({ force: true });
  }

  get title() {
    return `Cloak of Prosperity: ${this.actor.name}`;
  }

  patchChip(p, { sewn }) {
    const pd = patchData(p);
    const loc = locationOf(p);
    const used = loc?.used;
    // Only zones this patch can be sewn onto right now: big enough, with enough free space.
    const cloak = sewn ? null : equippedCloak(this.actor);
    const usage = cloak ? zoneUsage(this.actor, cloak) : {};
    const fits = sewn ? [] : zones().filter((z) => z.cap - (usage[z.id] || 0) >= pd.size);
    const zoneOptions = fits.map((z) => `<option value="${z.id}">${esc(z.label)}</option>`).join("");
    return `<div class="cop-patch ${used ? "used" : ""}" draggable="${!sewn}" data-item-id="${p.id}" data-uuid="${p.uuid}"
        style="--cop-color:${pd.color}" data-tooltip="${esc(pd.rarity)} · size ${pd.size}${pd.permanent ? " · Permanent" : ""}${used ? " · Used (trophy)" : ""}${automationSummary(p) ? `<br>${esc(automationSummary(p))}` : ""}">
      <img src="${esc(p.img)}" alt="">
      <span class="cop-name">${esc(p.name.replace(/ Patch$/, ""))}</span>
      <span class="cop-size">${pd.size}</span>
      <span class="cop-controls">
        <a data-cop-action="show" data-tooltip="Show"><i class="fa-solid fa-eye"></i></a>
        ${sewn
          ? `${used ? "" : `<a data-cop-action="use" data-tooltip="Use"><i class="fa-solid fa-bolt"></i></a>`}
             <a data-cop-action="rip" data-tooltip="Rip off (destroys it)"><i class="fa-solid fa-scissors"></i></a>`
          : fits.length
            ? `<select data-cop-action="sew" data-tooltip="Sew onto…"><option value="">Sew…</option>${zoneOptions}</select>`
            : `<select disabled data-tooltip="${zones().some((z) => z.cap >= pd.size) ? `No zone has ${pd.size} free space right now` : `Size ${pd.size} is bigger than any zone on the Cloak`}"><option>${zones().some((z) => z.cap >= pd.size) ? "No room" : "Too big"}</option></select>`}
          ${sewn ? "" : `
             <a data-cop-action="takeOut" data-tooltip="Take out of pocket"><i class="fa-solid fa-arrow-right-from-bracket"></i></a>`}
      </span>
    </div>`;
  }

  async _renderHTML() {
    const actor = this.actor;
    const cloak = equippedCloak(actor);
    if (!cloak) {
      const owned = actor.items.filter(isCloak);
      return `<section class="cop-empty">
        <i class="fa-solid fa-vest-patches"></i>
        <p>No Cloak of Prosperity equipped.</p>
        ${owned.length
          ? owned.map((c) => `<button type="button" data-cop-action="equip" data-item-id="${c.id}"><i class="fa-solid fa-shirt"></i> Wear ${esc(c.name)}</button>`).join("")
          : `<p class="cop-hint">Drop a Cloak of Prosperity here or on the Cloak slot of the paper doll.</p>`}
      </section>`;
    }
    const usage = zoneUsage(actor, cloak);
    const patches = patchesOn(actor, cloak);
    const form = cloak.getFlag(SCOPE, "form") || "Hooded Cloak";
    const img = cloak.getFlag(SCOPE, "formImg") || cloak.img;
    const zoneHTML = zones().map((z) => {
      const here = patches.filter((p) => locationOf(p).where === z.id);
      const pct = Math.min(100, Math.round((usage[z.id] / z.cap) * 100));
      return `<div class="cop-zone cop-${z.id}" data-zone="${z.id}">
        <header><span>${esc(z.label)}</span><span class="cop-cap">${usage[z.id]} / ${z.cap}</span></header>
        <div class="cop-bar"><div style="width:${pct}%"></div></div>
        <div class="cop-zone-patches">${here.map((p) => this.patchChip(p, { sewn: true })).join("") || `<span class="cop-drop">Drop a patch to sew it here</span>`}</div>
      </div>`;
    }).join("");
    const pocket = patches.filter((p) => locationOf(p).where === "pocket");
    const loose = actor.items.filter((i) => isPatch(i) && !locationOf(i));
    const total = Object.values(usage).reduce((a, b) => a + b, 0);
    const cap = zones().reduce((a, z) => a + z.cap, 0);
    return `<header class="cop-head">
        <img src="${esc(img)}" alt="">
        <div class="cop-title">
          <h2>Cloak of Prosperity</h2>
          <div class="cop-form">Currently a <strong>${esc(form)}</strong> · ${total} / ${cap} space used</div>
        </div>
        <div class="cop-head-buttons">
          <button type="button" data-cop-action="form"><i class="fa-solid fa-wand-magic-sparkles"></i> Change Form</button>
          <button type="button" data-cop-action="unequip"><i class="fa-solid fa-person-walking-arrow-right"></i> Take Off</button>
        </div>
      </header>
      <section class="cop-jacket">${zoneHTML}</section>
      <section class="cop-pocket" data-zone="pocket">
        <header><i class="fa-solid fa-bag-shopping"></i> Pocket <span class="cop-hint">Unsewn patches. Drag one onto a zone, or pick a zone from its menu.</span></header>
        <div class="cop-zone-patches">${pocket.map((p) => this.patchChip(p, { sewn: false })).join("") || `<span class="cop-drop">Drop patches here from your inventory or the sidebar</span>`}</div>
        ${loose.length ? `<footer>${loose.length} patch${loose.length > 1 ? "es" : ""} loose in your inventory:
          ${loose.map((p) => `<a data-cop-action="pocket" data-item-id="${p.id}">${esc(p.name)}</a>`).join(", ")}</footer>` : ""}
      </section>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender() {
    const el = this.element;
    const actor = this.actor;
    const item = (target) => actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);

    el.querySelectorAll("[data-cop-action]").forEach((a) => {
      const action = a.dataset.copAction;
      if (action === "sew") {
        a.addEventListener("change", (e) => { if (e.target.value) sew(actor, item(a), e.target.value); });
        a.addEventListener("click", (e) => e.stopPropagation());
        return;
      }
      a.addEventListener("click", async (e) => {
        e.preventDefault(); e.stopPropagation();
        const it = item(a);
        switch (action) {
          case "equip": return equip(actor, it);
          case "unequip": return unequip(actor);
          case "form": { const c = equippedCloak(actor); if (c && await chooseForm(c)) this.render(); return; }
          case "show": return it?.sheet.render(true);
          case "use": return usePatch(actor, it);
          case "rip": return ripOff(actor, it);
          case "takeOut": return takeOut(actor, it);
          case "pocket": return toPocket(actor, it);
        }
      });
    });

    el.querySelectorAll(".cop-patch[draggable=true]").forEach((chip) => {
      chip.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", JSON.stringify({ type: "Item", uuid: chip.dataset.uuid }));
      });
    });

    el.querySelectorAll("[data-zone], .cop-empty").forEach((zoneEl) => {
      zoneEl.addEventListener("dragover", (e) => { e.preventDefault(); zoneEl.classList.add("cop-over"); });
      zoneEl.addEventListener("dragleave", () => zoneEl.classList.remove("cop-over"));
      zoneEl.addEventListener("drop", async (e) => {
        e.preventDefault(); e.stopPropagation();
        zoneEl.classList.remove("cop-over");
        if (!canEdit(actor)) return;
        const dropped = await resolveDroppedItem(e);
        if (!dropped) return;
        if (isCloak(dropped)) return equip(actor, dropped);
        const zone = zoneEl.dataset.zone;
        if (!zone) return;
        if (zone === "pocket") return toPocket(actor, dropped);
        return sew(actor, dropped, zone);
      });
    });
  }
}

/* ------------------------------------------------------------------ */
/* Sheet + paper doll integration                                      */
/* ------------------------------------------------------------------ */

/** Players only see the Cloak button and slot once they carry a Cloak of Prosperity. GMs always see them. */
function showCloakUI(actor) {
  return game.user.isGM || !!actor?.items.some(isCloak);
}

function decorateCrawlerSheet(app, element) {
  const actor = app.document;
  if (actor?.type !== "crawler") return;
  const root = element instanceof HTMLElement ? element : element?.[0];
  if (!root) return;

  // Cloak button in the inventory toolbar
  const top = root.querySelector(".inventory-top");
  if (top && !top.querySelector(".cop-open") && showCloakUI(actor)) {
    const cloak = equippedCloak(actor);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cop-open";
    btn.dataset.tooltip = cloak ? `Cloak of Prosperity (${cloak.getFlag(SCOPE, "form") || "Cloak"}): sew and use patches` : "Cloak of Prosperity";
    btn.innerHTML = `<i class="fa-solid fa-vest-patches"></i>`;
    btn.addEventListener("click", (e) => { e.preventDefault(); CloakWindow.open(actor); });
    top.querySelector(".open-hotlist")?.after(btn) ?? top.prepend(btn);
  }

  // The sheet can show its own paper doll too
  decorateDollStage(root, actor);

  // Hide patches that live on the Cloak (pocket or sewn) from the normal inventory
  if (game.settings.get(MOD, "hidePatches")) {
    root.querySelectorAll("section[data-tab='inventory'] li[data-item-id]").forEach((row) => {
      const it = actor.items.get(row.dataset.itemId);
      if (it && locationOf(it)?.cloak && equippedCloak(actor)?.id === locationOf(it).cloak) row.classList.add("cop-hidden");
    });
  }
}

function decoratePaperDoll(app, element) {
  if (!String(app.id || "").startsWith("crawl-doll-")) return;
  const root = element instanceof HTMLElement ? element : element?.[0];
  decorateDollStage(root, app.actor);
}

/** Add the Cloak slot to a paper doll, and keep the Cloak out of the Accessories row. */
function decorateDollStage(root, actor) {
  if (!actor || !root) return;
  const cloakIds = new Set(actor.items.filter(isCloak).map((i) => i.id));
  root.querySelectorAll(".doll-accessories").forEach((acc) => {
    let removed = 0;
    acc.querySelectorAll(".doll-slot[data-item-id]").forEach((el) => {
      if (cloakIds.has(el.dataset.itemId)) { el.remove(); removed++; }
    });
    const small = acc.querySelector(".doll-acc-title small");
    const m = small?.textContent.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (removed && m) small.textContent = `${Math.max(0, Number(m[1]) - removed)}/${m[2]}`;
  });
  const stage = root.querySelector(".doll-stage");
  if (!stage || stage.querySelector(".cop-doll-slot") || !showCloakUI(actor)) return;
  const cloak = equippedCloak(actor);
  const slot = document.createElement("div");
  slot.className = `doll-slot cop-doll-slot ${cloak ? "filled" : ""}`;
  slot.dataset.tooltip = cloak ? `Cloak of Prosperity: ${cloak.getFlag(SCOPE, "form") || "Cloak"}` : "Cloak of Prosperity: drop it here to wear it";
  slot.innerHTML = cloak
    ? `<img src="${esc(cloak.getFlag(SCOPE, "formImg") || cloak.img)}" alt=""><span class="doll-label">CLOAK</span>`
    : `<i class="fa-solid fa-vest-patches doll-placeholder"></i><span class="doll-label">CLOAK</span>`;
  slot.addEventListener("click", () => CloakWindow.open(actor));
  slot.addEventListener("dragover", (e) => { e.preventDefault(); slot.classList.add("cop-over"); });
  slot.addEventListener("dragleave", () => slot.classList.remove("cop-over"));
  slot.addEventListener("drop", async (e) => {
    e.preventDefault(); e.stopPropagation();
    slot.classList.remove("cop-over");
    const dropped = await resolveDroppedItem(e);
    if (!dropped) return;
    if (isCloak(dropped)) return equip(actor, dropped);
    if (isPatch(dropped)) return toPocket(actor, dropped);
    ui.notifications.warn("Only a Cloak of Prosperity fits in the Cloak slot.");
  });
  stage.appendChild(slot);
}

/* ------------------------------------------------------------------ */
/* Item sheet: Prosperity settings (header control)                    */
/* ------------------------------------------------------------------ */

async function configureItem(item) {
  const patch = item.getFlag(SCOPE, "patch") ?? {};
  const legacy = item.flags?.world?.prosperity ?? {};
  const kind = isCloak(item) ? "cloak" : isPatch(item) ? "patch" : "none";
  const rarity = patch.rarity || legacy.rarity || "Common";
  const size = patch.size || legacy.size || SIZE_BY_RARITY[rarity.toLowerCase()] || 1;
  const permanent = patch.permanent ?? legacy.permanent ?? false;
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: `Prosperity: ${item.name}`, icon: "fa-solid fa-vest-patches" },
    content: `<div class="form-group"><label>This item is</label><select name="kind">
        <option value="none" ${kind === "none" ? "selected" : ""}>A normal item</option>
        <option value="cloak" ${kind === "cloak" ? "selected" : ""}>A Cloak of Prosperity</option>
        <option value="patch" ${kind === "patch" ? "selected" : ""}>A Prosperity Patch</option></select></div>
      <fieldset><legend>Patch settings</legend>
        <div class="form-group"><label>Rarity</label><select name="rarity">${RARITIES.map((r) => `<option ${r === rarity ? "selected" : ""}>${r}</option>`).join("")}</select></div>
        <div class="form-group"><label>Size</label><input type="number" name="size" min="1" max="10" value="${size}"></div>
        <div class="form-group"><label>Permanent (stays on after use)</label><input type="checkbox" name="permanent" ${permanent ? "checked" : ""}></div>
        <p class="cop-hint">Default sizes: Common/Uncommon 1 · Rare/Epic 2 · Heroic/Mythic 3 · Relic 4 · Legendary 6 · Celestial 10.</p>
      </fieldset>`,
    buttons: [{
      action: "save", label: "Save", icon: "fa-solid fa-save", default: true,
      callback: (_e, button) => {
        const f = button.form.elements;
        return { kind: f.kind.value, rarity: f.rarity.value, size: Number(f.size.value) || 1, permanent: f.permanent.checked };
      },
    }],
    rejectClose: false,
  });
  if (!result) return;
  const update = { [`flags.${SCOPE}.cloak`]: result.kind === "cloak" };
  if (result.kind === "patch") {
    update[`flags.${SCOPE}.patch`] = { isPatch: true, rarity: result.rarity, size: result.size, permanent: result.permanent };
  } else {
    update[`flags.${SCOPE}.-=patch`] = null;
    if (legacy.patch) update["flags.world.prosperity.patch"] = false;
  }
  await item.update(update);
  ui.notifications.info(`${item.name}: ${result.kind === "none" ? "normal item" : result.kind === "cloak" ? "Cloak of Prosperity" : `${result.rarity} patch, size ${result.size}`}.`);
}

/* ------------------------------------------------------------------ */
/* Template item                                                       */
/* ------------------------------------------------------------------ */

const CLOAK_DESCRIPTION = `<p><em>Admin Notice: Congratulations on your first Boss kill! The System AI has issued you a uniform. Wear it with pride. Wear it with patches. Mostly wear it where the cameras can see it.</em></p>
<p>The <strong>Cloak of Prosperity</strong> takes any form its wearer wants: a hooded cloak, a duster, a trench coat, a leather jacket, a suit jacket. Pick the form when you put it on, and change it whenever you like.</p>
<p>Bound to its crawler. Can't be stolen, sold, or traded. Equip it from your inventory or the paper doll and it goes into its own <strong>Cloak</strong> slot, so it takes no gear slot.</p>
<p><strong>Zones:</strong> Left Chest 2 · Right Chest 2 · Left Sleeve 3 · Right Sleeve 3 · Back Panel 10. Each patch must fit inside one zone.</p>
<p><strong>Pocket:</strong> holds patches you haven't sewn on yet. Unsewn patches do nothing.</p>
<p><strong>Sewing:</strong> out of combat, 10 minutes per point of size, or instant for a fee from a saferoom Bopca. Pulling off a sewn patch destroys it.</p>
<p><strong>Using a patch:</strong> one-shot patches burn off and free their space. Permanent patches stay on as trophies and keep their space. They can be taken off, but taking one off destroys it.</p>`;

function cloakSystemData(description, quantity = 1) {
  const type = CONFIG.Item.dataModels?.equipment ? "equipment" : CONFIG.Item.dataModels?.loot ? "loot" : Object.keys(CONFIG.Item.dataModels ?? {})[0];
  const system = { description, quantity };
  const fields = CONFIG.Item.dataModels?.[type]?.schema?.fields ?? {};
  if (fields.rarity) system.rarity = "unique";
  if (fields.slot) system.slot = "accessory";
  if (fields.equipped) system.equipped = false;
  return { type, system };
}

async function createCloakTemplate() {
  const { type, system } = cloakSystemData(CLOAK_DESCRIPTION);
  const data = {
    name: "Cloak of Prosperity", type, system,
    img: "icons/equipment/back/cloak-collared-red.webp",
    flags: { [SCOPE]: { cloak: true } },
  };
  const item = await Item.create(data);
  item?.sheet.render(true);
  return item;
}


/* ------------------------------------------------------------------ */
/* One-time setup for worlds that already have Prosperity items        */
/* ------------------------------------------------------------------ */

async function migrateWorld() {
  if (!game.user.isGM || game.settings.get(MOD, "migrated")) return;
  const cloaks = game.items.filter((i) => i.name === "Cloak of Prosperity" && !isCloak(i));
  for (const c of cloaks) await c.update({ [`flags.${SCOPE}.cloak`]: true, "system.description": CLOAK_DESCRIPTION });
  await game.settings.set(MOD, "migrated", true);
  if (cloaks.length) ui.notifications.info(`Cloak of Prosperity: set up ${cloaks.length} existing Cloak item${cloaks.length > 1 ? "s" : ""}.`);
}

/** v1.1: Cloaks are Equipment. Rebuild any Cloak of another item type, keeping its flags and links. */
async function migrateToEquipment() {
  if (!game.user.isGM || game.settings.get(MOD, "migratedEquipment")) return;
  if (!CONFIG.Item.dataModels?.equipment) return game.settings.set(MOD, "migratedEquipment", true);
  let count = 0;
  const rebuild = (old) => {
    const data = old.toObject();
    const { type, system } = cloakSystemData(data.system?.description ?? CLOAK_DESCRIPTION, Number(data.system?.quantity) || 1);
    delete data._id;
    return { ...data, type, system };
  };
  // World items
  for (const old of game.items.filter((i) => isCloak(i) && i.type !== "equipment")) {
    await Item.create(rebuild(old));
    await old.delete();
    count++;
  }
  // Items owned by actors: keep the worn Cloak and the patches pointing at the new item
  for (const actor of game.actors) {
    for (const old of actor.items.filter((i) => isCloak(i) && i.type !== "equipment")) {
      const wasWorn = actor.getFlag(SCOPE, "cloakId") === old.id;
      const [created] = await actor.createEmbeddedDocuments("Item", [rebuild(old)]);
      const patches = actor.items.filter((i) => locationOf(i)?.cloak === old.id);
      if (patches.length) {
        await actor.updateEmbeddedDocuments("Item", patches.map((p) => ({ _id: p.id, [`flags.${SCOPE}.loc.cloak`]: created.id })));
      }
      if (wasWorn) {
        await actor.setFlag(SCOPE, "cloakId", created.id);
        await created.update({ "system.equipped": true, "system.slot": "accessory" }, { copInternal: true });
      }
      await old.delete();
      count++;
    }
  }
  await game.settings.set(MOD, "migratedEquipment", true);
  if (count) ui.notifications.info(`Cloak of Prosperity: converted ${count} Cloak item${count > 1 ? "s" : ""} to Equipment.`);
}

/* ------------------------------------------------------------------ */
/* Patch automation                                                    */
/* ------------------------------------------------------------------ */

const SOCKET = `module.${MOD}`;
const STAT_LABELS = { str: "Strength", int: "Intelligence", con: "Constitution", dex: "Dexterity", cha: "Charisma" };
const DAMAGE_TYPES = ["Acid", "Bludgeoning", "Electric", "Fire", "Force", "Holy", "Ice", "Necrotic", "Piercing", "Poison", "Psychic", "Slashing", "Sonic"];
const LOOT_TIERS = ["Bronze", "Silver", "Gold", "Platinum", "Legendary", "Celestial"];
const BOX_KINDS = ["Adventurer", "Apparel", "Assassin's", "Asshole's", "Benefactor", "Boss", "Bounty", "Crafter's", "Goblin", "Looter",
  "Lucky Bastard", "Lucky Bitch", "Mechanic's", "Pet", "Quest", "Savage", "Earth", "Survivor's", "Weapon", "Custom"];
const BIG_BOSS_TIERS = ["City", "Province", "Country", "Floor"];
const CANCEL = Symbol("cancel");

function activeGM() {
  return game.users.activeGM ?? game.users.find((u) => u.isGM && u.active) ?? null;
}

/** Actor operations a player may need the GM to run (for party members they don't own). */
const OPS = {
  heal: (a, { slots, source }) => a.applyHealing(slots, { source }),
  /** Heal until the Health Bar shows at least `slots` (a crawler at 0% has a hidden 0% slot to fill first). */
  healTo: async (a, { slots, source }) => {
    const missing = () => slots - (Number(a.system.healthBar?.value) || 0);
    for (let i = 0; i < 3 && missing() > 0; i++) await a.applyHealing(missing(), { source });
  },
  effect: (a, { data }) => a.createEmbeddedDocuments("ActiveEffect", [data]),
  cure: (a, { status }) => a.cureDebuff(status),
  debuff: (a, { status }) => a.addDebuff(status),
};

async function runOnActor(actor, op, args) {
  if (actor.isOwner) return OPS[op](actor, args);
  if (!activeGM()) {
    ui.notifications.warn(`A GM needs to be online to apply that to ${actor.name}.`);
    return false;
  }
  game.socket.emit(SOCKET, { op, uuid: actor.uuid, args });
  return true;
}

function registerSocket() {
  game.socket.on(SOCKET, async (msg) => {
    if (game.user !== activeGM() || !OPS[msg?.op]) return;
    const actor = await fromUuid(msg.uuid);
    if (actor) await OPS[msg.op](actor, msg.args ?? {});
  });
}

/** Build a temporary buff. expire: { rounds: n } or "combat"; outside combat it lasts until removed. */
function buffData(name, img, changes, expire, note) {
  const combat = game.combat?.started ? game.combat : null;
  const flags = { [SCOPE]: { temp: true } };
  let durationText = "Until removed.";
  if (combat && expire) {
    flags[SCOPE].expireCombat = combat.id;
    if (expire.rounds) {
      flags[SCOPE].expireRound = combat.round + expire.rounds - 1;
      durationText = expire.rounds === 1 ? "Until the end of this round." : `Until the end of round ${combat.round + expire.rounds - 1}.`;
    } else durationText = "Until the end of combat.";
  }
  return { name, img: img || "icons/svg/aura.svg", system: { conditionType: "buff", changes, durationText: note ? `${durationText} ${note}` : durationText }, flags };
}

function registerExpiry() {
  const actorsIn = (combat) => combat.combatants.map((c) => c.actor).filter(Boolean);
  const sweep = async (combat, test) => {
    for (const actor of actorsIn(combat)) {
      const ids = actor.effects.filter((e) => e.getFlag(SCOPE, "expireCombat") === combat.id && test(e)).map((e) => e.id);
      if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
    }
  };
  Hooks.on("updateCombat", (combat, changes) => {
    if (!("round" in changes) || game.user !== activeGM()) return;
    sweep(combat, (e) => { const r = e.getFlag(SCOPE, "expireRound"); return r != null && r < combat.round; });
  });
  Hooks.on("deleteCombat", (combat) => {
    if (game.user !== activeGM()) return;
    sweep(combat, () => true);
  });
}

/* ---------- choice dialogs ---------- */

async function pick(title, prompt, options, { multi = false, checked = [] } = {}) {
  if (!options.length) return null;
  const rows = options.map((o, i) => multi
    ? `<label class="cop-pick-row"><input type="checkbox" name="pick" value="${i}" ${checked.includes(o.value) ? "checked" : ""}> ${esc(o.label)}</label>`
    : `<option value="${i}">${esc(o.label)}</option>`).join("");
  const res = await foundry.applications.api.DialogV2.wait({
    window: { title, icon: "fa-solid fa-vest-patches" },
    content: `<p>${prompt}</p>${multi ? `<div class="cop-pick-list">${rows}</div>` : `<div class="form-group"><select name="pick">${rows}</select></div>`}`,
    buttons: [{
      action: "ok", label: "OK", icon: "fa-solid fa-check", default: true,
      callback: (_e, button) => multi
        ? [...button.form.querySelectorAll("input[name='pick']:checked")].map((c) => options[Number(c.value)].value)
        : options[Number(button.form.elements.pick.value)].value,
    }, { action: "cancel", label: "Cancel" }],
    rejectClose: false,
  });
  if (res == null || res === "cancel") return null;
  return res;
}

const pickStat = (title) => pick(title, "Choose a Stat:", Object.entries(STAT_LABELS).map(([k, l]) => ({ value: k, label: l })));

function skillsOf(actor, type = "skill") {
  return actor.items.filter((i) => i.type === type).sort((a, b) => a.name.localeCompare(b.name));
}

const rankOf = (item) => Number(item.system?.rank?.value) || 0;
const capOf = (item) => Number(item.system?.rank?.cap) || 15;

async function pickSkill(actor, title, { type = "skill", room = 1 } = {}) {
  const list = skillsOf(actor, type).filter((s) => rankOf(s) < capOf(s) || room === 0);
  if (!list.length) { ui.notifications.warn(`${actor.name} has no ${type === "spell" ? "Spells" : "Skills"} that can go higher.`); return null; }
  return pick(title, `Choose a ${type === "spell" ? "Spell" : "Skill"}:`, list.map((s) => ({ value: s, label: `${s.name} (Rank ${rankOf(s)})` })));
}

/** Crawlers near the user's token (or all player crawlers if there's no token). */
function partyCandidates(actor, range = 30) {
  const tokens = canvas?.scene ? canvas.tokens.placeables.filter((t) => t.actor?.type === "crawler") : [];
  const mine = actor.getActiveTokens()[0];
  if (tokens.length && mine) {
    const dist = (t) => canvas.grid.measurePath([mine.center, t.center]).distance;
    return tokens.map((t) => ({ value: t.actor, label: `${t.actor.name}${t === mine ? " (you)" : ""} · ${Math.round(dist(t))} ft`, near: dist(t) <= range }));
  }
  return game.actors.filter((a) => a.type === "crawler" && (a.hasPlayerOwner || a === actor))
    .map((a) => ({ value: a, label: a === actor ? `${a.name} (you)` : a.name, near: true }));
}

async function pickParty(actor, title, range = 30) {
  const c = partyCandidates(actor, range);
  return pick(title, `Who's in range (${range} ft)? Crawlers already in range are checked.`, c, { multi: true, checked: c.filter((x) => x.near).map((x) => x.value) });
}

/* ---------- small helpers ---------- */

async function heal(actor, slots, source) {
  await runOnActor(actor, "heal", { slots, source });
}

async function addBuff(actor, data) {
  await runOnActor(actor, "effect", { data });
}

function sealedBoxes(actor, maxTier) {
  const max = LOOT_TIERS.indexOf(maxTier);
  return actor.items.filter((i) => i.type === "lootBox" && i.system?.sealed && LOOT_TIERS.indexOf(i.system.tier) > -1 && LOOT_TIERS.indexOf(i.system.tier) < max);
}

async function upgradeBox(actor, steps, maxTier, onlyTier = null) {
  let boxes = sealedBoxes(actor, maxTier);
  if (onlyTier) boxes = boxes.filter((b) => b.system.tier === onlyTier);
  if (!boxes.length) { ui.notifications.warn(`${actor.name} has no unopened ${onlyTier ? `${onlyTier} ` : ""}loot boxes this coupon can upgrade.`); return CANCEL; }
  const box = await pick("Upgrade a Loot Box", "Choose an unopened box:", boxes.map((b) => ({ value: b, label: b.name })));
  if (!box) return CANCEL;
  const from = box.system.tier;
  const to = LOOT_TIERS[Math.min(LOOT_TIERS.indexOf(from) + steps, LOOT_TIERS.indexOf(maxTier))];
  const img = boxImage(to) ?? box.img;
  await box.update({ "system.tier": to, name: box.name.replace(from, to), img });
  return `Upgraded <strong>${esc(box.name.replace(to, from))}</strong> to <strong>${to}</strong>.`;
}

function boxImage(tier) {
  const all = [...game.items, ...game.actors.contents.flatMap((a) => a.items.contents)];
  return all.find((i) => i.type === "lootBox" && i.system?.tier === tier)?.img ?? null;
}

async function grantBox(actor, tier) {
  const kind = await pick(`${tier} Loot Box`, `Choose the kind of ${tier} box:`, BOX_KINDS.map((k) => ({ value: k, label: k === "Custom" ? `Prosperity Patch (Custom)` : k })));
  if (!kind) return CANCEL;
  const name = `${tier} ${kind} Box`;
  await actor.createEmbeddedDocuments("Item", [{
    name, type: "lootBox", img: boxImage(tier) ?? "icons/containers/chest/chest-reinforced-steel-red.webp",
    system: { tier, boxType: kind, sealed: true, quantity: 1 },
  }]);
  return `Received a sealed <strong>${esc(patchBoxName(name) ?? name)}</strong>.`;
}

async function raiseSkill(actor, amount, title, { type = "skill", setTo = null } = {}) {
  const s = await pickSkill(actor, title, { type });
  if (!s) return CANCEL;
  const old = rankOf(s);
  const next = setTo != null ? Math.max(old, setTo) : Math.min(capOf(s), old + amount);
  await s.update({ "system.rank.value": next });
  return `<strong>${esc(s.name)}</strong>: Rank ${old} → <strong>${next}</strong>${setTo == null && old + amount > capOf(s) ? ` (capped at ${capOf(s)})` : ""}.`;
}

function statTotal(actor, k) {
  const a = actor.system.attributes?.[k];
  return Number(a?.total ?? a?.value) || 0;
}

async function raiseStat(actor, k, amount) {
  const src = Number(actor._source.system.attributes?.[k]?.value) || statTotal(actor, k);
  await actor.update({ [`system.attributes.${k}.value`]: src + amount });
  return `<strong>${STAT_LABELS[k]}</strong> ${src} → <strong>${src + amount}</strong> (permanent).`;
}

async function statPercent(actor, pct) {
  const k = await pickStat(`+${pct}% to a Stat`);
  if (!k) return CANCEL;
  const gain = Math.max(1, Math.floor((statTotal(actor, k) * pct) / 100));
  return raiseStat(actor, k, gain);
}

async function statOrSkill(actor, { stat, statPct, skill }, title) {
  const choice = await pick(title, "Choose one:", [
    { value: "stat", label: stat ? `+${stat} to a Stat` : `+${statPct}% to a Stat` },
    { value: "skill", label: skill === "max" ? "Raise a Skill to Rank 15" : `+${skill} Ranks in a Skill` },
  ]);
  if (!choice) return CANCEL;
  if (choice === "skill") return skill === "max" ? raiseSkill(actor, 0, title, { setTo: 15 }) : raiseSkill(actor, skill, title);
  if (statPct) return statPercent(actor, statPct);
  const k = await pickStat(title);
  return k ? raiseStat(actor, k, stat) : CANCEL;
}

function targetToken() {
  return [...game.user.targets][0] ?? null;
}

async function whisperGM(actor, html) {
  const gms = game.users.filter((u) => u.isGM).map((u) => u.id);
  return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), whisper: gms, content: `<div class="cop-chat">${html}</div>` });
}


/** Roll a boost die now, post it, and leave a marker Effect saying what it's for. */
function boostRule(die, what) {
  return {
    auto: `Rolls ${die} now and adds a reminder Effect: +that much to your next ${what}.`,
    run: async ({ actor, name, img }) => {
      const roll = await new Roll(die).evaluate();
      await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `${name}: +${die} to your next ${what}` });
      await addBuff(actor, buffData(`${name}: +${roll.total} next ${what}`, img, [], "combat", `Add +${roll.total} to your next ${what}, then remove this Effect.`));
      return `<strong>+${roll.total}</strong> to your next ${what}.`;
    },
  };
}

/** A reminder Effect with no mechanical change (the GM or player applies it). */
function markerRule(text, expire = { rounds: 1 }) {
  return {
    auto: `Adds a reminder Effect: ${text}`,
    run: async ({ actor, name, img }) => {
      await addBuff(actor, buffData(name, img, [], expire, text));
      return esc(text);
    },
  };
}

/* ---------- the rules ---------- */

/** Each entry: auto = what the module does; run(ctx) returns chat text, or CANCEL to stop without using the patch. */
const AUTOMATIONS = {
  /* Common */
  "Pocket Lint of Fortune": { manual: "Add +2 to the d20 roll you just made, before the GM calls the result." },
  "Off-Brand Band-Aid": { auto: "Heals 1 Health Bar slot.", run: async ({ actor, name }) => { await heal(actor, 1, name); return "Healed 1 slot."; } },
  "Stretch Your Legs": { manual: "Take an extra 10ft Step this turn." },
  "Couch Cushion Money": {
    auto: "Rolls 1d6 × 10 × Floor and adds the gold.",
    run: async ({ actor, name }) => {
      const floor = Number(actor.system.details?.floor) || 1;
      const roll = await new Roll(`1d6 * 10 * ${floor}`).evaluate();
      await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `${name}: gold found` });
      const gold = (Number(actor.system.details?.gold) || 0) + roll.total;
      await actor.update({ "system.details.gold": gold });
      return `Found <strong>${roll.total} gold</strong> (now ${gold}).`;
    },
  },
  "Mug for the Camera": { manual: "Ignore the Disadvantage from Playing to the Cameras on this Check." },
  "Snack Break": {
    auto: "Removes Fatigued and restores 5 Mana.",
    run: async ({ actor }) => {
      const cured = await actor.cureDebuff("fatigued");
      const max = Number(actor.system.mana?.max) || 0;
      const now = Number(actor.system.mana?.value) || 0;
      const next = Math.min(max || now + 5, now + 5);
      await actor.update({ "system.mana.value": next });
      return `${cured ? "Fatigued removed. " : ""}Mana ${now} → <strong>${next}</strong>.`;
    },
  },

  /* Uncommon */
  "Lucky Socks": { manual: "Reroll one of your d20s and keep either result (not a Natural 1)." },
  "Hype Man": {
    auto: "+1 Action this round (non-Attack).",
    run: async ({ actor, name, img }) => { await addBuff(actor, buffData(name, img, [{ key: "system.actions.extra", type: "add", value: 1 }], { rounds: 1 }, "Non-Attack Action only.")); return "+1 Action this round (non-Attack)."; },
  },
  "Duct Tape Miracle": { auto: "Heals 3 Health Bar slots.", run: async ({ actor, name }) => { await heal(actor, 3, name); return "Healed 3 slots."; } },
  "Shake It Off": {
    auto: "Removes one Debuff you choose.",
    run: async ({ actor }) => {
      const debuffs = actor.effects.filter((e) => e.system?.conditionType === "debuff" && !e.statuses?.has("dead"));
      if (!debuffs.length) { ui.notifications.info(`${actor.name} has no Debuffs to shake off.`); return CANCEL; }
      const e = await pick("Shake It Off", "Remove which Debuff?", debuffs.map((d) => ({ value: d, label: d.name })));
      if (!e) return CANCEL;
      await e.delete();
      return `Removed <strong>${esc(e.name)}</strong>.`;
    },
  },
  "Bubble Wrap": {
    auto: "+2 DR until the end of the round.",
    run: async ({ actor, name, img }) => { await addBuff(actor, buffData(name, img, [{ key: "system.dr.bonus", type: "add", value: 2 }], { rounds: 1 })); return "+2 DR until the end of the round."; },
  },
  "Trust Me, Bro": {
    auto: "Adds an Advantage-on-checks buff. Remove it after your check.",
    run: async ({ actor, name, img }) => { await addBuff(actor, buffData(name, img, [{ key: "checkMode:All", type: "crawlspace.rollMode", value: "advantage" }], { rounds: 1 }, "One non-combat Skill Check. Remove it after the check.")); return "Advantage on your next non-combat Skill Check."; },
  },

  /* Rare */
  "Encore!": {
    auto: "+1 Action this round (use it to attack).",
    run: async ({ actor, name, img }) => { await addBuff(actor, buffData(name, img, [{ key: "system.actions.extra", type: "add", value: 1 }], { rounds: 1 }, "Extra Attack Action.")); return "+1 Attack Action this round."; },
  },
  "Thumb on the Scale": {
    auto: "+1 AI Favor.",
    run: async ({ actor }) => { const v = (Number(actor.system.details?.aiFavor) || 0) + 1; await actor.update({ "system.details.aiFavor": v }); return `AI Favor is now <strong>${v}</strong>.`; },
  },
  "Cut to Commercial": { manual: "GM: the attack that just hit misses instead. Against a Boss, it hits for half damage." },
  "Maximum Effort": { manual: "Your next damage roll this round counts every die as its max value." },
  "Upgrade Coupon (Minor)": { auto: "Upgrades one unopened Bronze box to Silver.", run: ({ actor }) => upgradeBox(actor, 1, "Silver", "Bronze") },
  "Mana Faucet": {
    auto: "Restores Mana equal to half your Max Mana.",
    run: async ({ actor }) => {
      const max = Number(actor.system.mana?.max) || 0;
      const now = Number(actor.system.mana?.value) || 0;
      const next = Math.min(max, now + Math.floor(max / 2));
      await actor.update({ "system.mana.value": next });
      return `Mana ${now} → <strong>${next}</strong>.`;
    },
  },

  /* Epic */
  "Called Shot": { manual: "Your next attack this round that hits counts as a Critical Hit." },
  "Full Service": {
    auto: "Heals 6 slots and mends one Minor Injury.",
    run: async ({ actor, name }) => {
      await heal(actor, 6, name);
      const inj = actor.effects.find((e) => e.statuses?.has("minor-injury"));
      if (inj) await inj.delete();
      return `Healed 6 slots${inj ? " and mended a Minor Injury" : ""}.`;
    },
  },
  "Rally Cry": {
    auto: "You and chosen allies within 30ft get Advantage on attacks until the end of next round.",
    run: async ({ actor, name, img }) => {
      const who = await pickParty(actor, name);
      if (!who?.length) return CANCEL;
      for (const a of who) await addBuff(a, buffData(name, img, [{ key: "attackMode:All", type: "crawlspace.rollMode", value: "advantage" }], { rounds: 2 }));
      return `Advantage on attacks: ${who.map((a) => esc(a.name)).join(", ")}.`;
    },
  },
  "Upgrade Coupon": { auto: "Upgrades one unopened box by one tier (max Gold).", run: ({ actor }) => upgradeBox(actor, 1, "Gold") },
  "Power Surge": {
    auto: "+5 to a Stat you choose until the end of combat.",
    run: async ({ actor, name, img }) => {
      const k = await pickStat(name);
      if (!k) return CANCEL;
      await addBuff(actor, buffData(`${name} (${STAT_LABELS[k]})`, img, [{ key: `system.attributes.${k}.value`, type: "add", value: 5 }], "combat", "Or one scene outside combat."));
      return `+5 ${STAT_LABELS[k]} for this scene.`;
    },
  },
  "Mulligan": { manual: "Reroll one d20 after the GM announces the result (not a Natural 1)." },

  /* Heroic */
  "Not Dead Yet": {
    auto: "If you're at 0%, you're back up at 1 Health Bar slot.",
    run: async ({ actor, name }) => {
      if ((Number(actor.system.healthBar?.value) || 0) > 0) {
        ui.notifications.warn("Use Not Dead Yet right after a hit drops you to 0%.");
        return CANCEL;
      }
      await actor.cureDebuff("dead");
      await actor.cureDebuff("dying");
      await runOnActor(actor, "healTo", { slots: 1, source: name });
      return "Back up at <strong>1 Health Bar slot</strong>.";
    },
  },
  "Time Out": {
    auto: "Grants a full extra turn's worth of Actions this round. Once per combat.",
    run: async ({ actor, name, img }) => {
      const combat = game.combat?.started ? game.combat : null;
      if (combat && actor.getFlag(SCOPE, "timeOutCombat") === combat.id) { ui.notifications.warn("Time Out can only be used once per combat."); return CANCEL; }
      const n = Number(actor.system.actions?.total) || 2;
      await addBuff(actor, buffData(name, img, [{ key: "system.actions.extra", type: "add", value: n }], { rounds: 1 }, "A full extra turn."));
      if (combat) await actor.setFlag(SCOPE, "timeOutCombat", combat.id);
      return `+${n} Actions this round (a full extra turn).`;
    },
  },
  "Plot Armor": {
    auto: "Immunity to a damage type you choose until the end of combat.",
    run: async ({ actor, name, img }) => {
      const t = await pick(name, "Immune to which damage type?", DAMAGE_TYPES.map((d) => ({ value: d, label: d })));
      if (!t) return CANCEL;
      await addBuff(actor, buffData(`${name} (${t})`, img, [{ key: "system.traits.immunities", type: "add", value: t }], "combat"));
      return `Immune to <strong>${t}</strong> damage until the end of combat.`;
    },
  },
  "Group Hug": {
    auto: "Heals 4 slots for you and chosen allies within 30ft.",
    run: async ({ actor, name }) => {
      const who = await pickParty(actor, name);
      if (!who?.length) return CANCEL;
      for (const a of who) await heal(a, 4, name);
      return `Healed 4 slots: ${who.map((a) => esc(a.name)).join(", ")}.`;
    },
  },
  "Training Montage": { auto: "+1 Rank in a Skill you choose.", run: ({ actor, name }) => raiseSkill(actor, 1, name) },
  "Insider Info": {
    auto: "Sends the GM a private request about your target.",
    run: async ({ actor }) => {
      const t = targetToken();
      await whisperGM(actor, `<h3>Insider Info</h3><p><strong>${esc(actor.name)}</strong> wants one weakness or hidden mechanic of <strong>${esc(t?.name ?? "the Boss they can see")}</strong>.</p>`);
      return "The GM has been asked. Watch for a whisper.";
    },
  },

  /* Mythic */
  "Undo Button": { manual: "GM: undo the crawler's last Action this round; they take it again." },
  "Upgrade Coupon (Major)": { auto: "Upgrades one unopened box by two tiers (max Platinum).", run: ({ actor }) => upgradeBox(actor, 2, "Platinum") },
  "Hired Muscle": { manual: "GM: summon a minion at the crawler's level for the rest of the combat (Mob vs. Mob rules)." },
  "Freeze Frame": {
    auto: "Your targeted enemy gets a 'loses next turn' marker. Bosses above Borough tier are immune.",
    run: async ({ actor, name, img }) => {
      const t = targetToken();
      if (!t?.actor) { ui.notifications.warn("Target the enemy first (T while hovering its token)."); return CANCEL; }
      const s = t.actor.system ?? {};
      if (s.kind === "boss" && BIG_BOSS_TIERS.includes(s.bossTier)) { ui.notifications.warn(`${t.name} is a ${s.bossTier} Boss. Freeze Frame only works on Mobs and Bosses of Borough tier or lower.`); return CANCEL; }
      await addBuff(t.actor, buffData(`${name}: loses next turn`, img, [], { rounds: 2 }));
      return `<strong>${esc(t.name)}</strong> loses its next turn.`;
    },
  },
  "Infusion": { auto: "Choose +5 to a Stat or +3 Ranks in a Skill (permanent).", run: ({ actor, name }) => statOrSkill(actor, { stat: 5, skill: 3 }, name) },
  "Reroll Reality": { manual: "GM: reroll one property on a magic item the crawler owns." },

  /* Relic */
  "Heirloom Polish": { manual: "GM: add one roll on the Enchanted item tables to an item the crawler owns." },
  "Real Estate Agent": { manual: "GM: give a Personal Space Coupon or a Crafting Table Upgrade Coupon." },
  "Spellbook Lottery": {
    auto: "Asks the GM to offer three Spells.",
    run: async ({ actor }) => { await whisperGM(actor, `<h3>Spellbook Lottery</h3><p>Offer <strong>${esc(actor.name)}</strong> three Spells to choose from.</p>`); return "The GM will offer three Spells."; },
  },
  "Showstopper": {
    auto: "For one round, enemies attack chosen allies with Disadvantage and they attack with Advantage.",
    run: async ({ actor, name, img }) => {
      const who = await pickParty(actor, name, 9999);
      if (!who?.length) return CANCEL;
      for (const a of who) await addBuff(a, buffData(name, img, [
        { key: "attackMode:All", type: "crawlspace.rollMode", value: "advantage" },
        { key: "incomingAttackMode:All", type: "crawlspace.rollMode", value: "disadvantage" },
      ], { rounds: 1 }));
      return `Showstopper on: ${who.map((a) => esc(a.name)).join(", ")}.`;
    },
  },
  "Golden Ticket": { auto: "Gives you a sealed Platinum box of the kind you choose.", run: ({ actor }) => grantBox(actor, "Platinum") },
  "Greater Infusion": { auto: "Choose +5% to a Stat or +4 Ranks in a Skill (permanent).", run: ({ actor, name }) => statOrSkill(actor, { statPct: 5, skill: 4 }, name) },

  /* Legendary */
  "Lazarus Clause": {
    auto: "Brings back a party member who just died: 3 slots and a Major Injury.",
    run: async ({ actor, name }) => {
      const fallen = game.actors.filter((a) => a.type === "crawler" && a !== actor && (a.statuses?.has("dead") || a.statuses?.has("dying") || (Number(a.system.healthBar?.value) || 0) === 0));
      if (!fallen.length) { ui.notifications.warn("No crawler is dead or dying."); return CANCEL; }
      const who = await pick(name, "Bring back whom?", fallen.map((a) => ({ value: a, label: a.name })));
      if (!who) return CANCEL;
      await runOnActor(who, "cure", { status: "dead" });
      await runOnActor(who, "cure", { status: "dying" });
      await runOnActor(who, "healTo", { slots: 3, source: name });
      await runOnActor(who, "debuff", { status: "major-injury" });
      return `<strong>${esc(who.name)}</strong> is back with 3 slots and a Major Injury.`;
    },
  },
  "Legendary Infusion": { auto: "Choose +10% to a Stat or +5 Ranks in a Skill (permanent).", run: ({ actor, name }) => statOrSkill(actor, { statPct: 10, skill: 5 }, name) },
  "The Big Box": { auto: "Gives you a sealed Legendary box of the kind you choose.", run: ({ actor }) => grantBox(actor, "Legendary") },
  "Director's Cut": { manual: "GM: change the d20 that was just rolled to a Natural 20 or a Natural 1 (crawler's choice)." },
  "Untouchable": {
    auto: "Attacks against you have Disadvantage and you get +3 DR until the end of combat.",
    run: async ({ actor, name, img }) => {
      await addBuff(actor, buffData(name, img, [
        { key: "incomingAttackMode:All", type: "crawlspace.rollMode", value: "disadvantage" },
        { key: "system.dr.bonus", type: "add", value: 3 },
      ], "combat", "Normal +3 Buff cap applies."));
      return "Untouchable until the end of combat.";
    },
  },
  "Forbidden Knowledge": {
    auto: "Raises a Spell you know by 2 Ranks (or ask the GM for a rare Spell).",
    run: async ({ actor, name }) => {
      const choice = await pick(name, "Choose one:", [{ value: "raise", label: "Raise a Spell I know by 2 Ranks" }, { value: "learn", label: "Learn a rare Spell (the GM picks)" }]);
      if (!choice) return CANCEL;
      if (choice === "learn") { await whisperGM(actor, `<h3>Forbidden Knowledge</h3><p>Give <strong>${esc(actor.name)}</strong> a rare Spell.</p>`); return "The GM will choose a rare Spell."; }
      return raiseSkill(actor, 2, name, { type: "spell" });
    },
  },

  /* Celestial */
  "Max Out": { auto: "Raises a Skill you choose to Rank 15.", run: ({ actor, name }) => raiseSkill(actor, 0, name, { setTo: 15 }) },
  "Rewrite": {
    auto: "Choose +20% to a Stat, or swap the values of two Stats (permanent).",
    run: async ({ actor, name }) => {
      const choice = await pick(name, "Choose one:", [{ value: "pct", label: "+20% to a Stat" }, { value: "swap", label: "Swap two Stats" }]);
      if (!choice) return CANCEL;
      if (choice === "pct") return statPercent(actor, 20);
      const a = await pickStat("Swap: first Stat");
      if (!a) return CANCEL;
      const b = await pick("Swap: second Stat", "Swap with:", Object.entries(STAT_LABELS).filter(([k]) => k !== a).map(([k, l]) => ({ value: k, label: l })));
      if (!b) return CANCEL;
      const va = Number(actor._source.system.attributes[a].value) || 0;
      const vb = Number(actor._source.system.attributes[b].value) || 0;
      await actor.update({ [`system.attributes.${a}.value`]: vb, [`system.attributes.${b}.value`]: va });
      return `Swapped <strong>${STAT_LABELS[a]}</strong> (${va} → ${vb}) and <strong>${STAT_LABELS[b]}</strong> (${vb} → ${va}).`;
    },
  },
  "Showrunner's Veto": { manual: "GM: cancel the event (an attack, a Spell, a trap, a Boss ability, or a death)." },
  "The Celestial Box": { auto: "Gives you a sealed Celestial box of the kind you choose.", run: ({ actor }) => grantBox(actor, "Celestial") },
  "Deus Ex Machina": {
    auto: "Asks the GM for a deity's favor.",
    run: async ({ actor }) => { await whisperGM(actor, `<h3>Deus Ex Machina</h3><p>A deity takes notice of <strong>${esc(actor.name)}</strong>. Grant one favor at Celestial <em>Something Unique</em> power.</p>`); return "A deity has noticed. The GM will decide what happens."; },
  },
  "Make a Wish": {
    auto: "Sends your wish to the GM.",
    run: async ({ actor, name }) => {
      const wish = await foundry.applications.api.DialogV2.wait({
        window: { title: name, icon: "fa-solid fa-star" },
        content: `<p>Describe your wish. The GM approves it or adjusts it to fit Celestial power.</p><textarea name="wish" rows="4" style="width:100%"></textarea>`,
        buttons: [{ action: "ok", label: "Wish", default: true, callback: (_e, b) => b.form.elements.wish.value.trim() }, { action: "cancel", label: "Cancel" }],
        rejectClose: false,
      });
      if (!wish || wish === "cancel") return CANCEL;
      await whisperGM(actor, `<h3>Make a Wish</h3><p><strong>${esc(actor.name)}</strong> wishes:</p><blockquote>${esc(wish)}</blockquote>`);
      return `Wished: <em>${esc(wish)}</em>`;
    },
  },

  /* Converted from the Ardynn prosperity cards */
  "Minor Offensive Boost": boostRule("1d4", "attack roll"),
  "Minor Defensive Boost": boostRule("1d4", "Evade Check (or Stat Check to resist an effect)"),
  "Minor Skill Boost": boostRule("1d4", "Skill Check"),
  "Tactical Shift": { manual: "Move up to 15ft now. No Action, and enemies get no free attack as you leave." },
  "Moderate Offensive Boost": boostRule("1d6", "attack roll"),
  "Moderate Defensive Boost": boostRule("1d6", "Evade Check (or Stat Check to resist an effect)"),
  "Moderate Skill Boost": boostRule("1d6", "Skill Check"),
  "Destructive Precision": markerRule("This turn, you may reroll each of your damage rolls and take the new result."),
  "Vitality Surge": {
    auto: "Rolls 1d4 and heals that many Health Bar slots.",
    run: async ({ actor, name }) => {
      const roll = await new Roll("1d4").evaluate();
      await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `${name}: slots healed` });
      await heal(actor, roll.total, name);
      return `Healed <strong>${roll.total}</strong> slot${roll.total > 1 ? "s" : ""}.`;
    },
  },
  "Opportune Deflection": {
    auto: "+half your Level (min 1) to Evade until the end of the round, for the next melee attack.",
    run: async ({ actor, name, img }) => {
      const bonus = Math.max(1, Math.floor((Number(actor.system.details?.level) || 1) / 2));
      await addBuff(actor, buffData(name, img, [{ key: "system.evade.bonus", type: "add", value: bonus }], { rounds: 1 }, "Against the next melee attack. Remove it after that attack."));
      return `+${bonus} Evade against the next melee attack.`;
    },
  },
  "Arcane Surge": {
    auto: "Choose: reset a Cooldown (the GM confirms), or restore a quarter of your Max Mana. Once per day.",
    run: async ({ actor, name }) => {
      const day = Math.floor((game.time.worldTime || 0) / 108000); // 30-hour dungeon days
      if (actor.getFlag(SCOPE, "arcaneSurgeDay") === day) { ui.notifications.warn("Arcane Surge can only be used once per day."); return CANCEL; }
      const choice = await pick(name, "Choose one:", [{ value: "cool", label: "Reset the Cooldown on a Spell, Skill or item" }, { value: "mana", label: "Restore a quarter of my Max Mana" }]);
      if (!choice) return CANCEL;
      await actor.setFlag(SCOPE, "arcaneSurgeDay", day);
      if (choice === "cool") {
        await whisperGM(actor, `<h3>Arcane Surge</h3><p><strong>${esc(actor.name)}</strong> resets the Cooldown on one Spell, Skill or item.</p>`);
        return "Cooldown reset (the GM has been told).";
      }
      const max = Number(actor.system.mana?.max) || 0;
      const now = Number(actor.system.mana?.value) || 0;
      const next = Math.min(max, now + Math.max(1, Math.floor(max / 4)));
      await actor.update({ "system.mana.value": next });
      return `Mana ${now} → <strong>${next}</strong>.`;
    },
  },
  "Major Offensive Boost": boostRule("1d8", "attack roll"),
  "Major Defensive Boost": boostRule("1d8", "Evade Check (or Stat Check to resist an effect)"),
  "Major Skill Boost": boostRule("1d8", "Skill Check"),
  "Lucky Break": { manual: "Reroll one of your failed rolls and take the new result.", limitSewn: 1 },
  "Fortuitous Circumstance": {
    auto: "Whispers the GM to add one helpful detail to the scene.",
    run: async ({ actor }) => {
      await whisperGM(actor, `<h3>Fortuitous Circumstance</h3><p>Add one helpful detail to <strong>${esc(actor.name)}</strong>'s scene (a key under the mat, a distracted guard, an open window). Max two active in the party.</p>`);
      return "Luck is on its way. The GM will add something helpful.";
    },
  },
  "Steadfast Resolve": {
    auto: "+2 DR until the end of combat.",
    run: async ({ actor, name, img }) => { await addBuff(actor, buffData(name, img, [{ key: "system.dr.bonus", type: "add", value: 2 }], "combat")); return "+2 DR until the end of combat."; },
  },
  "Potent Offensive Boost": boostRule("1d12", "attack roll"),
  "Potent Defensive Boost": boostRule("1d12", "Evade Check (or Stat Check to resist an effect)"),
  "Potent Skill Boost": boostRule("1d12", "Skill Check"),
  "Unerring Strike": markerRule("Your next attack this round hits automatically. Roll anyway to check for a Critical Hit."),
  "Devastating Strike": markerRule("Your next attack this round that hits deals ×2 damage."),
  "Assured Success": markerRule("Your next Skill Check is an automatic Standard Success. Roll anyway to see if you do better.", "combat"),
  "Divine Intercession": {
    auto: "Removes all your Debuffs and heals 2 Health Bar slots.",
    run: async ({ actor, name }) => {
      const debuffs = actor.effects.filter((e) => e.system?.conditionType === "debuff" && !e.statuses?.has("dead"));
      if (debuffs.length) await actor.deleteEmbeddedDocuments("ActiveEffect", debuffs.map((e) => e.id));
      await heal(actor, 2, name);
      return `${debuffs.length ? `Removed ${debuffs.length} Debuff${debuffs.length > 1 ? "s" : ""} and healed` : "Healed"} 2 slots.`;
    },
  },

  /* Special */
  "Thanks for Playing!": { manual: "Hold it up to the camera. The GM may give a small Popularity bump for the laugh." },
};

/* ------------------------------------------------------------------ */
/* Timed boost patches (30 in-dungeon hours)                           */
/* ------------------------------------------------------------------ */

/** Rebalance boost patches here. Values are read when a patch is used, so changes apply to new uses at once.
 *  Run CloakOfProsperity.generateBoostPatches() afterwards to refresh the item text. */
const BOOST_CONFIG = {
  durationSeconds: 108000, // 30 in-dungeon hours (one dungeon day)
  rarities: {
    common:    { label: "Common",    stat: 1, dr: 1, mana: 5,  cost: 1 },
    uncommon:  { label: "Uncommon",  stat: 2, dr: 2, mana: 10, cost: 3 },
    rare:      { label: "Rare",      stat: 3, dr: 3, mana: 15, cost: 5 },
    epic:      { label: "Epic",      stat: 4, dr: 4, mana: 20, cost: 10 },
    legendary: { label: "Legendary", stat: 5, dr: 5, mana: 25, cost: 45 },
    celestial: { label: "Celestial", stat: 6, dr: 6, mana: 30, cost: 55 },
  },
  families: {
    str:  { name: "Gym Rat",       kind: "stat", key: "system.attributes.str.bonus", label: "Strength",         icon: "icons/svg/sword.svg" },
    con:  { name: "Thick Skull",   kind: "stat", key: "system.attributes.con.bonus", label: "Constitution",     icon: "icons/svg/skull.svg" },
    dex:  { name: "Quick Feet",    kind: "stat", key: "system.attributes.dex.bonus", label: "Dexterity",        icon: "icons/svg/wingfoot.svg" },
    int:  { name: "Big Brain",     kind: "stat", key: "system.attributes.int.bonus", label: "Intelligence",     icon: "icons/svg/book.svg" },
    cha:  { name: "Silver Tongue", kind: "stat", key: "system.attributes.cha.bonus", label: "Charisma",         icon: "icons/svg/sound.svg" },
    dr:   { name: "Ironclad",      kind: "dr",   key: "system.dr.bonus",             label: "Damage Reduction", icon: "icons/svg/shield.svg" },
    mana: { name: "Mana Battery",  kind: "mana", key: "system.mana.bonus",           label: "Maximum Mana",     icon: "icons/svg/lightning.svg" },
  },
  artFolder: "assets/ProsperityPatches/boosts",
  flatArtFolder: "assets/ProsperityPatches/new42",
  flavor: {
    str: [
      "Sponsored by a protein powder that is legally distinct from protein.",
      "Do you even lift? You do now. For thirty hours.",
      "Side effects include grunting, mirror selfies and unsolicited form advice.",
      "Your muscles have been temporarily upgraded to the Premium Plan.",
      "The crowd loves a meathead. The crowd is not wrong.",
      "Strength so absurd the System filed it under special effects.",
    ],
    con: [
      "Studies show the skull is the body's original helmet. Studies are unfunded.",
      "Headbutt-rated. Not that you should. But you could.",
      "Your bones are now slightly more stubborn than your opinions.",
      "Concussions hate this one weird trick.",
      "Durable enough to survive a season of reality television.",
      "Your skull is now load-bearing for the entire franchise.",
    ],
    dex: [
      "For when running away is a strategy, not a failure.",
      "Your ankles have signed a sponsorship deal.",
      "Cardio is the first rule of the dungeon. This is the second.",
      "Dodge, duck, dip, dive and file for a patent on all four.",
      "Viewers report you moving faster than the replay camera.",
      "Light speed was taken. This is the next best thing.",
    ],
    int: [
      "Not actual brain growth. Please stop asking.",
      "Temporarily smarter than the average mob. Low bar. Still counts.",
      "Results not typical. Results not permanent. Results not refundable.",
      "Now you can read the Terms of Service. You will regret it.",
      "Your thoughts have thoughts. Those thoughts have a podcast.",
      "Galaxy-brain certified. The AI is mildly threatened.",
    ],
    cha: [
      "Lie to monsters with confidence. They respect that.",
      "Smoother than the dungeon's legal team.",
      "Your ratings went up just from sewing it on.",
      "Talk your way out of anything except the dungeon.",
      "Sponsors call you back now. All of them. Constantly.",
      "So charming the System briefly considered giving you a spin-off.",
    ],
    dr: [
      "Because apparently getting stabbed repeatedly isn't a sustainable defensive strategy.",
      "Pointy things are now merely an inconvenience.",
      "Armor for the budget-conscious and the frequently hit.",
      "Rated for goblins, mostly-rated for hobgoblins.",
      "Hit it with a truck. Actually, please don't test that.",
      "Certified non-stabbable by the Syndicate Bureau of Standards. Mostly.",
    ],
    mana: [
      "Batteries not included. Wait, it's the battery. Never mind.",
      "Extra storage for your magic. Does not refill it, you cheapskate.",
      "Like a bigger gas tank on a car that's still on empty.",
      "Now with 30% more room for poor decisions.",
      "Holds enough mana to make a wizard jealous and a viewer bored.",
      "Bigger than your bank account. Also emptier, until you fill it.",
    ],
  },
};

const BOOST_RARITY_ORDER = Object.keys(BOOST_CONFIG.rarities);
const BOOST_HOURS = () => BOOST_CONFIG.durationSeconds / 3600;

function boostOf(item) {
  return item?.flags?.world?.prosperity?.boost ?? item?.flags?.[SCOPE]?.patch?.boost ?? null;
}

function boostValue(family, rarity) {
  const f = BOOST_CONFIG.families[family], r = BOOST_CONFIG.rarities[rarity];
  return f && r ? r[f.kind] : null;
}

function boostText(family, value) {
  return `+${value} ${BOOST_CONFIG.families[family]?.label ?? family}`;
}

function boostItemName(family, rarity) {
  // "Big Brain - Common": the family name, then the rarity, so the six of a family can be told apart.
  return `${BOOST_CONFIG.families[family].name} - ${BOOST_CONFIG.rarities[rarity].label}`;
}

function formatWorldTime(t) {
  try { return game.time.calendar.format(t); } catch { return `world time ${Math.round(t)}`; }
}

function boostAutomation(b) {
  const fam = BOOST_CONFIG.families[b.family];
  const value = boostValue(b.family, b.rarity);
  if (!fam || value == null) return null;
  return {
    auto: `${boostText(b.family, value)} for ${BOOST_HOURS()} in-dungeon hours. Doesn't stack with another ${fam.name}: a stronger one replaces a weaker one, the same one refreshes the timer.`,
    run: ({ actor, item }) => applyBoost(actor, item),
  };
}

/** Seconds in an effect duration ({value, units}); a day is one dungeon day on this world's calendar. */
function durationSeconds(d) {
  const v = Number(d?.value);
  if (!Number.isFinite(v) || v <= 0) return null;
  const c = game.time.calendar?.days ?? {};
  const minute = Number(c.secondsPerMinute) || 60, hour = minute * (Number(c.minutesPerHour) || 60), day = hour * (Number(c.hoursPerDay) || 24);
  return v * ({ seconds: 1, minutes: minute, hours: hour, days: day }[d.units] ?? NaN) || null;
}

/** Seconds from duration text such as "30 hours" or "2 days" (what the Effects tab shows on a patch). */
function textSeconds(text) {
  const m = String(text ?? "").match(/(\d+(?:\.\d+)?)\s*(second|minute|hour|day)s?/i);
  return m ? durationSeconds({ value: Number(m[1]), units: `${m[2].toLowerCase()}s` }) : null;
}

/** The effect stored on a boost patch's Effects tab (applied on use, never while carried). */
function boostEffectOf(item) {
  return item.effects?.find((e) => !e.transfer) ?? null;
}

/** Strength of a boost effect, for the no-stacking rule: the biggest number it adds. */
function effectStrength(changes) {
  return Math.max(0, ...(changes ?? []).map((c) => Number(c.value) || 0));
}

function boostEffectData(family, rarity, img) {
  const fam = BOOST_CONFIG.families[family];
  const value = boostValue(family, rarity);
  return {
    name: `${fam.name}: ${boostText(family, value)}`,
    img: img || fam.icon,
    transfer: false,
    system: { conditionType: "buff", changes: [{ key: fam.key, type: "add", value: String(value) }], durationText: `${BOOST_HOURS()} hours` },
    flags: { [SCOPE]: { boost: { family, rarity } } },
  };
}

async function applyBoost(actor, item) {
  const b = boostOf(item);
  const fam = BOOST_CONFIG.families[b.family];
  const stored = boostEffectOf(item)?.toObject();
  const src = stored ?? boostEffectData(b.family, b.rarity, item.img);
  const changes = src.system?.changes ?? [];
  if (!changes.length) {
    ui.notifications.warn(`${item.name} has no bonus on its Effects tab, so nothing would happen. It wasn't used.`);
    return CANCEL;
  }
  const value = effectStrength(changes);
  const seconds = durationSeconds(src.duration) ?? textSeconds(src.system?.durationText) ?? BOOST_CONFIG.durationSeconds;
  const now = game.time.worldTime;
  const expires = now + seconds;
  const ends = formatWorldTime(expires);
  const hours = Math.round((seconds / 3600) * 10) / 10;
  const existing = actor.effects.find((e) => e.getFlag(SCOPE, "boost")?.family === b.family);
  let verb = "gets";
  if (existing) {
    const oldValue = Number(existing.getFlag(SCOPE, "boost")?.value) || effectStrength(existing.system?.changes);
    if (oldValue > value) {
      ui.notifications.warn(`${actor.name} already has a stronger ${fam.name} (${existing.name}). This patch would do nothing, so it wasn't used.`);
      return CANCEL;
    }
    verb = oldValue === value ? "refreshes" : "upgrades to";
  }
  // Name it from the real number, so an edited Effect never shows a stale "+1".
  const label = changes.length === 1 && changes[0].key === fam.key ? `${fam.name}: ${boostText(b.family, value)}` : (src.name || fam.name);
  const data = {
    name: label,
    img: src.img || item.img,
    origin: item.uuid,
    disabled: false,
    transfer: false,
    duration: { value: seconds, units: "seconds" },
    start: { time: now },
    system: { ...(src.system ?? {}), conditionType: "buff", changes, durationText: `${hours} in-dungeon hours. Ends ${ends}.` },
    flags: { [SCOPE]: { boost: { family: b.family, rarity: b.rarity, value, expires, patch: item.name } } },
  };
  if (existing) await existing.update(data);
  else await actor.createEmbeddedDocuments("ActiveEffect", [data]);
  const touchesMana = changes.some((c) => c.key === "system.mana.bonus");
  const manaNote = touchesMana ? " Current Mana doesn't change; there's just more room to fill." : "";
  return `<strong>${esc(actor.name)}</strong> ${verb} <strong>${esc(label.replace(/^[^:]+:\s*/, ""))}</strong> until <strong>${esc(ends)}</strong> (${hours} in-dungeon hours).${manaNote}`;
}

/** GM: delete boosts whose time is up. Runs when game time moves and when the world loads. */
async function sweepBoosts() {
  if (game.user !== activeGM()) return;
  const now = game.time.worldTime;
  const actors = new Set(game.actors);
  for (const scene of game.scenes) for (const t of scene.tokens) if (!t.actorLink && t.actor) actors.add(t.actor);
  for (const actor of actors) {
    const gone = actor.effects.filter((e) => { const b = e.getFlag(SCOPE, "boost"); return b && Number(b.expires) <= now; });
    if (!gone.length) continue;
    await actor.deleteEmbeddedDocuments("ActiveEffect", gone.map((e) => e.id));
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      whisper: [...game.users.filter((u) => u.isGM || actor.testUserPermission(u, "OWNER")).map((u) => u.id)],
      content: `<div class="cop-chat"><p><i class="fa-solid fa-hourglass-end"></i> <strong>${esc(actor.name)}</strong>'s ${gone.map((e) => `<strong>${esc(e.name)}</strong>`).join(", ")} wore off.</p></div>`,
    });
  }
}

function registerBoostHooks() {
  const sweep = foundry.utils.debounce(sweepBoosts, 250);
  Hooks.on("updateWorldTime", () => sweep());
  // A lower max (Mana Battery or Big Brain ending) can't leave current Mana above the new max.
  Hooks.on("deleteActiveEffect", async (effect) => {
    const actor = effect.parent;
    if (!effect.getFlag(SCOPE, "boost") || actor?.documentName !== "Actor" || game.user !== activeGM()) return;
    const max = Number(actor.system.mana?.max), cur = Number(actor.system.mana?.value);
    if (Number.isFinite(max) && cur > max) await actor.update({ "system.mana.value": max });
  });
}

/** Art for boost patches: either <artFolder>/<rarity>/<family>.png or a flat <flatArtFolder>/<rarity>-<family>.png. */
async function findBoostArt() {
  const FP = foundry.applications.apps.FilePicker.implementation;
  const slug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const base = (f) => decodeURIComponent(f.split("/").pop()).replace(/\.(webp|png|jpe?g)$/i, "").toLowerCase();
  const list = async (dir) => { try { return (await FP.browse("data", dir)).files; } catch { return []; } };
  const art = {};
  for (const rarity of BOOST_RARITY_ORDER) {
    for (const f of await list(`${BOOST_CONFIG.artFolder}/${rarity}`)) {
      for (const [family, fam] of Object.entries(BOOST_CONFIG.families)) if (base(f) === slug(fam.name)) art[`${family}|${rarity}`] = f;
    }
  }
  for (const f of await list(BOOST_CONFIG.flatArtFolder)) {
    for (const rarity of BOOST_RARITY_ORDER) for (const [family, fam] of Object.entries(BOOST_CONFIG.families)) {
      if (base(f) === `${rarity}-${slug(fam.name)}`) art[`${family}|${rarity}`] = f;
    }
  }
  return art;
}

function boostDescription(family, rarity) {
  const fam = BOOST_CONFIG.families[family], r = BOOST_CONFIG.rarities[rarity];
  const value = r[fam.kind], size = SIZE_BY_RARITY[rarity];
  const color = RARITY_COLORS[rarity] || "#d4af37";
  const quip = BOOST_CONFIG.flavor[family][BOOST_RARITY_ORDER.indexOf(rarity)] ?? BOOST_CONFIG.flavor[family][0];
  const extra = fam.kind === "mana"
    ? " It raises your maximum only. It doesn't restore any Mana."
    : fam.kind === "stat" ? ` It counts for everything ${fam.label} affects${family === "int" ? ", including your maximum Mana" : ""}.` : "";
  return `<p><strong style="color:${color}">${r.label} Prosperity Patch</strong> · Size ${size} · ${size <= 2 ? "Chest, sleeve or back" : size <= 3 ? "Sleeve or back" : "Back only"} · ${r.cost} Voucher${r.cost === 1 ? "" : "s"} at a Kiosk</p>
<p><strong>Rarity:</strong> ${r.label} · <strong>Type:</strong> Consumable — Prosperity Patch (Boost) · <strong>Effect:</strong> ${boostText(family, value)} · <strong>Duration:</strong> ${BOOST_HOURS()} in-dungeon hours</p>
<p><strong>[Anytime]</strong> <em>Use any time outside combat, or on your turn in combat.</em></p>
<p>Use this patch to add ${value} to your ${fam.label} for ${BOOST_HOURS()} in-dungeon hours, counted from when you use it.${extra}</p>
<p>Boosts don't stack with the same kind: a stronger ${fam.name} replaces a weaker one, using the same one again restarts the timer, and a weaker one can't be used while a stronger one is running. Different kinds work together.</p>
<blockquote><em>${quip}</em></blockquote><hr>
<p><em>Sew it onto your Cloak of Prosperity before you can use it. Using a patch costs no Action: one per round in combat, one per Check. It burns off when used and frees its space. Ripping it off early destroys it.</em></p>`;
}

/** GM: create or update every boost patch and add them to the Prosperity Patch tables. Safe to run again.
 *  Keeps edits on each patch's Effects tab; pass { resetEffects: true } to rebuild them from BOOST_CONFIG. */
async function generateBoostPatches({ resetEffects = false } = {}) {
  if (!game.user.isGM) return ui.notifications.warn("Only a GM can generate boost patches.");
  const art = await findBoostArt();
  const folders = game.folders.filter((f) => f.type === "Item" && f.folder?.name === "Prosperity Patches");
  const existing = new Map(game.items.filter((i) => boostOf(i)).map((i) => [`${boostOf(i).family}|${boostOf(i).rarity}`, i]));
  const toCreate = [], toUpdate = [];
  for (const rarity of BOOST_RARITY_ORDER) {
    const r = BOOST_CONFIG.rarities[rarity];
    const folder = folders.find((f) => f.name.toLowerCase().includes(r.label.toLowerCase()))?.id ?? null;
    const size = SIZE_BY_RARITY[rarity];
    for (const [family, fam] of Object.entries(BOOST_CONFIG.families)) {
      const key = `${family}|${rarity}`;
      const item = existing.get(key);
      const img = art[key] ?? (item && !item.img.startsWith("icons/") ? item.img : fam.icon);
      const data = {
        name: boostItemName(family, rarity), img,
        system: { rarity, consumableType: "other", tags: ["Prosperity Patch", r.label, `Size ${size}`, "Boost"], description: boostDescription(family, rarity) },
        flags: { world: { prosperity: { patch: true, rarity: r.label, cost: r.cost, size, timing: "Anytime", permanent: false, source: "boost", boost: { family, rarity } } } },
      };
      if (item) toUpdate.push({ _id: item.id, ...data });
      else toCreate.push({ ...data, type: "consumable", folder });
    }
  }
  const created = toCreate.length ? await Item.createDocuments(toCreate) : [];
  if (toUpdate.length) await Item.updateDocuments(toUpdate);
  // Each patch carries its bonus on its Effects tab (not applied while carried; applied when used).
  let effects = 0;
  for (const item of game.items.filter((i) => boostOf(i))) {
    const { family, rarity } = boostOf(item);
    const want = boostEffectData(family, rarity, item.img);
    for (const e of item.effects) if (e.img !== item.img && (!e.img || e.img.startsWith("icons/") || art[`${family}|${rarity}`])) await e.update({ img: item.img });
    const have = item.effects.contents;
    const keep = have.find((e) => !e.transfer && e.getFlag(SCOPE, "boost"));
    const extra = have.filter((e) => e !== keep).map((e) => e.id);
    // Edits made on the Effects tab are kept unless resetEffects is asked for.
    if (keep && !resetEffects) continue;
    if (extra.length) await item.deleteEmbeddedDocuments("ActiveEffect", extra);
    if (keep) await keep.update(want);
    else await item.createEmbeddedDocuments("ActiveEffect", [want]);
    effects++;
  }
  let added = 0;
  const all = game.items.filter((i) => boostOf(i));
  for (const rarity of BOOST_RARITY_ORDER) {
    const label = BOOST_CONFIG.rarities[rarity].label;
    const table = game.tables.find((t) => t.name.startsWith(`Prosperity Patches — ${label}`));
    if (!table) continue;
    const have = new Set(table.results.map((r) => r.documentUuid));
    const add = all.filter((i) => boostOf(i).rarity === rarity && !have.has(i.uuid))
      .map((i) => ({ type: "document", documentUuid: i.uuid, name: i.name, img: i.img, weight: 1, range: [999, 999] }));
    if (add.length) { await table.createEmbeddedDocuments("TableResult", add); added += add.length; }
    const sorted = table.results.contents.sort((a, b) => (a.range[0] || 9999) - (b.range[0] || 9999));
    await table.updateEmbeddedDocuments("TableResult", sorted.map((res, i) => { const it = all.find((x) => x.uuid === res.documentUuid); return { _id: res.id, range: [i + 1, i + 1], weight: 1, img: it?.img ?? res.img, name: it?.name ?? res.name }; }));
    await table.update({ formula: `1d${sorted.length}` });
  }
  const summary = { created: created.length, updated: toUpdate.length, effects, tableResultsAdded: added, art: Object.keys(art).length };
  ui.notifications.info(`Boost patches: ${summary.created} created, ${summary.updated} updated, ${summary.tableResultsAdded} added to tables, ${summary.art} with custom art.`);
  return summary;
}

function boostArtManifest() {
  return BOOST_RARITY_ORDER.flatMap((rarity) => Object.values(BOOST_CONFIG.families)
    .map((f) => `${BOOST_CONFIG.artFolder}/${rarity}/${f.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.webp`));
}

function automationFor(item) {
  const boost = boostOf(item);
  if (boost) return boostAutomation(boost);
  const key = item.name.replace(/\s*Patch$/i, "").trim();
  return AUTOMATIONS[key] ?? null;
}

function automationSummary(item) {
  const a = automationFor(item);
  if (!a) return null;
  return a.run ? `⚡ Auto: ${a.auto}` : `✋ ${a.manual}`;
}

/** Run a patch's automation. Returns chat HTML, or CANCEL. */
async function runAutomation(actor, item) {
  const a = automationFor(item);
  if (!a) return "";
  if (!a.run || !game.settings.get(MOD, "automate")) {
    return `<p class="cop-manual"><i class="fa-solid fa-hand"></i> ${esc(a.manual ?? `Apply by hand: ${a.auto}`)}</p>`;
  }
  try {
    const out = await a.run({ actor, item, name: item.name.replace(/\s*Patch$/i, ""), img: item.img });
    if (out === CANCEL) return CANCEL;
    return `<p class="cop-auto"><i class="fa-solid fa-bolt"></i> ${out}</p>`;
  } catch (err) {
    console.error(`${MOD} | automation failed for ${item.name}`, err);
    ui.notifications.error(`${item.name}: the automation failed. Apply it by hand.`);
    return `<p class="cop-manual"><i class="fa-solid fa-triangle-exclamation"></i> Automation failed. Apply by hand: ${esc(a.auto)}</p>`;
  }
}

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

function registerSettings() {
  game.settings.register(MOD, "hidePatches", {
    name: "Hide Cloak patches from the inventory list",
    hint: "Patches in the Pocket or sewn onto the equipped Cloak are only shown in the Cloak window.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => game.actors.forEach((a) => a.sheet?.rendered && a.sheet.render()),
  });
  game.settings.register(MOD, "migrated", { scope: "world", config: false, type: Boolean, default: false });
  game.settings.register(MOD, "migratedEquipment", { scope: "world", config: false, type: Boolean, default: false });
  game.settings.register(MOD, "customBoxName", {
    name: "Name for Custom loot boxes",
    hint: "CrawlSpace's Custom box kind rolls Prosperity Patches in this campaign. Boxes of that kind are named with this instead of \"Custom\" (e.g. Bronze Prosperity Patch Box). Leave blank to keep \"Custom\".",
    scope: "world", config: true, type: String, default: "Prosperity Patch",
    onChange: () => renameExistingPatchBoxes(),
  });
  game.settings.register(MOD, "autoPocket", {
    name: "Put new patches in the Cloak's Pocket",
    hint: "When a crawler with a Cloak of Prosperity gets a patch (from a loot box or any other way), it goes straight into the Cloak's Pocket instead of the inventory.",
    scope: "world", config: true, type: Boolean, default: true,
  });
  game.settings.register(MOD, "automate", {
    name: "Automate patches when used",
    hint: "Patches with automation heal, add buffs, change gold, Mana, AI Favor, Stats or Skills, and upgrade or grant loot boxes when used. Patches that need a GM ruling post a reminder instead.",
    scope: "world", config: true, type: Boolean, default: true,
  });
  game.settings.register(MOD, "minutesPerSize", {
    name: "Sewing time (minutes per point of size)",
    scope: "world", config: true, type: Number, default: 10,
  });
  for (const z of ZONE_DEFS) {
    game.settings.register(MOD, `cap.${z.id}`, {
      name: `Space: ${z.label}`,
      scope: "world", config: true, type: Number, default: z.cap,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Custom loot boxes are Prosperity Patch boxes                        */
/* ------------------------------------------------------------------ */

function patchBoxName(name) {
  const label = String(game.settings.get(MOD, "customBoxName") || "").trim();
  if (!label || !/\bCustom\b/.test(name ?? "")) return null;
  return name.replace(/\bCustom\b/, label);
}

async function renameExistingPatchBoxes() {
  if (!game.user.isGM) return;
  const isCustomBox = (i) => i.type === "lootBox" && i.system?.boxType === "Custom" && patchBoxName(i.name);
  for (const i of game.items.filter(isCustomBox)) await i.update({ name: patchBoxName(i.name) });
  for (const a of game.actors) {
    const boxes = a.items.filter(isCustomBox);
    if (boxes.length) await a.updateEmbeddedDocuments("Item", boxes.map((b) => ({ _id: b.id, name: patchBoxName(b.name) })));
  }
}

function rerenderFor(actor) {
  if (!actor) return;
  foundry.applications.instances.get(`cop-cloak-${actor.id}`)?.render();
  foundry.applications.instances.get(`crawl-doll-Actor-${actor.id}`)?.render();
}

function registerHooks() {
  registerExpiry();
  registerBoostHooks();
  Hooks.on("renderActorSheetV2", decorateCrawlerSheet);
  Hooks.on("renderApplicationV2", (app, el) => decoratePaperDoll(app, el));

  Hooks.on("getHeaderControlsDocumentSheetV2", (app, controls) => {
    if (app.document?.documentName !== "Item" || !game.user.isGM) return;
    controls.push({
      icon: "fa-solid fa-vest-patches", label: "Prosperity: Cloak or Patch", action: "copConfigure",
      onClick: () => configureItem(app.document),
    });
  });

  Hooks.on("renderItemDirectory", (app, html) => {
    if (!game.user.isGM) return;
    const root = html instanceof HTMLElement ? html : html?.[0];
    const actions = root?.querySelector(".header-actions");
    if (!actions || actions.querySelector(".cop-create")) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cop-create";
    b.innerHTML = `<i class="fa-solid fa-vest-patches"></i> Cloak of Prosperity`;
    b.addEventListener("click", createCloakTemplate);
    actions.appendChild(b);
  });

  // Equipping a Cloak from the inventory or any doll slot sends it to the Cloak slot only.
  Hooks.on("preUpdateItem", (item, changes, options, userId) => {
    if (!isCloak(item) || options.copInternal || userId !== game.user.id) return;
    const actor = item.parent;
    const equipped = foundry.utils.getProperty(changes, "system.equipped");
    if (equipped === true) {
      if (actor) setTimeout(() => equip(actor, item), 0);
      return false;
    }
    if (equipped === false && actor && equippedCloak(actor)?.id === item.id) {
      setTimeout(() => actor.unsetFlag(SCOPE, "cloakId"), 0);
    }
    if (foundry.utils.hasProperty(changes, "system.slot")) foundry.utils.setProperty(changes, "system.slot", "accessory");
  });

  // Name Custom loot boxes as Prosperity Patch boxes when they're created
  Hooks.on("preCreateItem", (item) => {
    if (item.type !== "lootBox" || item.system?.boxType !== "Custom") return;
    const name = patchBoxName(item.name);
    if (name) item.updateSource({ name });
  });

  // New patches (from a loot box, a trade or a drop on the sheet) go straight into the Cloak's Pocket.
  Hooks.on("createItem", (item, options, userId) => {
    if (userId !== game.user.id || !game.settings.get(MOD, "autoPocket")) return;
    const actor = item.parent;
    if (actor?.documentName !== "Actor" || actor.type !== "crawler" || !isPatch(item) || locationOf(item)) return;
    const cloak = equippedCloak(actor) ?? actor.items.find(isCloak);
    if (!cloak) return;
    item.setFlag(SCOPE, "loc", { cloak: cloak.id, where: "pocket", used: false })
      .then(() => ui.notifications.info(`${item.name} went into ${actor.name}'s Cloak pocket.`));
  });

  const itemChanged = (item) => { if (item.parent?.documentName === "Actor") rerenderFor(item.parent); };
  Hooks.on("createItem", itemChanged);
  Hooks.on("updateItem", itemChanged);
  Hooks.on("deleteItem", (item) => {
    itemChanged(item);
    const actor = item.parent;
    if (actor?.getFlag?.(SCOPE, "cloakId") === item.id && actor.isOwner) actor.unsetFlag(SCOPE, "cloakId");
  });
  Hooks.on("updateActor", (actor, changes) => {
    if (foundry.utils.hasProperty(changes, `flags.${SCOPE}`)) {
      rerenderFor(actor);
      if (actor.sheet?.rendered) actor.sheet.render();
    }
  });
}

function init() {
  registerSettings();
  registerHooks();
  const api = { CloakWindow, open: (actor) => CloakWindow.open(actor), equip, unequip, sew, toPocket, usePatch, ripOff, configureItem, createCloakTemplate, equippedCloak, patchData, isCloak, isPatch,
    BOOST_CONFIG, generateBoostPatches, sweepBoosts, boostArtManifest, applyBoost };
  const mod = game.modules.get(MOD);
  if (mod) mod.api = api;
  globalThis.CloakOfProsperity = api;
}

/** CrawlSpace's Use (inventory, hotbar, hotlist) would apply a patch's Effect without the Cloak or the stacking rules. */
function guardPatchUse() {
  const proto = CONFIG.Item.documentClass.prototype;
  const orig = proto.use;
  if (typeof orig !== "function" || orig.copGuard) return;
  const guarded = async function (...args) {
    if (this.type === "consumable" && isPatch(this)) {
      ui.notifications.warn(`${this.name} is a Prosperity Patch. Sew it onto your Cloak of Prosperity and use it from the Cloak window.`);
      return null;
    }
    return orig.apply(this, args);
  };
  guarded.copGuard = true;
  proto.use = guarded;
}

async function ready() {
  guardPatchUse();
  registerSocket();
  await migrateWorld();
  await migrateToEquipment();
  await renameExistingPatchBoxes();
  await sweepBoosts();
}

if (globalThis.game?.ready) { init(); ready(); }
else { Hooks.once("init", init); Hooks.once("ready", ready); }
