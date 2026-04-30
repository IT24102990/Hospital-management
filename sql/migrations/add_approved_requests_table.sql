-- Migration: Create approved_requests table for storing approved request history
CREATE TABLE IF NOT EXISTS approved_requests (
    request_id VARCHAR(32) PRIMARY KEY, -- this is the id, no other id
    status VARCHAR(32) NOT NULL,
    department VARCHAR(128),
    requester VARCHAR(255), -- name of requester
    item_name VARCHAR(255),
    type VARCHAR(128),
    quantity INTEGER,
    need_date DATE,
    created_date TIMESTAMP,
    approved_by VARCHAR(255), -- name of admin/store manager
    approved_date TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_approved_requests_status ON approved_requests(status);
CREATE INDEX IF NOT EXISTS idx_approved_requests_approved_by ON approved_requests(approved_by);
