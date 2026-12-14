import { communityColor, edgeOpacity, edgeWidth, nodeDisplayLabel, nodeSize } from "./graph-data.js";
import { atlasScale } from "./graph-layout.js";

export function graphStyles(theme) {
  const dark = theme === "dark";
  const paper = dark ? "#20211e" : "#faf8f1";
  const ink = dark ? "#f4f0e4" : "#242420";
  return [
    {
      selector: "node",
      style: {
        width: "data(size)",
        height: "data(size)",
        "background-color": (node) => communityColor(node.data("community"), theme),
        "border-width": 1,
        "border-color": paper,
        label: "data(inscription)",
        color: dark ? "#161714" : "#ffffff",
        "font-family": "Helvetica Neue, Helvetica, Arial, sans-serif",
        "font-size": "data(font_size)",
        "font-weight": 500,
        "text-valign": "center",
        "overlay-opacity": 0,
      },
    },
    {
      selector: "node[?is_focal]",
      style: {
        "background-color": ink,
        color: paper,
        "font-family": "Times New Roman, Times, serif",
        "font-style": "italic",
        "font-weight": 400,
        "border-width": 3,
        "outline-width": 1,
        "outline-color": ink,
        "z-index": 10,
      },
    },
    {
      selector: "edge",
      style: {
        width: "data(width)",
        "line-color": (edge) => edge.data("bridge")
          ? (dark ? "#b8b6ab" : "#65645e")
          : communityColor(edge.data("community"), theme),
        "curve-style": "unbundled-bezier",
        "control-point-distances": "data(bend)",
        opacity: "data(opacity)",
        "overlay-opacity": 0,
        events: "no",
      },
    },
    { selector: "node.muted", style: { opacity: 0.18 } },
    { selector: "edge.muted", style: { opacity: 0.045 } },
    { selector: "edge.focused", style: { opacity: 0.9 } },
    {
      selector: "node.selected",
      style: { "outline-width": 1.5, "outline-offset": 2, "outline-color": ink },
    },
  ];
}

export function edgeAppearance(edge, source, target) {
  const spoke = source.is_focal || target.is_focal;
  const bridge = !spoke && source.community !== target.community;
  const count = edge.publication_count;
  return {
    community: target.is_focal ? source.community : target.community,
    bridge,
    curvature: spoke ? (source.is_focal ? 0.12 : -0.12) : 0.065,
    opacity: edgeOpacity(count) * (bridge ? 0.58 : spoke ? 0.92 : 1.45),
    width: edgeWidth(count),
    bend: 0,
  };
}

export function syncGraphAppearance(graph) {
  const zoom = graph.zoom();
  const scale = atlasScale(graph.width(), graph.height());
  graph.batch(() => {
    graph.nodes().forEach((node) => {
      const data = node.data();
      const diameter = nodeSize(data.publication_count, data.is_focal) * scale * zoom ** 0.6;
      const fontSize = Math.max(12, Math.min(data.is_focal ? 24 : 15, diameter * 0.31));
      const showCount = data.publication_count >= 10 && diameter >= fontSize * 1.8;
      node.data({
        size: diameter / zoom,
        font_size: fontSize / zoom,
        inscription: data.is_focal ? data.monogram : showCount ? String(data.publication_count) : "",
      });
    });
    graph.edges().forEach((edge) => {
      edge.data("width", edgeWidth(edge.data("publication_count")) * Math.max(0.8, scale) / zoom);
    });
  });
}

export function syncEdgeCurves(edges) {
  edges.forEach((edge) => {
    const a = edge.source().position();
    const b = edge.target().position();
    edge.data("bend", Math.hypot(b.x - a.x, b.y - a.y) * edge.data("curvature"));
  });
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

// Pick a representative with space for a surname in every visible community
// before spending the remaining space on other frequent collaborators.
export function placeLabels(points, width, height, obstacles, zoom, measure) {
  const occupied = [...obstacles];
  const labels = new Map();
  const names = new Set();
  const groups = new Map();
  const candidates = points.filter(({ x, y, r, node }) => {
    const pad = r + (node.is_focal ? 6 : 1.5);
    occupied.push({ left: x - pad, right: x + pad, top: y - pad, bottom: y + pad });
    return !node.is_focal && x >= 0 && x <= width && y >= 0 && y <= height;
  });
  candidates.sort((a, b) => b.node.publication_count - a.node.publication_count || a.node.id.localeCompare(b.node.id));
  for (const point of candidates) {
    const group = point.node.community;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(point);
  }

  function place({ node, x, y, r }, gap = 6) {
    const text = nodeDisplayLabel(node);
    if (names.has(text)) return false;
    const base = node.publication_count >= 13 ? 15.3 : node.publication_count >= 6 ? 13.6 : 12.5;
    const size = Math.max(width < 460 ? 11 : 12, Math.min(19, base * Math.min(1.16, width / 950) * Math.pow(zoom, 0.22)));
    const weight = node.publication_count >= 10 ? 500 : 400;
    const half = measure(text, size, weight) / 2;
    const dx = (r + gap + half) * (x < width / 2 ? -1 : 1);
    const dy = (r + gap + size * 0.55) * (y < height / 2 ? -1 : 1);
    const offsets = [[0, dy], [dx, 0], [0, -dy], [-dx, 0]];
    for (const direction of [1, -1]) {
      for (const shift of [0.36, -0.36, 0.73, -0.73, 1, -1]) {
        offsets.push([half * shift, dy * direction]);
      }
      offsets.push([dx, dy * direction * 0.6], [-dx, dy * direction * 0.6]);
    }
    for (const [u, v] of offsets) {
      const cx = x + u;
      const cy = y + v;
      const box = {
        left: cx - half - 2, right: cx + half + 2,
        top: cy - size * 0.58 - 1.5, bottom: cy + size * 0.58 + 1.5,
      };
      if (box.left < 5 || box.top < 5 || box.right > width - 5 || box.bottom > height - 5) continue;
      if (occupied.some((other) => overlaps(box, other))) continue;
      occupied.push(box);
      names.add(text);
      const label = { x: cx, y: cy, size, weight };
      if (gap > 6) {
        const length = Math.hypot(u, v);
        const untilText = Math.min(half / Math.abs(u), size * 0.58 / Math.abs(v)) * length;
        label.leader = {
          length: length - r - untilText - 4,
          x: -u * untilText / length,
          y: -v * untilText / length,
          angle: Math.atan2(-v, -u),
        };
      }
      labels.set(node.id, label);
      return true;
    }
    return false;
  }

  for (const group of groups.values()) {
    // A short leader line keeps a crowded group identifiable on narrow screens.
    for (const gap of [6, 10, 14, 18, 22, 28, 34, 40, 46, 54, 62, 70]) {
      if (group.some((point) => place(point, gap))) break;
    }
  }
  const budget = Math.round(Math.max(13, Math.min(22, width / 57)) * zoom);
  for (const point of candidates) {
    if (labels.size >= budget) break;
    place(point);
  }
  return labels;
}
