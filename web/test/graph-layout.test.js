import { describe, expect, it } from "vitest";

import { atlasPositions } from "../src/graph-layout.js";

const nodes = [{ id: "center", is_focal: true, community: 0 }];
for (const [community, count] of [32, 13, 13, 12, 10, 8, 5, 5, 5, 4, 3].entries()) {
  for (let i = 0; i < count; i++) {
    nodes.push({ id: `${community}-${i}`, community, publication_count: i === 0 ? 20 : 1, x: i, y: community });
  }
}

describe("Atlas layout", () => {
  it.each([[320, 400], [390, 642], [1024, 620], [1440, 840]])(
    "keeps nodes inside %i × %i and clear of the header", (width, height) => {
      const obstacles = width < 720 ? [] : [{ left: 0, top: 0, right: 415, bottom: 140 }];
      const positions = atlasPositions(nodes, width, height, obstacles);
      expect(positions.size).toBe(nodes.length);
      for (const { x, y, r } of positions.values()) {
        expect(x - r).toBeGreaterThanOrEqual(0);
        expect(y - r).toBeGreaterThanOrEqual(0);
        expect(x + r).toBeLessThanOrEqual(width);
        expect(y + r).toBeLessThanOrEqual(height);
        for (const obstacle of obstacles) {
          expect(x - r >= obstacle.right || y - r >= obstacle.bottom).toBe(true);
        }
      }
    },
  );

  it("restores the same positions after a drag and does not change the source data", () => {
    const original = structuredClone(nodes);
    const edges = [{ source: "0-3", target: "0-20" }];
    const positions = atlasPositions(nodes, 1280, 740, [], edges);
    const saved = structuredClone(positions);
    positions.get("0-3").y += 75;
    expect(atlasPositions([...nodes].reverse(), 1280, 740, [], edges)).toEqual(saved);
    expect(nodes).toEqual(original);
  });

  it("can place a lone author and additional communities after a refresh", () => {
    const focal = nodes[0];
    expect(atlasPositions([focal], 600, 500).get(focal.id)).toMatchObject({ x: 300, y: 260 });
    const updated = [...nodes, { id: "new", community: 42, publication_count: 1 }];
    expect(atlasPositions(updated, 800, 600).get("new").x).toBeGreaterThan(0);
  });
});
