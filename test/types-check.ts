import { MassEngineClient, type Doc } from "@massengine/client";

interface ArticleMeta {
  title: string;
  views: number;
}

async function verifyTypes() {
  const client = new MassEngineClient({ baseUrl: "http://127.0.0.1:8080", apiKey: "mk_test" });
  const docs: Doc<ArticleMeta>[] = [
    {
      id: "doc-1",
      vector: [1, 0],
      no_ttl: true,
      metadata: { title: "hello", views: 42 },
    },
    {
      doc_id: 99,
      vector: [0, 1],
      ttl_days: 365,
    },
  ];
  await client.createDatabase({
    database: "articles",
    dim: 1024,
    metric: "cosine",
    no_ttl: false,
    data_type: "int8",
    ttl_days: 30,
    time_bucket_days: 1,
    hot_days: 2,
    append_only: true,
  });
  await client.ingest("acme", docs, "articles");
  await client.importTenant("acme", docs, { database: "articles", batchSize: 500 });
  const sr = await client.search<ArticleMeta>({ vector: [1, 0], k: 5, effort: 50, precision: "high" });
  const title: string | undefined = sr.hits[0]?.metadata?.title;
  await client.patchDoc<ArticleMeta>("acme", "doc-1", {
    ttl_days: 90,
    text: null,
    sparse_indices: [1],
    sparse_values: [0.5],
    metadata: { title: title || "x", views: 1 },
  });
  for await (const d of client.exportTenantStream<ArticleMeta>("acme", "articles")) {
    void d.text;
  }
}

void verifyTypes;
