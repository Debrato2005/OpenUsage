-- Raw usage observations, bundled dated unit prices, and separate account amounts
-- for cache normalization and cost breakdowns (OU-CACHE-001, OU-CACHE-002, OU-COST-001, SC-050).
CREATE TABLE usage_observations (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
 source_kind TEXT NOT NULL CHECK(source_kind IN ('scan','evidence')),
 tool TEXT NOT NULL CHECK(length(tool) BETWEEN 1 AND 64),
 model TEXT NOT NULL CHECK(length(model) BETWEEN 1 AND 128),
 local_date TEXT NOT NULL CHECK(length(local_date) = 10),
 channel TEXT CHECK(channel IS NULL OR channel IN ('direct','subscription','bedrock','vertex')),
 scope TEXT NOT NULL CHECK(length(scope) BETWEEN 1 AND 64),
 read_scope TEXT CHECK(read_scope IS NULL OR length(read_scope) BETWEEN 1 AND 64),
 input_raw TEXT CHECK(input_raw IS NULL OR (length(input_raw) BETWEEN 1 AND 39 AND input_raw NOT GLOB '*[^0-9]*')),
 reads_raw TEXT CHECK(reads_raw IS NULL OR (length(reads_raw) BETWEEN 1 AND 39 AND reads_raw NOT GLOB '*[^0-9]*')),
 writes_raw TEXT CHECK(writes_raw IS NULL OR (length(writes_raw) BETWEEN 1 AND 39 AND writes_raw NOT GLOB '*[^0-9]*')),
 output_raw TEXT CHECK(output_raw IS NULL OR (length(output_raw) BETWEEN 1 AND 39 AND output_raw NOT GLOB '*[^0-9]*')),
 reasoning_raw TEXT CHECK(reasoning_raw IS NULL OR (length(reasoning_raw) BETWEEN 1 AND 39 AND reasoning_raw NOT GLOB '*[^0-9]*')),
 total_tokens TEXT NOT NULL CHECK(length(total_tokens) BETWEEN 1 AND 39 AND total_tokens NOT GLOB '*[^0-9]*'),
 input_includes_reads INTEGER CHECK(input_includes_reads IS NULL OR input_includes_reads IN (0,1)),
 input_includes_writes INTEGER CHECK(input_includes_writes IS NULL OR input_includes_writes IN (0,1)),
 output_includes_reasoning INTEGER CHECK(output_includes_reasoning IS NULL OR output_includes_reasoning IN (0,1)),
 scanner_estimate_currency TEXT CHECK(scanner_estimate_currency IS NULL OR length(scanner_estimate_currency) = 3),
 scanner_estimate_micros TEXT CHECK(scanner_estimate_micros IS NULL OR (length(scanner_estimate_micros) BETWEEN 1 AND 39 AND scanner_estimate_micros NOT GLOB '*[^0-9]*')),
 anomaly TEXT CHECK(anomaly IS NULL OR anomaly IN ('missing_input','missing_reads','excess_reads')),
 recorded_at_utc TEXT NOT NULL CHECK(length(recorded_at_utc) BETWEEN 1 AND 64),
 CHECK((scanner_estimate_currency IS NULL) = (scanner_estimate_micros IS NULL))
) STRICT;

CREATE INDEX idx_usage_observations_date ON usage_observations(local_date, tool, source_kind);

CREATE TABLE usage_prices (
 model TEXT NOT NULL CHECK(length(model) BETWEEN 1 AND 128),
 effective_date TEXT NOT NULL CHECK(length(effective_date) = 10),
 component TEXT NOT NULL CHECK(component IN ('input','read','write','output','reasoning')),
 currency TEXT NOT NULL CHECK(length(currency) = 3),
 micros_per_million TEXT NOT NULL CHECK(length(micros_per_million) BETWEEN 1 AND 39 AND micros_per_million NOT GLOB '*[^0-9]*'),
 PRIMARY KEY (model, effective_date, component)
) STRICT;

CREATE TABLE usage_account_amounts (
 kind TEXT PRIMARY KEY NOT NULL CHECK(kind IN ('subscription_price','reported_balance','metered_usage')),
 currency TEXT NOT NULL CHECK(length(currency) = 3),
 micros TEXT NOT NULL CHECK(length(micros) BETWEEN 1 AND 39 AND micros NOT GLOB '*[^0-9]*')
) STRICT;
