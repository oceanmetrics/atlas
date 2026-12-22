// the environmental layer's value in the click popup (0.21.0, Ben: "can the value of the data layer show in the pop up
// too?"). one section of the popup the click opened, never a second popup beside it:
// - a click asks the layer for its value there (store.ts `valueAt`: an ERDDAP grid's cell of the slice drawn, or
//   Copernicus Marine's value at the month and depth drawn), in `@oceanmetrics/map/layers`' words (together.ts);
// - the section joins the Atlas's own popup of that click (any lens's: a popup of `createPopup()` with its close
//   button, so a hover popup is never one), also when that popup opens later (a species value is read first) or is
//   written again (its lens sets its HTML anew): a MutationObserver keeps the section in it;
// - a click that opens no Atlas popup opens one with the environmental value alone, when there is a value (a click
//   outside the slice or while the view is held says so inside an Atlas popup, and opens nothing on its own);
// - on a phone (under 900 px) a popup holding both values has the legend's small tabs, the same choice (ui.svelte.ts);
// - the popup is kept clear of the legend panel (on a phone the sheet and the Legend chip): the map pans, and a popup
//   with no room is drawn above the legend panel (`clearShift`, `OVER_COVERS`).
// the swipe and side by side change nothing here: the click is the Atlas map's wherever it falls (side by side's
// second map hands its clicks to the Atlas's map, DataLayerStage.svelte), so both values show on either side.
import type { LngLat, Map as MapLibreMap, Popup } from "maplibre-gl";
import type { CmemsSlot } from "@oceanmetrics/map/cmems";
import { createPopup, openPopups } from "../lib/map/popup";
import { tabsKeyTarget } from "../lib/ui/tabsKeys";
import {
  ATLAS_LAYER,
  clearShift,
  ENV_LAYER,
  isClickPopup,
  OVER_COVERS,
  OWN_POPUP,
  partsInOrder,
  tabLabel,
  valuePlace,
  type Box,
  type Part,
} from "../lib/datalayer/together";
import type { DataLayer } from "./store.svelte";
import { ui } from "./ui.svelte";

/** what a Copernicus Marine value says while its server is asked (the places site's words) */
export const ASKING = "Asking Copernicus Marine for the value here…";

const hostOf = (n: Node): n is HTMLElement => n instanceof HTMLElement && isClickPopup(n);

/** the section's heading, the layer's name, then its lines, the first (the value) strong */
export function fillSection(el: HTMLElement, name: string | null, lines: readonly string[]): void {
  const head = document.createElement("div");
  head.className = "dl-pop-head";
  head.textContent = name ? `${ENV_LAYER} · ${name}` : ENV_LAYER;
  el.replaceChildren(
    head,
    ...lines.map((t, i) => {
      const x = document.createElement(i ? "span" : "strong");
      x.textContent = t;
      return x;
    }),
  );
}

interface Click {
  at: LngLat;
  section: HTMLElement;
  /** the value came back, and whether there is one */
  known: boolean;
  has: boolean;
  host: HTMLElement | null;
  own: Popup | null;
  watch: MutationObserver | null;
}

/** the value popup on the Atlas's map: returns its removal */
export function installValuePopup(map: MapLibreMap, store: DataLayer): () => void {
  const box = map.getContainer();
  let cur: Click | null = null;

  const clear = () => {
    cur?.watch?.disconnect();
    cur?.own?.remove();
    cur?.section.remove();
    cur = null;
  };

  /** the phone's tabs over the two values: the lens's own nodes in one panel, the section the other */
  function tabbed(content: HTMLElement, c: Click, close: Element | null) {
    let wrap = content.querySelector<HTMLElement>(":scope > .dl-pop-atlas");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "dl-pop-atlas";
      wrap.id = "dl-pop-part-atlas";
      wrap.setAttribute("role", "tabpanel");
      wrap.setAttribute("aria-labelledby", "dl-pop-tab-atlas");
    }
    for (const n of [...content.childNodes])
      if (
        n !== close &&
        n !== wrap &&
        n !== c.section &&
        !(n as Element).classList?.contains("dl-pop-tabs")
      )
        wrap.append(n);
    content.querySelector(":scope > .dl-pop-tabs")?.remove();
    c.section.id = "dl-pop-part-env";
    c.section.setAttribute("role", "tabpanel");
    c.section.setAttribute("aria-labelledby", "dl-pop-tab-env");
    const parts = partsInOrder(store.fragment?.position === "over");
    const bar = document.createElement("div");
    bar.className = "dl-pop-tabs";
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "Values in this popup");
    const tabs = parts.map((p) => {
      const shown = p === "atlas" ? (store.atlasName() ?? ATLAS_LAYER) : (store.name ?? ENV_LAYER);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dl-pop-tab";
      b.id = `dl-pop-tab-${p}`;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-controls", `dl-pop-part-${p}`);
      b.setAttribute("aria-label", tabLabel(p, shown));
      b.textContent = shown;
      return b;
    });
    const show = (tab: Part, moved = true) => {
      ui.tab = tab;
      tabs.forEach((b, i) => {
        b.setAttribute("aria-selected", String(parts[i] === tab));
        b.tabIndex = parts[i] === tab ? 0 : -1;
      });
      wrap.hidden = tab !== "atlas";
      c.section.hidden = tab !== "env";
      if (moved) replace(c);
    };
    tabs.forEach((b, i) => {
      b.onclick = () => show(parts[i]);
      b.onkeydown = (e) => {
        const j = tabsKeyTarget(i, parts.length, e.key);
        if (j === null) return;
        e.preventDefault();
        show(parts[j]);
        tabs[j].focus();
      };
    });
    bar.append(...tabs);
    content.append(bar, wrap, c.section);
    if (close) content.append(close);
    show(ui.tab, false);
  }

  /** the section in the Atlas popup's content: after the lens's own words (on a phone, under the tabs) */
  function arrange(content: HTMLElement, c: Click) {
    c.watch?.disconnect();
    const close = content.querySelector(":scope > .maplibregl-popup-close-button");
    if (ui.phone) tabbed(content, c, close);
    else if (c.section.parentNode !== content || c.section.nextSibling !== close)
      content.insertBefore(c.section, close);
    c.watch?.observe(content, { childList: true });
    replace(c);
  }

  /** the Atlas popup placed again for its new size (MapLibre chose its side for the size it opened at) */
  function replace(c: Click) {
    const p = c.host && openPopups.get(c.host);
    if (p) p.setLngLat(p.getLngLat());
    if (c.host) inView(c.host);
  }

  /** the popup kept clear of what floats over the map (`clearShift`): on a wide screen the one legend panel, on a
   * phone the sheet and the Legend chip. The map pans by the move; a popup with no room goes above the legend panel on
   * a wide screen (`OVER_COVERS`) and scrolls inside on a phone. Measured from the page, not the map's padding on a
   * phone (an estimate there); on the globe a pan moves a point off the centre by less than the pan, so it is measured
   * again after it */
  function inView(el: HTMLElement, tries = 0) {
    if (!el.isConnected) return;
    const phone = ui.phone;
    const frame = box.getBoundingClientRect();
    const covers = [
      ...document.querySelectorAll(phone ? ".sheet, .legend-chip-region > *" : ".dl-panel"),
    ]
      .map((c) => c.getBoundingClientRect())
      .filter((b) => b.width > 0 && b.height > 0 && b.bottom > frame.top && b.top < frame.bottom);
    const pad: { left?: number; right?: number } = phone ? {} : map.getPadding();
    const free: Box = {
      left: frame.left + (pad.left ?? 0) + 8,
      right: frame.right - (pad.right ?? 0) - 8,
      top: frame.top + 8,
      bottom: frame.bottom - 8,
    };
    if (phone) fitHeight(el, covers, free);
    const move = clearShift(el.getBoundingClientRect(), covers, free, { vertical: phone });
    el.classList.toggle(OVER_COVERS, !phone && !move);
    if (!move || Math.abs(move[0]) + Math.abs(move[1]) <= 1) return;
    map.panBy([-move[0], -move[1]], { duration: 250 });
    if (tries < 5) map.once("moveend", () => inView(el, tries + 1));
  }

  /** on a phone a popup taller than the map left above the sheet and the chip scrolls inside */
  function fitHeight(el: HTMLElement, covers: readonly Box[], free: Box) {
    const content = el.querySelector<HTMLElement>(".maplibregl-popup-content");
    if (!content) return;
    const bottom = Math.min(free.bottom, ...covers.map((b) => b.top - 8));
    content.style.maxHeight = "";
    const room = bottom - free.top - (el.offsetHeight - content.offsetHeight);
    if (content.offsetHeight > room) {
      content.style.maxHeight = `${Math.max(120, room)}px`;
      content.style.overflowY = "auto";
      content.style.boxSizing = "border-box";
    }
  }

  function attach(host: HTMLElement) {
    const c = cur;
    const content = host.querySelector<HTMLElement>(".maplibregl-popup-content");
    if (!c || !content) return;
    c.own?.remove();
    c.own = null;
    c.host = host;
    c.watch?.disconnect();
    // the lens writes its popup again (a value read, a page of species): the section goes back in
    c.watch = new MutationObserver(() => {
      if (cur === c && !c.section.isConnected) arrange(content, c);
    });
    arrange(content, c);
  }

  /** into the Atlas popup of this click when there is one, else a popup of its own once there is a value */
  function place() {
    const c = cur;
    if (!c || (c.host && c.host.isConnected)) return;
    const host = [...box.children].filter(hostOf).pop();
    const to = valuePlace({ host: !!host, known: c.known, has: c.has, own: !!c.own });
    if (to === "join" && host) attach(host);
    else if (to === "own") {
      c.own = createPopup({ className: OWN_POPUP })
        .setLngLat(c.at)
        .setDOMContent(c.section)
        .addTo(map);
      const el = c.own.getElement();
      if (el) inView(el);
    }
  }

  const onClick = (e: { lngLat: LngLat }) => {
    if (store.owned() || !store.slot) return;
    clear();
    const section = document.createElement("section");
    section.className = "dl-pop";
    section.setAttribute("aria-label", ENV_LAYER);
    const c: Click = {
      at: e.lngLat,
      section,
      known: false,
      has: false,
      host: null,
      own: null,
      watch: null,
    };
    cur = c;
    const tiles = !!(store.slot as Partial<CmemsSlot> | null)?.serverDrawn;
    fillSection(section, store.name, tiles ? [ASKING] : []);
    void store.valueAt(e.lngLat.lng, e.lngLat.lat).then((v) => {
      if (cur !== c) return;
      if (!v) return clear();
      c.known = true;
      c.has = v.has;
      fillSection(section, store.name, v.lines);
      if (c.host?.isConnected) replace(c);
      place();
    });
    // the Atlas's own popups of the last click close in this same click: look once they have
    setTimeout(place, 0);
  };
  // an Atlas popup that opens after the click (a species value is read first)
  const opened = new MutationObserver((recs) => {
    if (cur && recs.some((r) => [...r.addedNodes].some(hostOf))) place();
  });
  opened.observe(box, { childList: true });
  map.on("click", onClick);
  return () => {
    map.off("click", onClick);
    opened.disconnect();
    clear();
  };
}
