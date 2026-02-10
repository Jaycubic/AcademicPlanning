-- SQL script to create the yjs_documents table manually in PostgreSQL
-- This corresponds to the Sequelize model in models/YjsDocument.js

-- 1. Ensure the 'app' schema exists
CREATE SCHEMA IF NOT EXISTS app;

-- 2. Create the yjs_documents table
CREATE TABLE IF NOT EXISTS app.yjs_documents (
    name VARCHAR(255) PRIMARY KEY,
    "update" BYTEA NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. (Optional) Comment on the table for clarity
COMMENT ON TABLE app.yjs_documents IS 'Stores binary CRDT updates for collaborative Yjs sessions.';
