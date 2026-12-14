import cytoscape from "cytoscape";
import { describe, expect, it } from "vitest";

import { edgeAppearance, placeLabels, syncGraphAppearance } from "../src/graph-appearance.js";
import { edgeWidth } from "../src/graph-data.js";

const measure = (name, size) => name.length * size * 0.55;
function point(id, community, count, x, y) {
  const node = { id, label: `First ${id}`, community, publication_count: count };
  return { node, x, y, r: 6 };
}

describe("Atlas labels", () => {
  it("reserves space for all communities before placing supplementary names", () => {
    const points = Array.from({ length: 22 }, (_, i) =>
      point(`Person${i}`, i < 12 ? 0 : i - 11, 22 - i, 80 + (i % 4) * 125, 60 + Math.floor(i / 4) * 72),
    );
    const labels = placeLabels(points, 520, 500, [], 1, measure);
    const visible = points.filter(({ node }) => labels.has(node.id));
    expect(new Set(visible.map(({ node }) => node.community)).size).toBe(11);
    expect(labels.has("Person0")).toBe(true);
    expect(labels.size).toBeLessThan(points.length);
  });

  it("tries another author when the top surname is blocked and skips offscreen nodes", () => {
    const points = [
      point("Crowded", 0, 9, 80, 50),
      point("Free", 0, 2, 205, 150),
      point("Panned", 1, 10, -20, 180),
    ];
    const header = { left: 0, right: 170, top: 0, bottom: 110 };
    const labels = placeLabels(points, 320, 240, [header], 1, measure);
    expect([...labels.keys()]).toEqual(["Free"]);
  });

  it("avoids repeating an ambiguous surname", () => {
    const a = point("A", 0, 4, 40, 30);
    const b = point("B", 0, 3, 260, 100);
    a.node.label = "M. Rypdal";
    b.node.label = "K. Rypdal";
    expect([...placeLabels([a, b], 320, 240, [], 1, measure).keys()]).toEqual(["A"]);
  });
});

describe("Atlas appearance", () => {
  it("colors spokes by co-author, regardless of source order, and softens bridges", () => {
    const focal = { is_focal: true, community: 0 };
    const author = { community: 5 };
    const edge = { publication_count: 3 };
    const spoke = edgeAppearance(edge, focal, author);
    expect(spoke.community).toBe(5);
    expect(edgeAppearance(edge, author, focal).community).toBe(5);
    expect(edgeAppearance(edge, author, { community: 6 }).opacity).toBeLessThan(spoke.opacity);
  });

  it("keeps link thickness stable through zoom and fits counts only inside large circles", () => {
    const graph = cytoscape({
      headless: true,
      elements: [
        { data: { id: "a", is_focal: true, monogram: "FMB" } },
        { data: { id: "b", publication_count: 1 } },
        { data: { id: "c", publication_count: 20 } },
        { data: { id: "ab", source: "a", target: "b", publication_count: 1 } },
        { data: { id: "ac", source: "a", target: "c", publication_count: 20 } },
      ],
    });
    const screenWidths = [];
    for (const zoom of [0.6, 1, 2, 4]) {
      graph.zoom(zoom);
      syncGraphAppearance(graph);
      const width = graph.getElementById("ac").data("width") * zoom;
      expect(width).toBeCloseTo(0.8 * edgeWidth(20));
      expect(width).toBeGreaterThan(graph.getElementById("ab").data("width") * zoom);
      expect(graph.getElementById("a").data("inscription")).toBe("FMB");
      expect(graph.getElementById("b").data("inscription")).toBe("");
      screenWidths.push(graph.getElementById("c").data("size") * zoom);
    }
    expect(screenWidths[0]).toBeLessThan(screenWidths.at(-1));
    expect(graph.getElementById("c").data("inscription")).toBe("20");
    graph.destroy();
  });
});
