CREATE TABLE chd_query_history (
    id TEXT PRIMARY KEY NOT NULL,
    word TEXT NOT NULL,
    context TEXT NOT NULL DEFAULT '',
    result_json TEXT NOT NULL,
    queried_at INTEGER NOT NULL
);
CREATE INDEX chd_query_history_time ON chd_query_history(queried_at DESC);
-- Preserve successful lookups already present before the history view existed.
INSERT INTO chd_query_history(id,word,context,result_json,queried_at)
SELECT 'cache:' || cache_key, json_extract(result_json,'$.word'),
    COALESCE(json_extract(result_json,'$.context'),''),result_json,created_at
FROM chd_cache WHERE json_valid(result_json) AND json_extract(result_json,'$.word') IS NOT NULL;
