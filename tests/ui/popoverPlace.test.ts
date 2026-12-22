// where a popover opens (0.22.0, src/lib/ui/popoverPlace.ts, Popover.svelte): below its trigger, above it when the room
// below is too small and there is more room above, its height capped to the room on that side (less the 8 px gap to
// the trigger and the 8 px margin at the edge)
import { describe, expect, it } from "vitest";
import { popoverPlace } from "../../src/lib/ui/popoverPlace";

// a panel from 100 to 900 px
const ROOM = { top: 100, bottom: 900 };
const at = (top: number) => ({ top, bottom: top + 40 });

describe("popoverPlace", () => {
  it("opens upward when the room below is too small and there is more room above (the field at the bottom)", () => {
    // 900 - 860 - 16 = 24 px below, 820 - 100 - 16 = 704 px above
    expect(popoverPlace(at(820), ROOM, 600)).toEqual({ up: true, maxHeight: 704 });
  });
  it("a list that takes all the room it is given opens on the side with more room", () => {
    expect(popoverPlace(at(700), ROOM, Infinity)).toEqual({ up: true, maxHeight: 584 });
    expect(popoverPlace(at(200), ROOM, Infinity)).toEqual({ up: false, maxHeight: 644 });
  });
  it("opens downward when the popover fits below, even with more room above", () => {
    expect(popoverPlace(at(700), ROOM, 120)).toEqual({ up: false, maxHeight: 144 });
  });
  it("opens downward when there is more room below, capped to it", () => {
    expect(popoverPlace(at(400), ROOM, 2000)).toEqual({ up: false, maxHeight: 444 });
  });
  it("never less than 80 px, however little room there is", () => {
    expect(popoverPlace(at(130), { top: 100, bottom: 200 }, 500).maxHeight).toBe(80);
  });
});
