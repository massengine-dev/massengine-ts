const SDK_VERSION = "2.0.0";
const USER_AGENT = `massengine-ts/${SDK_VERSION}`;
const DEFAULT_BASE_URL = "http://localhost:8080";
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const MAX_STREAM_LINE_BYTES = 16 * 1024 * 1024;
const MAX_ERROR_RESPONSE_BYTES = 64 * 1024;
const MAX_SPARSE_TERMS = 65536;
const MAX_VECTOR_DIM = 65536;
const MAX_DOC_ID = 8796093022206; // (2 ** 43) - 2
const MAX_COORD_ABS = 1e15;
const MAX_BATCH_SEARCH_SIZE = 4096;
const MAX_BATCH_GET_SIZE = 1000;
const VALID_PRECISIONS = new Set(["turbo", "balanced", "high", "exact"]);
const VALID_METRICS = new Set(["cosine", "dot", "inner_product", "ip", "l2", "euclidean"]);

function stringifyStrictJson(val) {
  return JSON.stringify(val, (_k, v) => {
    if (typeof v === "number" && !Number.isFinite(v)) {
      throw new TypeError("JSON payload must not contain NaN or Infinity");
    }
    return v;
  });
}

function checkIntInRange(val, label, lo, hi = undefined) {
  if (typeof val !== "number" || !Number.isSafeInteger(val) || val < lo || (hi !== undefined && val > hi)) {
    throw new TypeError(
      hi !== undefined ? `${label} must be an integer between ${lo} and ${hi}` : `${label} must be a non-negative integer`
    );
  }
}

function checkBoolean(val, label) {
  if (typeof val !== "boolean") {
    throw new TypeError(`${label} must be a boolean`);
  }
}

function esc(segment) {
  if (
    typeof segment !== "string" ||
    segment.length === 0 ||
    segment === "." ||
    segment === ".." ||
    /[\x00-\x1f\x7f]/.test(segment)
  ) {
    throw new TypeError("Invalid URL path segment");
  }
  return encodeURIComponent(segment);
}

function escTenant(tenant) {
  if (typeof tenant !== "string" || tenant.includes("/") || tenant.includes("\\")) {
    throw new TypeError("Invalid tenant identifier");
  }
  return esc(tenant);
}

function escDatabase(database) {
  if (typeof database !== "string" || database.includes("/") || database.includes("\\")) {
    throw new TypeError("Invalid database identifier");
  }
  return esc(database);
}

function escOptionalTenant(tenant, allowUndefined = false) {
  if (allowUndefined && tenant === undefined) {
    return "";
  }
  if (tenant === "") {
    return "";
  }
  return escTenant(tenant);
}

function resolveDatabaseOption(optionOrDb) {
  if (optionOrDb === undefined || optionOrDb === "") {
    return "";
  }
  if (typeof optionOrDb === "string") {
    escDatabase(optionOrDb);
    return optionOrDb;
  }
  if (optionOrDb !== null && typeof optionOrDb === "object") {
    const db = optionOrDb.database;
    if (db === undefined || db === "") {
      return "";
    }
    escDatabase(db);
    return db;
  }
  throw new TypeError("Invalid database option");
}

function appendDatabaseQuery(basePath, database) {
  if (!database) {
    return basePath;
  }
  return `${basePath}?database=${escDatabase(database)}`;
}

function escDocId(id) {
  if (typeof id !== "string" || id.length === 0) {
    throw new TypeError("Invalid document identifier");
  }
  if (id === "batch-get") {
    throw new TypeError("Reserved document identifier");
  }
  return id.split("/").map(esc).join("/");
}

function validateFiniteNumbers(arr, label) {
  if (!Array.isArray(arr)) {
    throw new TypeError(`${label} must be an array of finite numbers`);
  }
  for (const v of arr) {
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > MAX_COORD_ABS) {
      throw new TypeError(`${label} must contain only finite numbers within bounds`);
    }
  }
}

function validateSparsePair(indices, values) {
  if (indices === undefined && values === undefined) {
    return false;
  }
  if (!Array.isArray(indices) || !Array.isArray(values) || indices.length !== values.length) {
    throw new TypeError("sparse_indices and sparse_values must both be arrays of equal length");
  }
  if (indices.length > MAX_SPARSE_TERMS) {
    throw new TypeError(`sparse vector exceeds maximum of ${MAX_SPARSE_TERMS} terms`);
  }
  for (const idx of indices) {
    if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0 || idx > 0xffffffff) {
      throw new TypeError("sparse_indices must contain uint32 integers");
    }
  }
  validateFiniteNumbers(values, "sparse_values");
  return indices.length > 0;
}

function validateDocIdInt(docId) {
  if (typeof docId !== "number" || !Number.isSafeInteger(docId) || docId < 0 || docId > MAX_DOC_ID) {
    throw new TypeError(`doc_id must be a safe integer in [0, ${MAX_DOC_ID}]`);
  }
}

function resolveImportOptions(optionOrDb) {
  const database = resolveDatabaseOption(optionOrDb);
  let batchSize = 0;
  if (optionOrDb !== null && typeof optionOrDb === "object") {
    const rawBatch = optionOrDb.batchSize !== undefined ? optionOrDb.batchSize : optionOrDb.batch_size;
    if (rawBatch !== undefined) {
      if (typeof rawBatch !== "number" || !Number.isInteger(rawBatch) || rawBatch < 1 || rawBatch > 4096) {
        throw new TypeError("batch_size must be an integer between 1 and 4096");
      }
      batchSize = rawBatch;
    }
  }
  return { database, batchSize };
}

function validateDocs(docs) {
  if (!Array.isArray(docs) || docs.length === 0) {
    throw new TypeError("docs must be a non-empty array");
  }
  for (const doc of docs) {
    if (!doc || typeof doc !== "object") {
      throw new TypeError("Each document must be an object");
    }
    const hasStrId = doc.id !== undefined && doc.id !== "";
    const hasIntId = doc.doc_id !== undefined;
    if (!hasStrId && !hasIntId) {
      throw new TypeError("Each document requires a non-empty id or integer doc_id");
    }
    if (hasStrId) {
      escDocId(doc.id);
    }
    if (hasIntId) {
      validateDocIdInt(doc.doc_id);
    }
    if (!Array.isArray(doc.vector) || doc.vector.length === 0) {
      throw new TypeError("Each document requires a non-empty vector");
    }
    validateFiniteNumbers(doc.vector, "Document vector");
    validateSparsePair(doc.sparse_indices, doc.sparse_values);
    if (doc.text !== undefined && typeof doc.text !== "string") {
      throw new TypeError("text must be a string");
    }
    if (doc.database !== undefined && doc.database !== "") {
      escDatabase(doc.database);
    }
    if (doc.date !== undefined) {
      checkIntInRange(doc.date, "date", 0, 65535);
    }
    if (doc.category !== undefined) {
      checkIntInRange(doc.category, "category", 0, 65535);
    }
    if (doc.no_ttl !== undefined) {
      checkBoolean(doc.no_ttl, "no_ttl");
    }
    if (doc.ttl_days !== undefined) {
      checkIntInRange(doc.ttl_days, "ttl_days", 0, 65535);
    }
    if (doc.no_ttl === true && doc.ttl_days !== undefined && doc.ttl_days > 0) {
      throw new TypeError("cannot specify both no_ttl and ttl_days > 0");
    }
  }
}

function validateSearchQuery(req) {
  if (!req || typeof req !== "object") {
    throw new TypeError("Search request must be an object");
  }
  let hasDense = false;
  if (req.vector !== undefined) {
    validateFiniteNumbers(req.vector, "Search vector");
    hasDense = req.vector.length > 0;
  }
  let hasLexical = false;
  if (req.query_text !== undefined) {
    if (typeof req.query_text !== "string") {
      throw new TypeError("query_text must be a string");
    }
    hasLexical = req.query_text.trim().length > 0;
  }
  const hasSparse = validateSparsePair(req.sparse_indices, req.sparse_values);
  if (!hasDense && !hasLexical && !hasSparse) {
    throw new TypeError("Search request requires a non-empty vector, query_text, or sparse_indices");
  }
  if (req.hybrid_alpha !== undefined) {
    if (
      typeof req.hybrid_alpha !== "number" ||
      !Number.isFinite(req.hybrid_alpha) ||
      req.hybrid_alpha < 0 ||
      req.hybrid_alpha > 1
    ) {
      throw new TypeError("hybrid_alpha must be a finite number between 0 and 1");
    }
  }
  if (req.min_score !== undefined) {
    if (typeof req.min_score !== "number" || !Number.isFinite(req.min_score)) {
      throw new TypeError("min_score must be a finite number");
    }
  }
  if (req.k !== undefined) {
    checkIntInRange(req.k, "k", 1, 1000);
  }
  if (req.offset !== undefined) {
    checkIntInRange(req.offset, "offset", 0, 10000);
  }
  if (req.rerank_pool !== undefined) {
    checkIntInRange(req.rerank_pool, "rerank_pool", 0);
  }
  if (req.nprobe !== undefined) {
    checkIntInRange(req.nprobe, "nprobe", 0);
  }
  if (req.skip_meta !== undefined) {
    checkBoolean(req.skip_meta, "skip_meta");
  }
  if (req.min_date !== undefined) {
    checkIntInRange(req.min_date, "min_date", 0, 65535);
  }
  if (req.max_date !== undefined) {
    checkIntInRange(req.max_date, "max_date", 0, 65535);
  }
  if (req.category !== undefined) {
    checkIntInRange(req.category, "category", 0, 65535);
  }
  if (req.categories !== undefined) {
    if (!Array.isArray(req.categories)) {
      throw new TypeError("categories must be an array of integers");
    }
    for (const c of req.categories) {
      checkIntInRange(c, "categories[]", 0, 65535);
    }
  }
  if (req.min_doc_id !== undefined) {
    checkIntInRange(req.min_doc_id, "min_doc_id", 0, MAX_DOC_ID);
  }
  if (req.max_doc_id !== undefined) {
    checkIntInRange(req.max_doc_id, "max_doc_id", 0, MAX_DOC_ID);
  }
  if (req.effort !== undefined) {
    if (
      typeof req.effort !== "number" ||
      !Number.isInteger(req.effort) ||
      req.effort < 1 ||
      req.effort > 100
    ) {
      throw new TypeError("effort must be an integer between 1 and 100");
    }
  }
  if (req.precision !== undefined && req.precision !== "") {
    if (typeof req.precision !== "string" || !VALID_PRECISIONS.has(req.precision)) {
      throw new TypeError("precision must be one of turbo, balanced, high, or exact");
    }
  }
  if (req.tenant !== undefined && req.tenant !== "") {
    escTenant(req.tenant);
  }
  if (req.database !== undefined && req.database !== "") {
    escDatabase(req.database);
  }
}

function extractErrorMessage(rawText) {
  let msg = rawText.trim();
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && parsed.error) {
      msg = String(parsed.error);
    }
  } catch {}
  return msg;
}

function validateBaseUrl(rawBase) {
  const input = rawBase === undefined ? DEFAULT_BASE_URL : rawBase;
  if (typeof input !== "string" || input.trim() === "") {
    throw new TypeError("baseUrl must be a valid http or https URL");
  }
  const cleaned = input.trim().replace(/\/+$/, "");
  if (/[\x00-\x20\x7f?#\\]/.test(cleaned)) {
    throw new TypeError("baseUrl contains invalid characters");
  }
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new TypeError("baseUrl must be a valid http or https URL");
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    !parsed.host ||
    !parsed.hostname ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    parsed.pathname.split("/").some((s) => s === "." || s === "..") ||
    /(?:^|\/)\.\.?(?:\/|$)/.test(cleaned.replace(/^https?:\/\/[^/]+/i, ""))
  ) {
    throw new TypeError("baseUrl must use http: or https: scheme with a valid host");
  }
  return cleaned;
}

function validateApiKey(rawKey) {
  if (rawKey === undefined || rawKey === null || rawKey === "") {
    return undefined;
  }
  if (typeof rawKey !== "string") {
    throw new TypeError("Invalid apiKey format");
  }
  const trimmed = rawKey.replace(/^[ \t]+|[ \t]+$/g, "");
  if (trimmed.length === 0 || !/^[\x21-\x7e]+$/.test(trimmed)) {
    throw new TypeError("Invalid apiKey format");
  }
  return trimmed;
}

async function readResponseTextBounded(resp, maxBytes, truncate = false) {
  const cl = resp.headers?.get?.("content-length");
  if (!truncate && cl !== null && cl !== undefined) {
    const declared = Number(cl);
    if (Number.isFinite(declared) && declared > maxBytes) {
      try {
        await resp.body?.cancel?.();
      } catch {}
      throw new MassEngineError(
        resp.status || 200,
        `Response body exceeds maxResponseBytes (${maxBytes})`
      );
    }
  }

  if (resp.body && typeof resp.body.getReader === "function") {
    const reader = resp.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
        if (truncate) {
          const remaining = maxBytes - total;
          if (remaining <= 0) {
            try {
              await reader.cancel();
            } catch {}
            break;
          }
          if (bytes.byteLength > remaining) {
            chunks.push(bytes.subarray(0, remaining));
            total += remaining;
            try {
              await reader.cancel();
            } catch {}
            break;
          }
          chunks.push(bytes);
          total += bytes.byteLength;
        } else {
          total += bytes.byteLength;
          if (total > maxBytes) {
            try {
              await reader.cancel();
            } catch {}
            throw new MassEngineError(
              resp.status || 200,
              `Response body exceeds maxResponseBytes (${maxBytes})`
            );
          }
          chunks.push(bytes);
        }
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {}
    }

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return new TextDecoder("utf-8").decode(merged);
  }

  const text = await resp.text();
  const encoded = new TextEncoder().encode(text);
  if (encoded.byteLength > maxBytes) {
    if (truncate) {
      return new TextDecoder("utf-8").decode(encoded.subarray(0, maxBytes));
    }
    throw new MassEngineError(
      resp.status || 200,
      `Response body exceeds maxResponseBytes (${maxBytes})`
    );
  }
  return text;
}

export class MassEngineError extends Error {
  constructor(statusCode, message) {
    super(`massengine api (status ${statusCode}): ${message}`);
    this.name = "MassEngineError";
    this.statusCode = statusCode;
  }
}

export class MassEngineClient {
  #apiKey;
  #fetch;

  constructor(options = {}) {
    if (options === null || typeof options !== "object") {
      throw new TypeError("options must be an object");
    }
    this.baseUrl = validateBaseUrl(options.baseUrl);
    this.#apiKey = validateApiKey(options.apiKey);

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new TypeError("timeoutMs must be a positive finite number");
    }
    this.timeoutMs = timeoutMs;

    const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
    if (
      typeof maxResponseBytes !== "number" ||
      !Number.isInteger(maxResponseBytes) ||
      maxResponseBytes <= 0
    ) {
      throw new TypeError("maxResponseBytes must be a positive integer");
    }
    this.maxResponseBytes = maxResponseBytes;

    if (options.fetch !== undefined && typeof options.fetch !== "function") {
      throw new TypeError("options.fetch must be a function");
    }
    if (options.fetch === undefined && typeof globalThis.fetch !== "function") {
      throw new TypeError("globalThis.fetch is not available; pass options.fetch");
    }
    this.#fetch = options.fetch || globalThis.fetch.bind(globalThis);
  }

  toJSON() {
    return { baseUrl: this.baseUrl };
  }

  #headers(contentType = "application/json") {
    const hdrs = { "User-Agent": USER_AGENT };
    if (contentType) {
      hdrs["Content-Type"] = contentType;
    }
    if (this.#apiKey) {
      hdrs["Authorization"] = `Bearer ${this.#apiKey}`;
    }
    return hdrs;
  }

  async #unwrapError(resp) {
    const raw = await readResponseTextBounded(resp, MAX_ERROR_RESPONSE_BYTES, true);
    throw new MassEngineError(resp.status, extractErrorMessage(raw));
  }

  async #sendRaw(method, path, contentType, body) {
    const init = {
      method,
      headers: this.#headers(contentType),
      redirect: "error",
      signal: AbortSignal.timeout(this.timeoutMs),
    };
    if (body !== undefined) {
      init.body = body;
    }
    return this.#fetch(`${this.baseUrl}${path}`, init);
  }

  async #send(method, path, contentType, body) {
    const resp = await this.#sendRaw(method, path, contentType, body);
    if (!resp.ok || resp.status < 200 || resp.status >= 300) {
      await this.#unwrapError(resp);
    }
    return resp;
  }

  async #requestJson(method, path, body) {
    const resp = await this.#send(
      method,
      path,
      body !== undefined ? "application/json" : null,
      body !== undefined ? stringifyStrictJson(body) : undefined
    );
    const text = await readResponseTextBounded(resp, this.maxResponseBytes, false);
    return text ? JSON.parse(text) : null;
  }

  #docPath(tenant, id, database) {
    const escT = escOptionalTenant(tenant);
    const escId = escDocId(id);
    const base = escT === "" ? `/v1/docs/${escId}` : `/v1/tenants/${escT}/docs/${escId}`;
    return appendDatabaseQuery(base, database);
  }

  async ingest(tenant, docs, databaseOption) {
    const escT = escOptionalTenant(tenant);
    const db = resolveDatabaseOption(databaseOption);
    validateDocs(docs);
    const path = escT === "" ? "/v1/ingest" : `/v1/tenants/${escT}/ingest`;
    const body = db ? { database: db, docs } : { docs };
    return this.#requestJson("POST", path, body);
  }

  async search(req) {
    validateSearchQuery(req);
    return this.#requestJson("POST", "/v1/search", req);
  }

  async batchSearch(queries, options) {
    if (!Array.isArray(queries) || queries.length === 0 || queries.length > MAX_BATCH_SEARCH_SIZE) {
      throw new TypeError(`Batch search queries length must be between 1 and ${MAX_BATCH_SEARCH_SIZE}`);
    }
    for (const q of queries) {
      validateSearchQuery(q);
    }
    let tenant = "";
    let database = "";
    if (typeof options === "string") {
      database = resolveDatabaseOption(options);
    } else if (options !== undefined && options !== null) {
      if (typeof options !== "object") {
        throw new TypeError("Invalid batchSearch options");
      }
      if (options.tenant !== undefined && options.tenant !== "") {
        escTenant(options.tenant);
        tenant = options.tenant;
      }
      database = resolveDatabaseOption(options);
    }
    const body = { queries };
    if (tenant) {
      body.tenant = tenant;
    }
    if (database) {
      body.database = database;
    }
    return this.#requestJson("POST", "/v1/search/batch", body);
  }

  async getDoc(tenant, id, databaseOption) {
    const db = resolveDatabaseOption(databaseOption);
    return this.#requestJson("GET", this.#docPath(tenant, id, db));
  }

  async patchDoc(tenant, id, patch, databaseOption) {
    if (!patch || typeof patch !== "object") {
      throw new TypeError("patch must be an object");
    }
    if (patch.date !== undefined) {
      checkIntInRange(patch.date, "date", 0, 65535);
    }
    if (patch.category !== undefined) {
      checkIntInRange(patch.category, "category", 0, 65535);
    }
    if (patch.no_ttl !== undefined) {
      checkBoolean(patch.no_ttl, "no_ttl");
    }
    if (patch.ttl_days !== undefined) {
      checkIntInRange(patch.ttl_days, "ttl_days", 0, 65535);
    }
    if (patch.no_ttl === true && patch.ttl_days !== undefined && patch.ttl_days > 0) {
      throw new TypeError("cannot specify both no_ttl and ttl_days > 0");
    }
    if (patch.replace_metadata !== undefined) {
      checkBoolean(patch.replace_metadata, "replace_metadata");
    }
    if (patch.clear_text !== undefined) {
      checkBoolean(patch.clear_text, "clear_text");
    }
    if (patch.clear_text === true && patch.text !== undefined && patch.text !== null) {
      throw new TypeError("cannot specify both text and clear_text");
    }
    if (patch.text !== undefined && patch.text !== null && typeof patch.text !== "string") {
      throw new TypeError("text must be a string or null");
    }
    validateSparsePair(patch.sparse_indices, patch.sparse_values);
    const optDb = resolveDatabaseOption(databaseOption);
    const bodyDb = patch.database !== undefined && patch.database !== "" ? patch.database : optDb;
    if (bodyDb) {
      escDatabase(bodyDb);
    }
    const { clear_text: clearTextFlag, ...restPatch } = patch;
    const payload = { ...restPatch };
    if (clearTextFlag === true) {
      payload.text = null;
    }
    if (bodyDb) {
      payload.database = bodyDb;
    }
    return this.#requestJson("PATCH", this.#docPath(tenant, id, ""), payload);
  }

  async batchGetDocs(tenant, ids, databaseOption) {
    const escT = escOptionalTenant(tenant);
    const db = resolveDatabaseOption(databaseOption);
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BATCH_GET_SIZE) {
      throw new TypeError(`ids length must be between 1 and ${MAX_BATCH_GET_SIZE}`);
    }
    for (const id of ids) {
      escDocId(id);
    }
    const path = escT === "" ? "/v1/docs/batch-get" : `/v1/tenants/${escT}/docs/batch-get`;
    const body = db ? { ids, database: db } : { ids };
    const res = await this.#requestJson("POST", path, body);
    return res?.docs || [];
  }

  async deleteDoc(tenant, id, databaseOption) {
    const db = resolveDatabaseOption(databaseOption);
    return this.#requestJson("DELETE", this.#docPath(tenant, id, db));
  }

  async importTenant(tenant, docs, databaseOption) {
    const escT = escOptionalTenant(tenant);
    const { database: db, batchSize } = resolveImportOptions(databaseOption);
    validateDocs(docs);
    const basePath = escT === "" ? "/v1/import" : `/v1/tenants/${escT}/import`;
    let path = appendDatabaseQuery(basePath, db);
    if (batchSize > 0) {
      path += `${path.includes("?") ? "&" : "?"}batch_size=${batchSize}`;
    }
    const payload = docs.map((d) => stringifyStrictJson(d)).join("\n") + "\n";
    const resp = await this.#send("POST", path, "application/x-ndjson", payload);
    const text = await readResponseTextBounded(resp, this.maxResponseBytes, false);
    const out = text ? JSON.parse(text) : {};
    return Number(out.imported || 0);
  }

  async *exportTenantStream(tenant = "", databaseOption) {
    const escT = escOptionalTenant(tenant, true);
    const db = resolveDatabaseOption(databaseOption);
    const basePath = escT === "" ? "/v1/export" : `/v1/tenants/${escT}/export`;
    const path = appendDatabaseQuery(basePath, db);
    const resp = await this.#send("GET", path, null, undefined);
    if (resp.body && typeof resp.body.getReader === "function") {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let carry = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          carry += decoder.decode(value, { stream: true });
          let nl = carry.indexOf("\n");
          if (nl === -1 && carry.length > MAX_STREAM_LINE_BYTES) {
            throw new MassEngineError(
              resp.status || 200,
              `NDJSON record exceeds maximum line length (${MAX_STREAM_LINE_BYTES})`
            );
          }
          while (nl !== -1) {
            const line = carry.slice(0, nl).trim();
            carry = carry.slice(nl + 1);
            if (line.length > MAX_STREAM_LINE_BYTES) {
              throw new MassEngineError(
                resp.status || 200,
                `NDJSON record exceeds maximum line length (${MAX_STREAM_LINE_BYTES})`
              );
            }
            if (line) {
              yield JSON.parse(line);
            }
            nl = carry.indexOf("\n");
          }
        }
        carry += decoder.decode();
        const tail = carry.trim();
        if (tail) {
          if (tail.length > MAX_STREAM_LINE_BYTES) {
            throw new MassEngineError(
              resp.status || 200,
              `NDJSON record exceeds maximum line length (${MAX_STREAM_LINE_BYTES})`
            );
          }
          yield JSON.parse(tail);
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {}
      }
      return;
    }
    const text = await resp.text();
    for (const rawLine of text.split("\n")) {
      const line = rawLine.trim();
      if (line) {
        yield JSON.parse(line);
      }
    }
  }

  async exportTenant(tenant = "", databaseOption) {
    const escT = escOptionalTenant(tenant, true);
    const db = resolveDatabaseOption(databaseOption);
    const basePath = escT === "" ? "/v1/export" : `/v1/tenants/${escT}/export`;
    const path = appendDatabaseQuery(basePath, db);
    const resp = await this.#send("GET", path, null, undefined);
    const text = await readResponseTextBounded(resp, this.maxResponseBytes, false);
    return text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  }

  async listDatabases(tenant = "") {
    const escT = escOptionalTenant(tenant, true);
    const path = escT === "" ? "/v1/databases" : `/v1/tenants/${escT}/databases`;
    const res = await this.#requestJson("GET", path);
    return res?.databases || res?.partitions || [];
  }

  async createDatabase(tenant, config) {
    let targetTenant = tenant;
    let dbConfig = config;
    if (config === undefined && tenant !== null && typeof tenant === "object") {
      targetTenant = "";
      dbConfig = tenant;
    }
    const escT = escOptionalTenant(targetTenant, true);
    if (!dbConfig || typeof dbConfig !== "object") {
      throw new TypeError("Database config must be an object");
    }
    escDatabase(dbConfig.database);
    if (dbConfig.no_ttl !== undefined) {
      checkBoolean(dbConfig.no_ttl, "no_ttl");
    }
    if (dbConfig.ttl_days !== undefined) {
      checkIntInRange(dbConfig.ttl_days, "ttl_days", 0, 65535);
    }
    if (dbConfig.no_ttl === true && dbConfig.ttl_days !== undefined && dbConfig.ttl_days > 0) {
      throw new TypeError("cannot specify both no_ttl and ttl_days > 0");
    }
    if (dbConfig.dim !== undefined) {
      checkIntInRange(dbConfig.dim, "dim", 0, MAX_VECTOR_DIM);
    }
    if (dbConfig.metric !== undefined && dbConfig.metric !== "") {
      if (
        typeof dbConfig.metric !== "string" ||
        !VALID_METRICS.has(dbConfig.metric.trim().toLowerCase())
      ) {
        throw new TypeError("metric must be cosine, dot, or l2");
      }
    }
    if (dbConfig.time_bucket_days !== undefined) {
      checkIntInRange(dbConfig.time_bucket_days, "time_bucket_days", 0, 3650);
    }
    if (dbConfig.hot_days !== undefined) {
      checkIntInRange(dbConfig.hot_days, "hot_days", 0, 65535);
    }
    if (dbConfig.num_shards !== undefined) {
      checkIntInRange(dbConfig.num_shards, "num_shards", 0);
    }
    if (dbConfig.rf !== undefined) {
      checkIntInRange(dbConfig.rf, "rf", 0);
    }
    if (dbConfig.append_only !== undefined) {
      checkBoolean(dbConfig.append_only, "append_only");
    }
    const path = escT === "" ? "/v1/databases" : `/v1/tenants/${escT}/databases`;
    const res = await this.#requestJson("POST", path, dbConfig);
    if (res && typeof res.database === "object" && res.database !== null) {
      return {
        ...res.database,
        database: res.database.database || res.partition || dbConfig.database,
      };
    }
    return res;
  }

  async getDatabase(tenant, database) {
    const escT = escOptionalTenant(tenant, true);
    const escDb = escDatabase(database);
    const path = escT === "" ? `/v1/databases/${escDb}` : `/v1/tenants/${escT}/databases/${escDb}`;
    try {
      const res = await this.#requestJson("GET", path);
      if (res && typeof res.database === "object" && res.database !== null) {
        return { ...res.database, database: res.database.database || database };
      }
      return res && typeof res === "object" ? { ...res, database: res.database || database } : res;
    } catch (err) {
      if (!(err instanceof MassEngineError) || err.statusCode !== 405) {
        throw err;
      }
      const dbs = await this.listDatabases(tenant);
      const match = dbs.find((d) => d.database === database || d.partition === database);
      if (!match) {
        throw new MassEngineError(404, "database not found");
      }
      return match;
    }
  }

  async deleteDatabase(tenant, database) {
    const escT = escOptionalTenant(tenant, true);
    const escDb = escDatabase(database);
    const path = escT === "" ? `/v1/databases/${escDb}` : `/v1/tenants/${escT}/databases/${escDb}`;
    const res = await this.#requestJson("DELETE", path);
    return Number(res?.docs_deleted || 0);
  }

  async createTenantKey(tenant, key = "") {
    if (key !== "") {
      const validated = validateApiKey(key);
      if (validated !== key) {
        throw new TypeError("Custom API key must not contain leading or trailing whitespace");
      }
    }
    const res = await this.#requestJson(
      "POST",
      `/v1/tenants/${escTenant(tenant)}/keys`,
      { key }
    );
    return res.key;
  }

  async revokeTenantKey(tenant, key) {
    const validated = validateApiKey(key);
    if (!validated || validated !== key) {
      throw new TypeError("Valid non-empty API key is required for revocation");
    }
    return this.#requestJson(
      "DELETE",
      `/v1/tenants/${escTenant(tenant)}/keys`,
      { key }
    );
  }

  async setTenantQuota(tenant, quota) {
    if (!quota || typeof quota !== "object") {
      throw new TypeError("quota must be an object");
    }
    if (quota.max_docs !== undefined) {
      checkIntInRange(quota.max_docs, "max_docs", 0, Number.MAX_SAFE_INTEGER);
    }
    if (quota.max_bytes !== undefined) {
      checkIntInRange(quota.max_bytes, "max_bytes", 0, Number.MAX_SAFE_INTEGER);
    }
    if (quota.burst !== undefined) {
      checkIntInRange(quota.burst, "burst", 0, Number.MAX_SAFE_INTEGER);
    }
    if (quota.max_qps !== undefined) {
      if (typeof quota.max_qps !== "number" || !Number.isFinite(quota.max_qps) || quota.max_qps < 0) {
        throw new TypeError("max_qps must be a finite non-negative number");
      }
    }
    if (quota.suspended !== undefined) {
      checkBoolean(quota.suspended, "suspended");
    }
    const res = await this.#requestJson(
      "PUT",
      `/v1/tenants/${escTenant(tenant)}/quota`,
      quota
    );
    return res.quota || res;
  }

  async getTenantQuota(tenant) {
    const res = await this.#requestJson(
      "GET",
      `/v1/tenants/${escTenant(tenant)}/quota`
    );
    return res.quota || res;
  }

  async getTenantUsage(tenant) {
    return this.#requestJson(
      "GET",
      `/v1/tenants/${escTenant(tenant)}/usage`
    );
  }

  async listUsage() {
    return this.#requestJson("GET", "/v1/usage");
  }

  async listTenants() {
    const res = await this.#requestJson("GET", "/v1/tenants");
    return res?.tenants || [];
  }

  async getTenant(tenant, databaseOption) {
    const db = resolveDatabaseOption(databaseOption);
    const path = appendDatabaseQuery(`/v1/tenants/${escTenant(tenant)}`, db);
    return this.#requestJson("GET", path);
  }

  async deleteTenant(tenant) {
    const res = await this.#requestJson(
      "DELETE",
      `/v1/tenants/${escTenant(tenant)}`
    );
    return Number(res?.docs_deleted || 0);
  }

  async flush() {
    return this.#requestJson("POST", "/v1/flush");
  }

  async compact() {
    return this.#requestJson("POST", "/v1/compact");
  }

  async ready() {
    const resp = await this.#sendRaw("GET", "/v1/ready", null, undefined);
    if ((resp.status >= 200 && resp.status < 300) || resp.status === 503) {
      const text = await readResponseTextBounded(resp, this.maxResponseBytes, false);
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new MassEngineError(resp.status, extractErrorMessage(text));
      }
      if (!parsed || typeof parsed !== "object" || typeof parsed.ready !== "boolean") {
        throw new MassEngineError(resp.status, extractErrorMessage(text));
      }
      return parsed;
    }
    await this.#unwrapError(resp);
  }

  async health() {
    return this.#requestJson("GET", "/v1/health");
  }
}
