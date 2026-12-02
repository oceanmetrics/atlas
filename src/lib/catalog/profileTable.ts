// Reading the long table an `atlas:profile` hint names as its `source` (key, dimension, value; one row per cell
// and dimension value): the whole file, once, since it is the collection's small summary table (the demo's is
// 59 kB). hyparquet and its compressors are DYNAMIC imports, as in `values.ts`: this module is safe to import
// statically for its type. Never throws: an unreadable file is `null`, and the profile falls back to the sibling
// Items (`profile.ts`).
export type ProfileTableRows = readonly Record<string, unknown>[];

export type ProfileTableReader = (source: string | ArrayBuffer) => Promise<ProfileTableRows | null>;

/** every row of the Parquet at `source` (an absolute URL read by range, or an in-memory buffer for tests). */
export const readProfileTable: ProfileTableReader = async (source) => {
  try {
    const [{ asyncBufferFromUrl, parquetReadObjects }, { compressors }] = await Promise.all([
      import("hyparquet"),
      import("hyparquet-compressors"),
    ]);
    const file = typeof source === "string" ? await asyncBufferFromUrl({ url: source }) : source;
    return (await parquetReadObjects({ file, compressors })) as Record<string, unknown>[];
  } catch {
    return null;
  }
};
