import cytoscape from "cytoscape";

import {
  communityColor,
  nodeDisplayLabel,
  publicationsForNode,
  resolveTheme,
  validateGraphData,
} from "./graph-data.js";
import {
  edgeAppearance,
  graphStyles,
  placeLabels,
  syncEdgeCurves,
  syncGraphAppearance,
} from "./graph-appearance.js";
import { atlasPositions } from "./graph-layout.js";
import { renderSourceStatus } from "./source-status.js";
import "./styles.css";

const app = document.querySelector("#app");
const stage = document.querySelector(".graph-stage");
const labels = document.querySelector("#labels");
const tooltip = document.querySelector("#tooltip");
const details = document.querySelector("#details");
const closeDetails = document.querySelector("#details-close");
const sourceStatus = document.querySelector("#source-status");
const themeButton = document.querySelector("#theme-button");
const index = document.querySelector("#author-index");
const search = index.querySelector("input");
const matches = document.querySelector("#matches");
const findButton = document.querySelector("#find");
const textMeasurer = document.createElement("canvas").getContext("2d");

let graph;
let graphData;
let authors;
let selectedNode;
let previewedNode;
let basePositions;
const dragged = new Map();
const labelButtons = new Map();
let labelFrame;
let activeTheme = resolveTheme(readStoredTheme());

applyTheme(activeTheme);
void initialize();

async function initialize() {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}data/graph.json`);
    if (!response.ok) throw new Error(`The graph data request returned ${response.status}.`);
    graphData = validateGraphData(await response.json());
    authors = new Map(graphData.nodes.map((node) => [node.id, node]));
    renderMetadata();
    graph = createGraph();
    fitAtlas();
    bindGraphEvents();
    bindIndex();
    new ResizeObserver(() => fitAtlas()).observe(stage);
    document.querySelector("#loading").hidden = true;
  } catch (error) {
    document.querySelector("#loading").hidden = true;
    document.querySelector("#error").hidden = false;
    document.querySelector("#error-message").textContent = error instanceof Error ? error.message : String(error);
  }
}

function renderMetadata() {
  const { meta } = graphData;
  const focal = authors.get(meta.focal_author_id);
  const title = document.querySelector("#page-title");
  const family = document.createElement("em");
  family.textContent = nodeDisplayLabel(focal);
  title.replaceChildren(focal.label.slice(0, focal.label.lastIndexOf(family.textContent)), family);
  document.title = `${focal.label} · Co-author network`;
  document.querySelector("#years").textContent = meta.year_range.join("–");
  document.querySelector("#graph-summary").textContent = `${meta.coauthor_count} co-authors`;
  const papers = document.querySelector("#all-papers");
  papers.textContent = `${meta.publication_count} publications`;
  papers.hidden = false;
  papers.onclick = () => selectAuthor(focal.id);
  renderSourceStatus(sourceStatus, meta);
}

function createGraph() {
  const nodes = graphData.nodes.map((node) => ({
    data: {
      ...node,
      monogram: node.label.split(/\s+/).map((part) => part[0]).join("").slice(0, 3),
      size: 10,
      font_size: 12,
      inscription: "",
    },
    position: { x: node.x, y: node.y },
  }));
  const edges = graphData.edges.map((edge) => ({
    data: {
      ...edge,
      ...edgeAppearance(edge, authors.get(edge.source), authors.get(edge.target)),
    },
  }));
  return cytoscape({
    container: document.querySelector("#cy"),
    elements: { nodes, edges },
    layout: { name: "preset", fit: false },
    minZoom: 0.6,
    maxZoom: 4,
    boxSelectionEnabled: false,
    autounselectify: true,
    style: graphStyles(activeTheme),
  });
}

function reservedAreas() {
  const origin = stage.getBoundingClientRect();
  return [...app.querySelectorAll(".identity, .toolbar")].flatMap((element) => {
    const box = element.getBoundingClientRect();
    if (!box.width || box.bottom <= origin.top) return [];
    return [{
      left: box.left - origin.left - 10, top: box.top - origin.top - 10,
      right: box.right - origin.left + 10, bottom: box.bottom - origin.top + 10,
    }];
  });
}

function fitAtlas(reset = false) {
  if (!stage.clientWidth || !stage.clientHeight) return;
  graph.resize();
  const width = graph.width();
  const height = graph.height();
  basePositions = atlasPositions(graphData.nodes, width, height, reservedAreas(), graphData.edges);
  if (reset) dragged.clear();
  graph.batch(() => {
    graph.viewport({ zoom: 1, pan: { x: 0, y: 0 } });
    graph.nodes().positions((node) => {
      const { x, y } = basePositions.get(node.id());
      const move = dragged.get(node.id());
      return move ? { x: x + move.x * width, y: y + move.y * height } : { x, y };
    });
    syncEdgeCurves(graph.edges());
    syncGraphAppearance(graph);
  });
  scheduleLabels();
}

function scheduleLabels() {
  labelFrame ??= requestAnimationFrame(() => {
    labelFrame = undefined;
    const points = graph.nodes().map((node) => ({
      node: node.data(),
      ...node.renderedPosition(),
      r: node.renderedWidth() / 2,
    }));
    const layout = placeLabels(points, graph.width(), graph.height(), reservedAreas(), graph.zoom(),
      (text, size, weight) => {
        textMeasurer.font = `${weight} ${size}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
        return textMeasurer.measureText(text).width;
      });
    for (const [id, button] of labelButtons) {
      if (!layout.has(id)) {
        button.remove();
        labelButtons.delete(id);
      }
    }
    for (const [id, { x, y, size, weight, leader }] of layout) {
      if (!labelButtons.has(id)) {
        const button = authorLabel(graph.getElementById(id));
        labelButtons.set(id, button);
        labels.append(button);
      }
      const button = labelButtons.get(id);
      button.style.left = `${x}px`;
      button.style.top = `${y}px`;
      button.style.fontSize = `${size}px`;
      button.style.fontWeight = weight;
      if (leader) {
        const line = button.firstElementChild ?? button.appendChild(document.createElement("i"));
        line.style.width = `${leader.length}px`;
        line.style.transform = `translate(${leader.x}px, ${leader.y}px) rotate(${leader.angle}rad)`;
      } else {
        button.firstElementChild?.remove();
      }
    }
  });
}

function authorLabel(node) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = nodeDisplayLabel(node.data());
  button.setAttribute("aria-label", node.data("label"));
  button.dataset.community = node.data("community");
  button.classList.toggle("muted", node.hasClass("muted"));
  // Opening the papers panel can move a label under a stationary pointer.
  button.onpointermove = (event) => {
    if (event.pointerType !== "touch") preview(node, node.renderedPosition());
  };
  button.onmouseleave = endPreview;
  button.onclick = () => selectAuthor(node.id());
  return button;
}

function zoomBy(factor) {
  const level = Math.max(graph.minZoom(), Math.min(graph.maxZoom(), graph.zoom() * factor));
  graph.zoom({ level, renderedPosition: { x: graph.width() / 2, y: graph.height() / 2 } });
}

function bindGraphEvents() {
  graph.on("zoom", () => syncGraphAppearance(graph));
  graph.on("pan zoom drag", () => {
    tooltip.hidden = true;
    scheduleLabels();
  });
  graph.on("drag", "node", ({ target }) => syncEdgeCurves(target.connectedEdges()));
  graph.on("dragfree", "node", ({ target }) => {
    const original = basePositions.get(target.id());
    dragged.set(target.id(), {
      x: (target.position("x") - original.x) / graph.width(),
      y: (target.position("y") - original.y) / graph.height(),
    });
    endPreview();
  });
  graph.on("mouseover", "node", (event) => preview(event.target, event.renderedPosition));
  graph.on("mouseout", "node", endPreview);
  graph.on("tap", "node", (event) => selectAuthor(event.target.id()));
  graph.on("tap", (event) => {
    if (event.target === graph) clearSelection();
  });
  document.querySelector("#zoom-in").onclick = () => zoomBy(1.28);
  document.querySelector("#zoom-out").onclick = () => zoomBy(1 / 1.28);
  document.querySelector("#reset-button").onclick = () => {
    clearSelection();
    fitAtlas(true);
  };
  closeDetails.onclick = clearSelection;
  document.addEventListener("pointerdown", (event) => {
    if (!sourceStatus.contains(event.target)) sourceStatus.open = false;
  });
  document.addEventListener("keydown", (event) => {
    if (index.open || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      if (sourceStatus.open) sourceStatus.open = false;
      else clearSelection();
    } else if (event.key === "/") {
      event.preventDefault();
      findButton.click();
    }
  });
}

function highlight(node) {
  graph.batch(() => {
    graph.elements().removeClass("muted focused selected");
    if (!node) return;
    const neighborhood = node.closedNeighborhood();
    graph.elements().difference(neighborhood).addClass("muted");
    neighborhood.edges().addClass("focused");
    if (node === selectedNode) node.addClass("selected");
  });
  for (const [id, button] of labelButtons) {
    button.classList.toggle("muted", graph.getElementById(id).hasClass("muted"));
  }
}

function preview(node, position) {
  if (previewedNode === node && !tooltip.hidden) return;
  previewedNode = node;
  highlight(node);
  const count = node.data("publication_count");
  document.querySelector("#tooltip-name").textContent = node.data("label");
  document.querySelector("#tooltip-count").textContent = `${count} ${count === 1 ? "paper" : "papers"}`;
  tooltip.hidden = false;
  const left = position.x + tooltip.offsetWidth + 20 > graph.width()
    ? position.x - tooltip.offsetWidth - 16 : position.x + 16;
  const top = position.y - tooltip.offsetHeight - 14;
  tooltip.style.left = `${Math.max(4, left)}px`;
  tooltip.style.top = `${top < 0 ? position.y + 14 : top}px`;
}

function endPreview() {
  previewedNode = undefined;
  tooltip.hidden = true;
  highlight(selectedNode);
}

function selectAuthor(id) {
  selectedNode = graph.getElementById(id);
  sourceStatus.open = false;
  endPreview();
  const author = authors.get(id);
  const publications = publicationsForNode(graphData, id);
  const years = publications.map((publication) => publication.year);
  const timespan = years.length ? [...new Set([Math.min(...years), Math.max(...years)])].join("–") : "";
  document.querySelector("#details-heading").textContent = author.is_focal ? "Publications" : "Shared papers";
  document.querySelector("#details-name").textContent = author.label;
  document.querySelector("#details-summary").textContent =
    `${publications.length} ${publications.length === 1 ? "paper" : "papers"} · ${timespan}`;
  const list = document.querySelector("#publication-list");
  list.replaceChildren(...publications.map(publicationItem));
  list.scrollTop = 0;
  app.classList.add("reading");
  details.hidden = false;
  closeDetails.focus({ preventScroll: true });
}

function clearSelection() {
  const id = selectedNode?.id();
  selectedNode = undefined;
  endPreview();
  details.hidden = true;
  app.classList.remove("reading");
  if (id) (labelButtons.get(id) ?? findButton).focus({ preventScroll: true });
}

function publicationItem(publication) {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = publication.url;
  link.target = "_blank";
  link.rel = "noreferrer";
  for (const [type, text] of [
    ["title", publication.title],
    ["meta", `${publication.year} · ${publication.venue}`],
    ["authors", publication.author_ids.map((id) => authors.get(id).label).join(", ")],
  ]) {
    const span = document.createElement("span");
    span.className = `publication-${type}`;
    span.textContent = text;
    link.append(span);
  }
  item.append(link);
  return item;
}

function normalize(text) {
  return text.toLowerCase().normalize("NFD").replace(/\p{Mark}/gu, "").replaceAll("ø", "o");
}

function bindIndex() {
  const ranked = graphData.nodes.filter((author) => !author.is_focal)
    .sort((a, b) => b.publication_count - a.publication_count || a.label.localeCompare(b.label));
  function renderMatches() {
    const query = normalize(search.value.trim());
    matches.replaceChildren();
    for (const author of ranked) {
      if (!normalize(author.label).includes(query)) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.style.setProperty("--group", communityColor(author.community, activeTheme));
      const count = document.createElement("small");
      count.textContent = author.publication_count;
      button.append(author.label, count);
      button.onmouseenter = () => highlight(graph.getElementById(author.id));
      button.onmouseleave = endPreview;
      button.onclick = () => {
        index.close();
        selectAuthor(author.id);
      };
      matches.append(button);
    }
    if (!matches.childElementCount) {
      const empty = document.createElement("p");
      empty.textContent = "No matching authors";
      matches.append(empty);
    }
    matches.scrollTop = 0;
  }
  findButton.onclick = () => {
    sourceStatus.open = false;
    search.value = "";
    renderMatches();
    index.showModal();
  };
  search.oninput = renderMatches;
  search.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      matches.querySelector("button")?.click();
    }
  };
  document.querySelector("#index-close").onclick = () => index.close();
  index.onclose = endPreview;
  index.onclick = (event) => {
    if (event.target === index && event.clientX < index.getBoundingClientRect().left) index.close();
  };
}

function applyTheme(theme) {
  activeTheme = theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#20211e" : "#faf8f1";
  themeButton.setAttribute("aria-label", theme === "dark" ? "Switch to paper theme" : "Switch to dark theme");
  if (graph) graph.style(graphStyles(theme));
}

themeButton.onclick = () => {
  applyTheme(activeTheme === "dark" ? "light" : "dark");
  try {
    localStorage.setItem("coauthors-theme", activeTheme);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
};

function readStoredTheme() {
  try {
    return localStorage.getItem("coauthors-theme");
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    return undefined;
  }
}
