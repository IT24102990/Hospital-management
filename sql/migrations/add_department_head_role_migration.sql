-- Step 1 migration only:
-- Add enum value first and run this file by itself.
-- Then run add_department_head_role_followup.sql.

ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'Department Head';
