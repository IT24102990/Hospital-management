-- Permission flag to control who can add/update expiry dates for received items.

ALTER TABLE IF EXISTS permissions
    ADD COLUMN IF NOT EXISTS can_manage_item_expiry BOOLEAN NOT NULL DEFAULT FALSE;
