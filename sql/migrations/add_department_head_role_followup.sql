-- Step 2 migration:
-- Run this only after add_department_head_role_migration.sql is executed and committed.

INSERT INTO permissions (role, can_create, can_read, can_update, can_delete)
VALUES ('Department Head', TRUE, TRUE, TRUE, FALSE)
ON CONFLICT (role) DO NOTHING;

ALTER TABLE users
DROP CONSTRAINT IF EXISTS users_department_required_for_role;

-- Add as NOT VALID so existing bad rows do not block migration.
-- New/updated rows will still be checked.
ALTER TABLE users
ADD CONSTRAINT users_department_required_for_role
CHECK (
    (
        role IN ('Department Staff', 'Department Head')
        AND department IS NOT NULL
        AND btrim(department) <> ''
    )
    OR role NOT IN ('Department Staff', 'Department Head')
) NOT VALID;

-- After you clean old violating rows, run this separately:
-- ALTER TABLE users VALIDATE CONSTRAINT users_department_required_for_role;
