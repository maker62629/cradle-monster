/** Request helpers shared by routes. */
export const body = async (c) => {
  try {
    return (await c.req.json()) || {};
  } catch {
    return {};
  }
};
export const q = (c, k) => c.req.query(k);
export const num = (v) => Number(v);
