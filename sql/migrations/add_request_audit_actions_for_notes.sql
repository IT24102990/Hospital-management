-- Migration: allow new request audit actions used by resubmission notes

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'audit_request_action_check'
    ) THEN
        ALTER TABLE audit_request
            DROP CONSTRAINT audit_request_action_check;
    END IF;
END $$;

ALTER TABLE audit_request
    ADD CONSTRAINT audit_request_action_check
    CHECK (
        action IN (
            'create_request',
            'update_request',
            'delete_request',
            'approve_request',
            'reject_request',
            'resubmit_request',
            'resubmit_reason',
            'request_note'
        )
    );
