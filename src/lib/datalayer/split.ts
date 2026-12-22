// side by side (0.20.0): where the stage splits and what each map pads. static (the shell's padding effect reads it), and
// pure, so the rule is tested without a map

/** a map's standing padding, as `MapHandle.setPadding` takes it */
export interface Pad {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * the open part of the stage (what the panel leaves, `pad` being the shell's live padding for the whole stage) cut in
 * half: the Atlas's map runs from the stage's left edge to `split` and pads only the chrome on its side, the data
 * layer's map from `split` to the right edge likewise, so each map's centre sits in the middle of its own open half and
 * the two show the same place
 */
export function splitStage(pad: Pad, width: number): { split: number; main: Pad; side: Pad } {
  const split = Math.round(pad.left + Math.max(0, width - pad.left - pad.right) / 2);
  return { split, main: { ...pad, right: 0 }, side: { ...pad, left: 0 } };
}
