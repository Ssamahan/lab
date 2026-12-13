/* ============================================================================
   LAB SYSTEMS · DEPLOYMENT COORDINATES
   ----------------------------------------------------------------------------
   These are NOT secrets. A Supabase publishable key identifies the project; row-level
   security decides what it may touch. Register traffic in this build goes through the
   authenticated same-origin BFF. Anonymous visitor reads are retired; the browser must
   not use this key to fetch the register directly.
   ========================================================================== */
window.LS_SHARED = {
  endpoint: 'https://lkjwztvhmzhasclmlocx.supabase.co',
  /* Same-origin login and register proxy. The browser never receives Auth email or tokens. */
  authEndpoint: 'https://lab.smhnklvn.workers.dev/api/lab-auth',
  /* Read this key from the project, never re-typed from a screenshot: a publishable
     key is base62 and two characters that look alike (O and 0, p and P, Z and z) are
     enough for Supabase to answer 401 "Invalid API key" to every read and every write.
     That is what this line was wrong about until v6.9.106 — the register, the visitor
     copy and every sync on every device were all refused, silently, for a week. */
  key: 'sb_publishable_6OQVktnGsJo_RPpZfGtITQ_pt3NCdgJ',
  /* A visitor never pushes, so this is the only mode it may use. */
  mode: 'pull',
  label: 'Ruli DH · shared register',

  /* The laboratory's own devices use the same project, and they do not have to be set
     up one by one: a phone that has never seen this console still has to reach the
     live register, or the register is only as good as the one browser it lives in.
     These are the deployment's coordinates, used whenever a device has none of its
     own — Settings → Cloud sync still overrides them, per device. */
  device: {
    mode: 'push-pull',
    live: true,
    pollMs: 2500,
    pushMs: 700
  }
};
