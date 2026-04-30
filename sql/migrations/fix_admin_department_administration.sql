-- Ensure Admin users always have the standardized Administration department.
UPDATE users
SET department = 'Administration'
WHERE lower(coalesce(role::text, '')) = 'admin'
  AND (
    department IS NULL
    OR btrim(department) = ''
    OR lower(btrim(department)) = 'administation'
    OR lower(btrim(department)) = 'administration'
  );
