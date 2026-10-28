-- Apply explicitly to the private management database, never the account database.
BEGIN;
CREATE TABLE IF NOT EXISTS manage_model_endpoints (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, base_url TEXT NOT NULL,
  upstream_model TEXT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT false, secret TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS manage_model_usage (
  id UUID PRIMARY KEY, model TEXT NOT NULL REFERENCES manage_model_endpoints(id), client TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','completed','failed')),
  input_tokens BIGINT CHECK(input_tokens>=0), output_tokens BIGINT CHECK(output_tokens>=0), total_tokens BIGINT CHECK(total_tokens>=0),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(), finished_at TIMESTAMPTZ,
  CHECK ((input_tokens IS NULL AND output_tokens IS NULL AND total_tokens IS NULL) OR
    (input_tokens IS NOT NULL AND output_tokens IS NOT NULL AND total_tokens IS NOT NULL AND total_tokens=input_tokens+output_tokens))
);
CREATE INDEX IF NOT EXISTS manage_model_usage_time ON manage_model_usage(started_at,model,client);
COMMIT;
