import { nodeSize } from "./graph-data.js";

// Relative centers and radii of the Atlas clusters, largest community first.
// The space above the left-hand clusters is reserved for the masthead.
const regions = [
  [0.62, 0.25, 0.35, 0.19],
  [0.75, 0.64, 0.2, 0.17],
  [0.46, 0.82, 0.13, 0.15],
  [0.255, 0.48, 0.2, 0.15],
  [0.2, 0.79, 0.15, 0.16],
  [0.16, 0.28, 0.12, 0.07],
  [0.68, 0.87, 0.09, 0.09],
  [0.61, 0.49, 0.05, 0.07],
  [0.87, 0.87, 0.06, 0.07],
  [0.16, 0.63, 0.05, 0.06],
  [0.73, 0.46, 0.05, 0.06],
];
const goldenAngle = Math.PI * (3 - Math.sqrt(5));
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

export function atlasScale(width, height) {
  return clamp(Math.min(width / 920, height / 550), 0.62, 1.28);
}

function region(index, count) {
  if (count >= 8 && index < regions.length) return regions[index];
  // For smaller networks and additional communities, distribute centers around the hub.
  const angle = count < 8 ? (index * 2 * Math.PI) / count : index * goldenAngle;
  const radius = 0.32 / Math.sqrt(count);
  return [0.5 + 0.32 * Math.cos(angle), 0.52 + 0.32 * Math.sin(angle), radius, radius];
}

function constrain(point, width, height, obstacles) {
  const margin = point.r + Math.min(24, width * 0.028, height * 0.04);
  // Allow a surname above or below the outermost node on a narrow screen.
  const vertical = Math.max(margin, point.r + Math.min(27, height * 0.1));
  point.x = clamp(point.x, margin, width - margin);
  point.y = clamp(point.y, vertical, height - vertical);
  for (const { left, top, right, bottom } of obstacles) {
    const pad = point.r + 6;
    if (point.x > left - pad && point.x < right + pad && point.y > top - pad && point.y < bottom + pad) {
      point.y = Math.min(bottom + pad, height - vertical);
    }
  }
}

// Co-authors with the same paper count have equal priority. Exchange their
// slots when doing so brings them closer to the people they publish with.
function shortenLinks(groups, positions, edges) {
  const peers = new Map([...positions.keys()].map((id) => [id, []]));
  for (const { source, target } of edges) {
    peers.get(source).push(target);
    peers.get(target).push(source);
  }
  function cost(id, point, skip) {
    let length = 0;
    for (const peer of peers.get(id)) {
      if (peer === skip) continue;
      const other = positions.get(peer);
      length += Math.hypot(point.x - other.x, point.y - other.y);
    }
    return length;
  }
  for (const group of groups.values()) {
    for (let i = 0; i < group.length; i++) {
      const a = group[i];
      for (let j = i + 1; j < group.length; j++) {
        const b = group[j];
        if (b.publication_count !== a.publication_count) break;
        const p = positions.get(a.id);
        const q = positions.get(b.id);
        if (cost(a.id, q, b.id) + cost(b.id, p, a.id) < cost(a.id, p, b.id) + cost(b.id, q, a.id)) {
          positions.set(a.id, q);
          positions.set(b.id, p);
        }
      }
    }
  }
}

export function atlasPositions(nodes, width, height, obstacles = [], edges = []) {
  const scale = atlasScale(width, height);
  const groups = new Map();
  const positions = new Map();
  for (const node of nodes) {
    if (node.is_focal) {
      positions.set(node.id, { x: width / 2, y: height * 0.52, r: nodeSize(0, true) * scale / 2 + 4 });
      continue;
    }
    if (!groups.has(node.community)) groups.set(node.community, []);
    groups.get(node.community).push(node);
  }

  // Use a sunflower spiral, with the most frequent collaborators toward the
  // center. The generated layout breaks symmetry across the communities.
  const clusters = [...groups.entries()].sort(([a], [b]) => a - b);
  clusters.forEach(([, members], index) => {
    const [cx, cy, rx, ry] = region(index, clusters.length);
    members.sort((a, b) => b.publication_count - a.publication_count || a.id.localeCompare(b.id));
    members.forEach((node, rank) => {
      const angle = (rank + index) * goldenAngle + 0.19 * Math.atan2(node.y ?? 0, node.x ?? 0);
      const distance = (rank / Math.max(1, members.length - 1)) ** 0.38;
      positions.set(node.id, {
        x: width * (cx + rx * distance * Math.cos(angle)),
        y: height * (cy + ry * distance * Math.sin(angle)),
        r: nodeSize(node.publication_count) * scale / 2,
      });
    });
  });

  // Relax overlaps in screen coordinates so a resize never flattens the circles.
  const points = [...positions.values()];
  const gap = Math.min(30 * scale, 0.45 * Math.sqrt(width * height / points.length));
  for (let pass = 0; pass < 30; pass++) {
    let moved = false;
    for (const point of points) constrain(point, width, height, obstacles);
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      for (let j = i + 1; j < points.length; j++) {
        const b = points[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const target = a.r + b.r + gap;
        if (dx * dx + dy * dy >= target * target) continue;
        const distance = Math.hypot(dx, dy);
        const push = (target - distance) / 2;
        const x = distance ? push * dx / distance : push;
        const y = distance ? push * dy / distance : 0;
        a.x += x;
        a.y += y;
        b.x -= x;
        b.y -= y;
        if (push > 0.1) moved = true;
      }
    }
    if (!moved) break;
  }
  for (const point of points) constrain(point, width, height, obstacles);
  if (edges.length) shortenLinks(groups, positions, edges);
  return positions;
}
