// the data layer's recorder (0.20.0, src/lib/datalayer/recorder.ts): what a slot of @oceanmetrics/map adds is kept for
// the one composed style; a grid's GeoJSON becomes a short omslice:// url; events go to the live maps attached
import { describe, expect, it, vi } from "vitest";

// the protocol's handler, as the recorder registers it (once, on the first slice)
const wired = vi.hoisted(() => ({
  handlers: [] as ((p: { url: string }) => Promise<{ data: unknown }>)[],
}));
vi.mock("maplibre-gl", () => ({
  addProtocol: (_name: string, fn: (p: { url: string }) => Promise<{ data: unknown }>) =>
    wired.handlers.push(fn),
}));
const { createRecorder, SLICE_PROTOCOL } = await import("../../src/lib/datalayer/recorder");

const FC = { type: "FeatureCollection", features: [] };

describe("createRecorder", () => {
  it("a GeoJSON source's data is kept behind the protocol, and setData gives it a new url", () => {
    const onchange = vi.fn();
    const r = createRecorder(onchange);
    r.addSource("slot:grid", { type: "geojson", data: FC } as never);
    const first = (r.sources["slot:grid"] as { data: string }).data;
    expect(first).toMatch(new RegExp(`^${SLICE_PROTOCOL}://\\d+$`));
    expect(wired.handlers).toHaveLength(1);
    r.getSource("slot:grid")!.setData(FC);
    const second = (r.sources["slot:grid"] as { data: string }).data;
    expect(second).not.toBe(first);
    expect(onchange).toHaveBeenCalledTimes(2);
  });
  it("the protocol serves the newest slices and refuses one long gone", async () => {
    const r = createRecorder(() => {});
    r.addSource("g", { type: "geojson", data: { n: 0 } } as never);
    const handler = wired.handlers[0];
    const urls: string[] = [];
    for (let i = 1; i <= 5; i++) {
      r.getSource("g")!.setData({ n: i });
      urls.push((r.sources.g as { data: string }).data);
    }
    expect((await handler({ url: urls[4] })).data).toEqual({ n: 5 });
    await expect(handler({ url: `${SLICE_PROTOCOL}://0` })).rejects.toThrow(/no such slice/);
  });
  it("layers in order (before honoured), paint changes, removal", () => {
    const r = createRecorder(() => {});
    r.addSource("s", { type: "raster", tiles: ["a"] } as never);
    r.addLayer({ id: "b", type: "raster", source: "s" } as never);
    r.addLayer({ id: "a", type: "raster", source: "s" } as never, "b");
    expect(r.layers.map((l) => l.id)).toEqual(["a", "b"]);
    r.setPaintProperty("b", "raster-opacity", 0.5);
    expect(
      (r.getLayer("b") as unknown as { paint: Record<string, number> }).paint["raster-opacity"],
    ).toBe(0.5);
    r.setPaintProperty("b", "raster-opacity", undefined);
    expect((r.getLayer("b") as unknown as { paint: Record<string, number> }).paint).toEqual({});
    r.getSource("s")!.setTiles(["c"]);
    expect((r.sources.s as { tiles: string[] }).tiles).toEqual(["c"]);
    r.removeLayer("a");
    r.removeSource("s");
    expect(r.layers.map((l) => l.id)).toEqual(["b"]);
    expect(r.sources).toEqual({});
  });
  it("events go to every attached map, earlier listeners included, and leave on detach", () => {
    const r = createRecorder(() => {});
    const fn = () => {};
    r.on("error", fn);
    const m = { on: vi.fn(), off: vi.fn() };
    r.attach(m);
    expect(m.on).toHaveBeenCalledWith("error", fn);
    r.attach(m);
    expect(m.on).toHaveBeenCalledTimes(1);
    r.detach(m);
    expect(m.off).toHaveBeenCalledWith("error", fn);
    r.off("error", fn);
    expect(m.off).toHaveBeenCalledTimes(1);
  });
});
