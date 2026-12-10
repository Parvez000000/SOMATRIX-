/**
 * Shared settings for the end-to-end tests: the throwaway database they use,
 * derived from TEST_ADMIN_DATABASE_URL (a superuser on a throwaway server).
 */
export const E2E_DB = "somatrix_e2e";

export function e2eUrls(adminUrl) {
  const base = new URL(adminUrl);
  base.pathname = `/${E2E_DB}`;
  const withRole = (role) => {
    const u = new URL(base);
    u.searchParams.set("options", `-c role=${role}`);
    return u.toString();
  };
  return {
    base: base.toString(),
    app: withRole("somatrix_app"),
    migrator: withRole("somatrix_migrator"),
  };
}
