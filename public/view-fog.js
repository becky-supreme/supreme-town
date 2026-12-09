// How far the fog reaches. The camera sits `distance` away from the player, so a
// fog that ends sooner than that paints the whole town the background colour.
// That is what made zooming out downstairs a blank dark screen.
export function viewFog({ distance = 31, underground = false, retro = false } = {}) {
  const d = Number.isFinite(distance) && distance > 0 ? distance : 31;
  if (retro && !underground) return { near: 1e5, far: 1e6 };
  const far = Math.max(underground ? 110 : 190, d * 2.4 + 36);
  const near = Math.min(underground ? 42 : 80, far * (underground ? 0.22 : 0.36));
  return { near, far };
}
