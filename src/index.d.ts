export interface MassEngineOptions {
  baseUrl?: string;
  apiKey?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  maxResponseBytes?: number;
}

export interface Doc<M = Record<string, unknown>> {
  id?: string;
  doc_id?: number;
  database?: string;
  vector: number[];
  sparse_indices?: number[];
  sparse_values?: number[];
  text?: string;
  date?: number;
  category?: number;
  no_ttl?: boolean;
  ttl_days?: number;
  metadata?: M;
}

export interface SearchRequest {
  tenant?: string;
  database?: string;
  vector?: number[];
  query_text?: string;
  hybrid_alpha?: number;
  sparse_indices?: number[];
  sparse_values?: number[];
  metadata_filter?: Record<string, unknown>;
  k: number;
  offset?: number;
  min_score?: number;
  effort?: number;
  precision?: "turbo" | "balanced" | "high" | "exact";
  rerank_pool?: number;
  nprobe?: number;
  skip_meta?: boolean;
  min_date?: number;
  max_date?: number;
  category?: number;
  categories?: number[];
  min_doc_id?: number;
  max_doc_id?: number;
}

export interface SearchHit<M = Record<string, unknown>> {
  id: string;
  doc_id: number;
  score: number;
  shard: number;
  metadata?: M;
}

export interface SearchResponse<M = Record<string, unknown>> {
  hits: SearchHit<M>[];
  took_ms?: number;
}

export interface PatchRequest<M = Record<string, unknown>> {
  database?: string;
  date?: number;
  category?: number;
  ttl_days?: number;
  no_ttl?: boolean;
  text?: string | null;
  clear_text?: boolean;
  sparse_indices?: number[];
  sparse_values?: number[];
  metadata?: M;
  replace_metadata?: boolean;
}

export interface DatabaseConfig {
  database: string;
  num_shards?: number;
  rf?: number;
  dim?: number;
  metric?: string;
  mode?: string;
  data_type?: string;
  no_ttl?: boolean;
  ttl_days?: number;
  time_bucket_days?: number;
  hot_days?: number;
  append_only?: boolean;
}

export interface DatabaseInfo {
  tenant: string;
  database?: string;
  partition?: string;
  tag?: number;
  mode?: string;
  pinned_shard?: number;
  num_shards?: number;
  rf?: number;
  dim?: number;
  metric?: string;
  data_type?: string;
  int_ids?: boolean;
  no_ttl?: boolean;
  ttl_days?: number;
  time_bucket_days?: number;
  hot_days?: number;
  append_only?: boolean;
  cold_offloaded?: boolean;
  cold_bytes?: number;
  explicit_shards?: boolean;
  doc_count: number;
  byte_count?: number;
}

export interface TenantSummary {
  tenant: string;
  database?: string;
  partition?: string;
  mode?: string;
  pinned_shard?: number;
  num_shards?: number;
  rf?: number;
  dim?: number;
  metric?: string;
  data_type?: string;
  int_ids?: boolean;
  no_ttl?: boolean;
  ttl_days?: number;
  time_bucket_days?: number;
  hot_days?: number;
  append_only?: boolean;
  cold_offloaded?: boolean;
  cold_bytes?: number;
  doc_count: number;
  byte_count?: number;
}

export interface TenantQuota {
  plan?: string;
  max_docs?: number;
  max_bytes?: number;
  max_qps?: number;
  burst?: number;
  suspended?: boolean;
}

export interface LatencyBucket {
  le_ms: string;
  count: number;
}

export interface LatencyStats {
  count: number;
  avg_ms: number;
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
  buckets?: LatencyBucket[];
}

export interface TenantUsage {
  tenant: string;
  plan?: string;
  suspended?: boolean;
  partition_count: number;
  live_docs: number;
  live_bytes: number;
  max_docs?: number;
  max_bytes?: number;
  max_qps?: number;
  read_requests: number;
  read_units: number;
  write_requests: number;
  write_units: number;
  rate_limited: number;
  search_latency: LatencyStats;
  updated_at?: string;
}

export interface UsageReport {
  tenants: TenantUsage[];
  total_live_docs: number;
  total_live_bytes: number;
  total_read_units: number;
  total_write_units: number;
}

export type DatabaseScopeOption = string | { database?: string };
export type ImportScopeOption =
  | string
  | { database?: string; batchSize?: number; batch_size?: number };

export declare class MassEngineError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string);
}

export declare class MassEngineClient {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly maxResponseBytes: number;
  constructor(options?: MassEngineOptions);
  toJSON(): { baseUrl: string };
  ingest<M = Record<string, unknown>>(
    tenant: string,
    docs: Doc<M>[],
    database?: DatabaseScopeOption
  ): Promise<{ ingested: number; degraded: boolean; database?: string }>;
  search<M = Record<string, unknown>>(req: SearchRequest): Promise<SearchResponse<M>>;
  batchSearch<M = Record<string, unknown>>(
    queries: SearchRequest[],
    options?: string | { tenant?: string; database?: string }
  ): Promise<{ results: SearchResponse<M>[] }>;
  getDoc<M = Record<string, unknown>>(
    tenant: string,
    id: string,
    database?: DatabaseScopeOption
  ): Promise<{
    id: string;
    doc_id?: number;
    tenant: string;
    database?: string;
    sparse_indices?: number[];
    sparse_values?: number[];
    text?: string;
    date?: number;
    category?: number;
    no_ttl?: boolean;
    ttl_days?: number;
    metadata?: M;
  }>;
  patchDoc<M = Record<string, unknown>>(
    tenant: string,
    id: string,
    patch: PatchRequest<M>,
    database?: DatabaseScopeOption
  ): Promise<{
    id: string;
    doc_id?: number;
    tenant?: string;
    database?: string;
    sparse_indices?: number[];
    sparse_values?: number[];
    text?: string;
    date?: number;
    category?: number;
    no_ttl?: boolean;
    ttl_days?: number;
    degraded?: boolean;
    metadata?: M;
  }>;
  batchGetDocs<M = Record<string, unknown>>(
    tenant: string,
    ids: string[],
    database?: DatabaseScopeOption
  ): Promise<
    Array<{
      id: string;
      doc_id?: number;
      tenant: string;
      database?: string;
      sparse_indices?: number[];
      sparse_values?: number[];
      text?: string;
      date?: number;
      category?: number;
      no_ttl?: boolean;
      ttl_days?: number;
      metadata?: M;
    }>
  >;
  deleteDoc(
    tenant: string,
    id: string,
    database?: DatabaseScopeOption
  ): Promise<{ deleted: boolean; id: string; database?: string }>;
  importTenant<M = Record<string, unknown>>(
    tenant: string,
    docs: Doc<M>[],
    options?: ImportScopeOption
  ): Promise<number>;
  exportTenant<M = Record<string, unknown>>(tenant?: string, database?: DatabaseScopeOption): Promise<Doc<M>[]>;
  exportTenantStream<M = Record<string, unknown>>(
    tenant?: string,
    database?: DatabaseScopeOption
  ): AsyncGenerator<Doc<M>, void, unknown>;
  listDatabases(tenant?: string): Promise<DatabaseInfo[]>;
  createDatabase(tenant: string, config: DatabaseConfig): Promise<DatabaseInfo>;
  createDatabase(config: DatabaseConfig): Promise<DatabaseInfo>;
  getDatabase(tenant: string, database: string): Promise<DatabaseInfo>;
  deleteDatabase(tenant: string, database: string): Promise<number>;
  createTenantKey(tenant: string, key?: string): Promise<string>;
  revokeTenantKey(tenant: string, key: string): Promise<{ revoked: boolean }>;
  setTenantQuota(tenant: string, quota: TenantQuota): Promise<TenantQuota>;
  getTenantQuota(tenant: string): Promise<TenantQuota>;
  getTenantUsage(tenant: string): Promise<TenantUsage>;
  listUsage(): Promise<UsageReport>;
  listTenants(): Promise<TenantSummary[]>;
  getTenant(tenant: string, database?: DatabaseScopeOption): Promise<TenantSummary>;
  deleteTenant(tenant: string): Promise<number>;
  flush(): Promise<{ flushed: boolean }>;
  compact(): Promise<{ compacted: boolean }>;
  ready(): Promise<{ ready: boolean; unavailable_shards?: number[] }>;
  health(): Promise<{ status: string; ok?: boolean }>;
}
