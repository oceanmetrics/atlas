// Old field names stay readable for two releases (docs/atlas-hints.md, "Old names"): a reader that falls back
// to one says so ONCE per name in the console, naming what to write instead. Never an error and never shown to
// the viewer: a catalog published before the rename renders exactly as it did.
//
// Pure apart from the log, which is injected in tests.

/** old field name -> what replaces it and the last release line that still reads it. */
export const DEPRECATED_FIELDS: Readonly<Record<string, { replacement: string; until: string }>> = {
  "atlas:key_column": { replacement: "sdm:spatial_key.column", until: "0.10" },
};

const noted = new Set<string>();

/** note (once per name) that `oldName` was read; returns true when this call logged. */
export function noteDeprecated(
  oldName: string,
  log: (message: string) => void = (m) => console.warn(m),
): boolean {
  if (noted.has(oldName)) return false;
  noted.add(oldName);
  const d = DEPRECATED_FIELDS[oldName];
  log(
    d
      ? `[atlas] "${oldName}" is deprecated: write "${d.replacement}" (still read until atlas ${d.until}).`
      : `[atlas] "${oldName}" is deprecated.`,
  );
  return true;
}

/** forget what was noted (tests). */
export function resetDeprecationNotes(): void {
  noted.clear();
}
