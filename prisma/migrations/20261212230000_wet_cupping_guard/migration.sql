-- Part 14 (security audit, finding F-01): a stronger wet cupping / hijama
-- CHECK constraint. The first one only dropped spaces, hyphens and
-- underscores, so "Wet.Cupping", "Cupping (wet)" or a Cyrillic look-alike
-- letter got through. This one, on the name and the slug separately:
--   1. lowercases and maps common Cyrillic/Greek look-alikes and digits used
--      as letters to Latin, then keeps only a-z, and looks for "wet" shortly
--      before "cup", "cup" shortly before "wet", or hijama spellings;
--   2. looks for hijama written in Arabic/Urdu or Devanagari script.
-- The primary check stays in code (src/server/services/serviceGuard.ts).
CREATE OR REPLACE FUNCTION somatrix_is_wet_cupping(t text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT
    regexp_replace(
      translate(
        lower(t),
        'авеёіїјкмнорстухѕһԁԝαβεηικμνορτυωχáàâäãåéèêëíìîïóòôöõúùûüýÿ013457@$!',
        'abeeiijkmhopctyxshdwabenikuvoptuwxaaaaaaeeeeiiiiooooouuuuyyoieastasi'
      ),
      '[^a-z]', '', 'g'
    ) ~ '(wet[a-z]{0,10}cup|cup[a-z]{0,12}wet|hi[jy]{1,2}a{1,2}m+a)'
    OR replace(t, U&'\093C', '') ~ '(حجام|हिजाम)';
$$;

ALTER TABLE "Service" DROP CONSTRAINT "Service_not_wet_cupping";
ALTER TABLE "Service" ADD CONSTRAINT "Service_not_wet_cupping" CHECK (
  NOT somatrix_is_wet_cupping("name") AND NOT somatrix_is_wet_cupping("slug")
);
