// the data layer's one lazy entry (0.20.0; the environmental layer in the words since 0.21.0): the shell imports this
// module when the link names a layer (`layer=`) or the Layers tool opens, so the store, the section, the stage, the one
// legend (0.21.0), the value popup and their rules never reach the first load. the slice's
// engine (gridSource.ts), the URL readers (urlLayer.ts) and Copernicus Marine's rules (`@oceanmetrics/map/cmems`) are
// chunks of their own below it.
export { createDataLayer, type DataLayer } from "./store.svelte";
export { default as DataLayerSection } from "./DataLayerSection.svelte";
export { default as DataLayerStage } from "./DataLayerStage.svelte";
export { default as LegendPanel } from "./LegendPanel.svelte";
