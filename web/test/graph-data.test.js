import { describe, expect, it } from "vitest";

import {
  communityColor,
  edgeOpacity,
  edgeWidth,
  isSafePublicationUrl,
  nodeDisplayLabel,
  nodeSize,
  publicationsForNode,
  resolveTheme,
  validateGraphData,
} from "../src/graph-data.js";

const data = {
  meta: { schema_version: 2, focal_author_id: "a" },
  nodes: [
    {
      id: "a",
      label: "Alice Maria Example",
      short_label: "A. M. Example",
      is_focal: true,
      publication_count: 10,
    },
    {
      id: "b",
      label: "Bob Builder",
      short_label: "B. Builder",
      is_focal: false,
      publication_count: 3,
    },
    {
      id: "c",
      label: "Carol Researcher",
      short_label: "C. Researcher",
      is_focal: false,
      publication_count: 1,
    },
  ],
  edges: [
    { source: "a", target: "b", publication_ids: ["p1", "p2"] },
    { source: "b", target: "c", publication_ids: ["p2"] },
  ],
  publications: [
    {
      id: "p1",
      url: "https://dblp.org/rec/p1",
      title: "One",
      source: "dblp",
      record_type: "article",
      provenance: ["dblp"],
      external_ids: { DBLP: ["p1"] },
      author_ids: ["a", "b"],
    },
    {
      id: "p2",
      url: "https://doi.org/10.1000/example",
      title: "Two",
      source: "semantic_scholar",
      record_type: "article",
      provenance: ["semantic_scholar"],
      external_ids: { DOI: ["10.1000/example"] },
      author_ids: ["a", "b", "c"],
    },
  ],
};

describe("graph data", () => {
  it("validates schema-v3 source health and rejects malformed freshness data", () => {
    const current = { ...data, meta: { ...data.meta, schema_version: 3,
      generated_at: "2026-09-10T12:00:00Z", last_checked_at: "2026-09-10T12:00:00Z",
      sources: { dblp: { status: "fresh", last_attempt_at: "2026-09-10T12:00:00Z",
        last_success_at: "2026-09-10T12:00:00Z", accepted_count: 130, rejected_count: 0, retained_count: 0, added_count: 1 } },
    } };
    expect(validateGraphData(current)).toBe(current);
    expect(() => validateGraphData({ ...current, meta: { ...current.meta, last_checked_at: "bad" } })).toThrow("source health");
    expect(() => validateGraphData({ ...current, meta: { ...current.meta, sources: { dblp: { ...current.meta.sources.dblp, accepted_count: -1 } } } })).toThrow("source health");
  });

  it("validates schema-v2 data and rejects stale or unsafe metadata", () => {
    expect(validateGraphData(data)).toBe(data);
    expect(() => validateGraphData({ ...data, meta: { schema_version: 1 } })).toThrow(
      "Unsupported graph data version",
    );
    expect(() =>
      validateGraphData({
        ...data,
        publications: [
          { ...data.publications[0], url: "javascript:alert(1)" },
          data.publications[1],
        ],
      }),
    ).toThrow("invalid publication metadata");
  });

  it("allows only exact HTTPS publication providers and paths", () => {
    for (const url of [
      "https://dblp.org/rec/journals/example/Paper.html",
      "https://doi.org/10.1000/example",
      "https://arxiv.org/abs/2401.01234",
      "https://www.semanticscholar.org/paper/abc123",
    ]) {
      expect(isSafePublicationUrl(url)).toBe(true);
    }
    for (const url of [
      "http://doi.org/10.1000/example",
      "javascript:alert(1)",
      "https://doi.org.evil.example/10.1000/example",
      "https://dblp.org/pid/01/1",
      "https://user@arxiv.org/abs/2401.01234",
      "https://arxiv.org/abs/",
    ]) {
      expect(isSafePublicationUrl(url)).toBe(false);
    }
  });

  it("uses surnames without changing full author names", () => {
    expect(nodeDisplayLabel(data.nodes[0])).toBe("Example");
    expect(data.nodes[0].label).toBe("Alice Maria Example");
    expect(nodeDisplayLabel({ label: "Enrico De Santis" })).toBe("De Santis");
    expect(nodeDisplayLabel({ label: "Cristina Soguero-Ruíz 0002" })).toBe("Soguero-Ruíz");
    expect(nodeDisplayLabel({ label: "M. Rypdal" })).toBe("Rypdal");
    expect(nodeDisplayLabel({ label: "Cher" })).toBe("Cher");
  });

  it("scales visual weight monotonically and clamps extremes", () => {
    expect(nodeSize(1)).toBeGreaterThanOrEqual(9);
    expect(nodeSize(10)).toBeGreaterThan(nodeSize(1));
    expect(nodeSize(10000)).toBe(48);
    expect(nodeSize(1, true)).toBeGreaterThan(nodeSize(10000));
    expect(edgeWidth(10)).toBeGreaterThan(edgeWidth(1));
    expect(edgeWidth(1)).toBe(0.8);
    expect(edgeWidth(10000)).toBe(4.6);
    expect(edgeOpacity(10)).toBeGreaterThan(edgeOpacity(1));
    expect(edgeOpacity(10000)).toBe(0.64);
  });

  it("returns publications shared with the focal author", () => {
    expect(publicationsForNode(data, "b").map((item) => item.id)).toEqual(["p1", "p2"]);
    expect(publicationsForNode(data, "c")).toEqual([]);
    expect(publicationsForNode(data, "a")).toHaveLength(2);
  });

  it("starts on paper unless the reader saved a dark preference", () => {
    expect(resolveTheme(undefined)).toBe("light");
    expect(resolveTheme("dark")).toBe("dark");
    expect(resolveTheme("light")).toBe("light");
    expect(resolveTheme("invalid")).toBe("light");
    expect(communityColor(2, "dark")).not.toBe(communityColor(2, "light"));
  });
});
