// places/limits.ts -- the Places list's cap, in a module of its own so the URL parse (`?place=`, `lib/gazetteer/placeLink.ts`)
// can read it without the list's model (`./model.ts`, which brings the g1 codec, stays off the first load).

/**
 * The most places the list holds (and summarises): 50, raised from 20 in 0.13.0 so a whole series fits, the 18
 * national marine sanctuaries with room to spare. Each is one statistics request for a raster layer.
 */
export const MAX_PLACES = 50;
