// what the one legend and the value popup keep while the page is open (0.21.0): the phone's tab chosen last (the
// legend's and the popup's are one choice), the legend's folded sections, and whether the window is a phone's (the
// shell's one breakpoint, `viewportBucket`: under 900 px). nothing of it goes into the link or into storage.
import { viewportBucket } from "../lib/ui/panelGeometry";
import type { Part } from "../lib/datalayer/together";

export const ui = $state<{ tab: Part; folded: Record<Part, boolean>; phone: boolean }>({
  tab: "atlas",
  folded: { atlas: false, env: false },
  phone: typeof window !== "undefined" && viewportBucket(window.innerWidth) === "phone",
});

if (typeof window !== "undefined")
  window.addEventListener("resize", () => {
    const phone = viewportBucket(window.innerWidth) === "phone";
    if (phone !== ui.phone) ui.phone = phone;
  });
