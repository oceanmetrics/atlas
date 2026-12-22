// the environmental layer's row of the Layers panel (0.22.0): the shell hands LayersPanel.svelte what the row shows
// through a Svelte context under this key (`EnvRowContext`, LayersPanel.svelte), so no lens passes it on. its settings
// are the data layer's lazy chunk (src/datalayer/); the row's checkbox, opacity and order are the stack's (`data-env`).
export const ENV_ROW = "om:env-row";
