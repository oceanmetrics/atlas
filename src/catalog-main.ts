// Entry of catalog.html: mounts the catalog page. Its own Vite entry, so none of the map's code
// (MapLibre, the lenses, DuckDB) is on this page's path, and the map entry's size budget is untouched.
// 0.20.0: a lazy chunk of an older build that 404s after a deploy reloads the page once (@oceanmetrics/nav/fresh),
// set up before anything else of the page runs
import { reloadOnStaleChunks } from "@oceanmetrics/nav/fresh";
reloadOnStaleChunks();
import { mount } from "svelte";
import Catalog from "./catalog/Catalog.svelte";
import "./catalog/catalog.css";

const target = document.getElementById("catalog");
if (target) mount(Catalog, { target });
