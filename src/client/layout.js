/**
 * Pure tidy-tree layouts for the infinite canvas.
 *
 * vertical:   roots run left → right by their own last activity; forks grow
 *             downward; siblings run left → right; a parent is centered over
 *             its children and never moves because a child was active.
 * horizontal: roots run top → bottom; forks grow right; siblings top → bottom;
 *             a parent is centered vertically over its children.
 *
 * When `showTurns` is on, every completed turn of every Session is drawn as a
 * read-only turn node in a straight chronological chain under (vertical mode)
 * or to the right of (horizontal mode) its Session. Fork children start after
 * the chain; turns never become roots and never branch.
 */
import { normalizeTurns } from './turns.js';

export const NODE_W = 248;
export const NODE_H = 88;
export const TURN_W = 248;
export const TURN_H = 52;
/** Gap from the Session to its first turn and between consecutive turns. */
export const TURN_CHAIN_GAP = 32;
export const TURN_GAP_X = 28;
export const TURN_GAP_Y = 20;
const FIT_MIN_ZOOM = 0.42;
const TURN_FIT_MIN_ZOOM = 0.28;

const byActivity = (left, right) =>
  Number(left.lastActiveAt || 0) - Number(right.lastActiveAt || 0) ||
  String(left.sessionId).localeCompare(String(right.sessionId));

function sizeOf(node, fallbackW, fallbackH) {
  return {
    w: Number(node?.w) || fallbackW,
    h: Number(node?.h) || fallbackH,
  };
}

/** Expand sessions into flat nodes for the default session-only layout. */
function buildNodes(sessions) {
  return sessions.map((row) => ({
    ...row,
    kind: 'session',
    id: row.sessionId,
    parentId: row.parentSessionId ?? null,
    w: NODE_W,
    h: NODE_H,
  }));
}

/**
 * One straight chain per Session. Turn IDs use their own `turn:` namespace
 * (a crafted Session ID must not alias one); labels/turn order come from the
 * same normalizeTurns used by the canvas turn chain and tests.
 */
function turnNodesFor(session, usedIds, turnW, turnH) {
  let previous = session.id;
  return normalizeTurns(session.boundaries).map((boundary) => {
    let id = `turn:${session.id}:${boundary.turn}`;
    while (usedIds.has(id)) id += '#';
    usedIds.add(id);
    const node = {
      kind: 'turn',
      id,
      sessionId: session.id,
      turn: boundary.turn,
      atSeq: boundary.atSeq,
      label: boundary.label,
      timeLabel: boundary.timeLabel,
      title: boundary.label,
      lastActiveAt: 0,
      parentId: previous,
      w: turnW,
      h: turnH,
    };
    previous = id;
    return node;
  });
}

/**
 * Session tree plus one straight chronological turn chain per Session. In
 * vertical mode the chain runs down from the Session; in horizontal mode it
 * runs right. Fork children and later roots start after the chain, so no two
 * nodes overlap. Every chain link (Session -> T1 -> T2 ...) is a straight edge;
 * only Session -> fork-child links keep the normal curved tree edge.
 */
function layoutWithTurns(rows, mode, options) {
  const { gapX, gapY, nodeW, nodeH, turnW, turnH } = options;
  const sessions = buildNodes(rows).map((node) => ({ ...node, w: nodeW, h: nodeH }));
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const usedIds = new Set(sessions.map((session) => session.id));
  const turnsBySession = new Map();
  const turnNodes = [];
  for (const session of sessions) {
    const turns = turnNodesFor(session, usedIds, turnW, turnH);
    if (turns.length) {
      turnsBySession.set(session.id, turns);
      turnNodes.push(...turns);
    }
  }
  const allNodes = [...sessions, ...turnNodes];
  const allById = new Map(allNodes.map((node) => [node.id, node]));

  const sessionKids = new Map();
  for (const session of sessions) {
    if (!session.parentId || !byId.has(session.parentId)) continue;
    const list = sessionKids.get(session.parentId) ?? [];
    list.push(session);
    sessionKids.set(session.parentId, list);
  }
  for (const list of sessionKids.values()) list.sort(byActivity);
  const roots = sessions
    .filter((session) => !session.parentId || !byId.has(session.parentId))
    .sort(byActivity);

  const metrics = new Map();
  const measure = (session) => {
    const known = metrics.get(session.id);
    if (known) return known;
    const kids = sessionKids.get(session.id) ?? [];
    const turns = turnsBySession.get(session.id) ?? [];
    const childMetrics = kids.map(measure);
    const childrenWidth =
      childMetrics.reduce((sum, item) => sum + item.width, 0) +
      (kids.length > 1 ? gapX * (kids.length - 1) : 0);
    const childrenHeight =
      childMetrics.reduce((sum, item) => sum + item.height, 0) +
      (kids.length > 1 ? gapY * (kids.length - 1) : 0);
    let width;
    let height;
    if (mode === 'horizontal') {
      const chainWidth = turns.length
        ? TURN_CHAIN_GAP + turns.length * turnW + (turns.length - 1) * TURN_GAP_X
        : 0;
      width = nodeW + chainWidth + (childrenWidth ? gapX + childrenWidth : 0);
      height = Math.max(nodeH, turns.length ? turnH : 0, childrenHeight);
    } else {
      const chainHeight = turns.length
        ? TURN_CHAIN_GAP + turns.length * turnH + (turns.length - 1) * TURN_GAP_Y
        : 0;
      width = Math.max(nodeW, turns.length ? turnW : 0, childrenWidth);
      height = nodeH + chainHeight + (childrenHeight ? gapY + childrenHeight : 0);
    }
    const metric = { width, height };
    metrics.set(session.id, metric);
    return metric;
  };

  const positions = new Map();
  if (mode === 'horizontal') {
    const place = (session, left, top, depth) => {
      const metric = metrics.get(session.id) ?? { width: nodeW, height: nodeH };
      const center = top + metric.height / 2;
      positions.set(session.id, { x: left, y: center - nodeH / 2, depth });
      let cursorX = left + nodeW;
      const turns = turnsBySession.get(session.id) ?? [];
      if (turns.length) {
        cursorX += TURN_CHAIN_GAP;
        const chainWidth = turns.length * turnW + (turns.length - 1) * TURN_GAP_X;
        const chainTop = center - turnH / 2;
        for (const [index, turn] of turns.entries()) {
          positions.set(turn.id, {
            x: cursorX + index * (turnW + TURN_GAP_X),
            y: chainTop,
            depth: depth + 1,
          });
        }
        cursorX += chainWidth;
      }
      const kids = sessionKids.get(session.id) ?? [];
      if (kids.length) {
        cursorX += gapX;
        const childHeight =
          kids.reduce((sum, kid) => sum + (metrics.get(kid.id)?.height ?? nodeH), 0) +
          gapY * (kids.length - 1);
        let cursorY = center - childHeight / 2;
        for (const kid of kids) {
          place(kid, cursorX, cursorY, depth + 1);
          cursorY += (metrics.get(kid.id)?.height ?? nodeH) + gapY;
        }
      }
    };
    let cursorY = 0;
    for (const root of roots) {
      const metric = measure(root);
      place(root, 0, cursorY, 0);
      cursorY += metric.height + gapY;
    }
  } else {
    const place = (session, left, top, depth) => {
      const metric = metrics.get(session.id) ?? { width: nodeW, height: nodeH };
      positions.set(session.id, {
        x: left + (metric.width - nodeW) / 2,
        y: top,
        depth,
      });
      let cursorY = top + nodeH;
      const turns = turnsBySession.get(session.id) ?? [];
      if (turns.length) {
        cursorY += TURN_CHAIN_GAP;
        const chainX = left + (metric.width - turnW) / 2;
        for (const [index, turn] of turns.entries()) {
          positions.set(turn.id, {
            x: chainX,
            y: cursorY + index * (turnH + TURN_GAP_Y),
            depth: depth + 1,
          });
        }
        cursorY += turns.length * turnH + (turns.length - 1) * TURN_GAP_Y;
      }
      const kids = sessionKids.get(session.id) ?? [];
      if (kids.length) {
        cursorY += gapY;
        const kidsWidth =
          kids.reduce((sum, kid) => sum + (metrics.get(kid.id)?.width ?? nodeW), 0) +
          gapX * (kids.length - 1);
        let cursorX = left + (metric.width - kidsWidth) / 2;
        for (const kid of kids) {
          place(kid, cursorX, cursorY, depth + 1);
          cursorX += (metrics.get(kid.id)?.width ?? nodeW) + gapX;
        }
      }
    };
    let cursorX = 0;
    for (const root of roots) {
      const metric = measure(root);
      place(root, cursorX, 0, 0);
      cursorX += metric.width + gapX;
    }
  }

  // Session -> first turn and each turn -> next turn are straight chain links.
  // Session -> fork-child links remain curved tree edges.
  const edges = [];
  for (const node of allNodes) {
    if (!node.parentId || !allById.has(node.parentId)) continue;
    const from = positions.get(node.parentId);
    const to = positions.get(node.id);
    if (!from || !to) continue;
    const fromNode = allById.get(node.parentId);
    const isTurn = node.kind === 'turn';
    edges.push({
      from: node.parentId,
      to: node.id,
      kind: isTurn ? 'turn' : 'session',
      straight: isTurn,
      fromPos: from,
      toPos: to,
      fromW: fromNode?.w ?? nodeW,
      fromH: fromNode?.h ?? nodeH,
      toW: node.w,
      toH: node.h,
      toKind: node.kind,
    });
  }

  const nodes = allNodes.map((node) => ({
    ...node,
    ...(positions.get(node.id) ?? { x: 0, y: 0, depth: 0 }),
  }));
  let maxX = 0;
  let maxY = 0;
  for (const node of nodes) {
    const { w, h } = sizeOf(node, nodeW, nodeH);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  return {
    nodes,
    edges,
    roots: roots.map((session) => session.sessionId),
    width: maxX,
    height: maxY,
    nodeW,
    nodeH,
    mode,
    showTurns: true,
  };
}
export function buildLayout(sessions, mode = 'vertical', opts = {}) {
  const rows = Array.isArray(sessions) ? sessions : [];
  const gapX = opts.gapX ?? (mode === 'horizontal' ? 96 : 44);
  const gapY = opts.gapY ?? (mode === 'horizontal' ? 46 : 78);
  const nodeW = opts.nodeW ?? NODE_W;
  const nodeH = opts.nodeH ?? NODE_H;
  if (opts.showTurns) {
    return layoutWithTurns(rows, mode, {
      gapX,
      gapY,
      nodeW,
      nodeH,
      turnW: opts.turnW ?? TURN_W,
      turnH: opts.turnH ?? TURN_H,
    });
  }

  const allNodes = buildNodes(rows).map((node) => ({
    ...node,
    w: node.w === NODE_W ? nodeW : node.w,
    h: node.h === NODE_H ? nodeH : node.h,
  }));
  const byId = new Map(allNodes.map((node) => [node.id, node]));
  const children = new Map();
  for (const node of allNodes) {
    if (!node.parentId || !byId.has(node.parentId)) continue;
    const list = children.get(node.parentId) ?? [];
    list.push(node);
    children.set(node.parentId, list);
  }
  for (const list of children.values()) list.sort(byActivity);
  const roots = allNodes
    .filter((node) => !node.parentId || !byId.has(node.parentId))
    .sort(byActivity);

  const positions = new Map();

  if (mode === 'horizontal') {
    // Subtree height drives the vertical cursor; depth drives x.
    const heights = new Map();
    const measure = (node) => {
      const kids = children.get(node.id) ?? [];
      const { h } = sizeOf(node, nodeW, nodeH);
      const own = kids.length === 0
        ? h
        : kids.reduce((sum, kid) => sum + measure(kid), 0) + gapY * (kids.length - 1);
      const value = Math.max(h, own);
      heights.set(node.id, value);
      return value;
    };
    const place = (node, depth, top) => {
      const kids = children.get(node.id) ?? [];
      const { h } = sizeOf(node, nodeW, nodeH);
      const span = heights.get(node.id) ?? h;
      const center = top + span / 2;
      positions.set(node.id, {
        x: depth * (nodeW + gapX),
        y: center - h / 2,
        depth,
      });
      let cursor = top;
      for (const kid of kids) {
        const kidSpan = heights.get(kid.id) ?? sizeOf(kid, nodeW, nodeH).h;
        place(kid, depth + 1, cursor);
        cursor += kidSpan + gapY;
      }
    };
    let cursor = 0;
    for (const root of roots) {
      const span = measure(root);
      place(root, 0, cursor);
      cursor += span + gapY;
    }
  } else {
    // Subtree width drives the horizontal cursor; depth drives y.
    const widths = new Map();
    const measure = (node) => {
      const kids = children.get(node.id) ?? [];
      const { w } = sizeOf(node, nodeW, nodeH);
      const own = kids.length === 0
        ? w
        : kids.reduce((sum, kid) => sum + measure(kid), 0) + gapX * (kids.length - 1);
      const value = Math.max(w, own);
      widths.set(node.id, value);
      return value;
    };
    const place = (node, depth, left) => {
      const kids = children.get(node.id) ?? [];
      const { w, h } = sizeOf(node, nodeW, nodeH);
      const span = widths.get(node.id) ?? w;
      const center = left + span / 2;
      positions.set(node.id, {
        x: center - w / 2,
        y: depth * (nodeH + gapY),
        depth,
      });
      let cursor = left;
      for (const kid of kids) {
        const kidSpan = widths.get(kid.id) ?? sizeOf(kid, nodeW, nodeH).w;
        place(kid, depth + 1, cursor);
        cursor += kidSpan + gapX;
      }
    };
    let cursor = 0;
    for (const root of roots) {
      const span = measure(root);
      place(root, 0, cursor);
      cursor += span + gapX;
    }
  }

  const edges = [];
  for (const node of allNodes) {
    if (!node.parentId || !byId.has(node.parentId)) continue;
    const from = positions.get(node.parentId);
    const to = positions.get(node.id);
    if (!from || !to) continue;
    const fromNode = byId.get(node.parentId);
    edges.push({
      from: node.parentId,
      to: node.id,
      fromPos: from,
      toPos: to,
      fromW: fromNode?.w ?? nodeW,
      fromH: fromNode?.h ?? nodeH,
      toW: node.w,
      toH: node.h,
      toKind: node.kind,
    });
  }

  const nodes = allNodes.map((node) => ({
    ...node,
    ...(positions.get(node.id) ?? { x: 0, y: 0, depth: 0 }),
  }));
  let maxX = 0;
  let maxY = 0;
  for (const node of nodes) {
    const { w, h } = sizeOf(node, nodeW, nodeH);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  return {
    nodes,
    edges,
    roots: roots.map((row) => row.sessionId),
    width: maxX,
    height: maxY,
    nodeW,
    nodeH,
    mode,
  };
}

export function edgePath(edge, mode = 'vertical') {
  const { fromPos, toPos } = edge;
  const fromW = Number(edge.fromW) || NODE_W;
  const fromH = Number(edge.fromH) || NODE_H;
  const toW = Number(edge.toW) || NODE_W;
  const toH = Number(edge.toH) || NODE_H;
  if (edge.straight) {
    if (mode === 'horizontal') {
      return `M ${fromPos.x + fromW} ${fromPos.y + fromH / 2} L ${toPos.x} ${toPos.y + toH / 2}`;
    }
    return `M ${fromPos.x + fromW / 2} ${fromPos.y + fromH} L ${toPos.x + toW / 2} ${toPos.y}`;
  }
  if (mode === 'horizontal') {
    const x1 = fromPos.x + fromW;
    const y1 = fromPos.y + fromH / 2;
    const x2 = toPos.x;
    const y2 = toPos.y + toH / 2;
    const mid = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
  }
  const x1 = fromPos.x + fromW / 2;
  const y1 = fromPos.y + fromH;
  const x2 = toPos.x + toW / 2;
  const y2 = toPos.y;
  const mid = (y1 + y2) / 2;
  return `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`;
}

/** Bounds of a node subset, used by fit and “latest”. */
export function boundsOf(nodes, nodeW = NODE_W, nodeH = NODE_H) {
  if (!Array.isArray(nodes) || nodes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const { w, h } = sizeOf(node, nodeW, nodeH);
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * Choose the initial viewport. Narrow panels show only the most recent root
 * subtree; wide panels show more. This is what keeps a 57% zoom from making
 * every title unreadable on first paint.
 */
export function fitSelection(layout, viewport, mode = 'vertical', opts = {}) {
  if (!layout.nodes.length) return { x: 0, y: 0, z: 1 };
  const width = Math.max(320, viewport.width || 900);
  const narrow = width < 700;
  const medium = width < 980;
  const rootIds = new Set(layout.roots);
  const roots = layout.nodes
    .filter((node) => (node.kind ?? 'session') === 'session' && rootIds.has(node.id))
    .sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0));
  const keep = narrow ? 1 : medium ? 3 : 4;
  const byId = new Map(layout.nodes.map((node) => [node.id, node]));
  const children = new Map();
  for (const node of layout.nodes) {
    const parent = node.parentId ?? node.parentSessionId ?? null;
    if (!parent || !byId.has(parent)) continue;
    const list = children.get(parent) ?? [];
    list.push(node);
    children.set(parent, list);
  }
  const keepIds = new Set();
  const walk = (node) => {
    if (!node || keepIds.has(node.id)) return;
    keepIds.add(node.id);
    for (const child of children.get(node.id) ?? []) walk(child);
  };
  for (const root of roots.slice(0, keep)) walk(root);
  let nodes = layout.nodes.filter((node) => keepIds.has(node.id));
  if (nodes.length === 0) nodes = layout.nodes;
  const padding = narrow ? 18 : 48;
  const availableW = Math.max(120, width - padding * 2);
  const bounds = boundsOf(nodes, layout.nodeW, layout.nodeH);
  const top = mode === 'horizontal' ? 28 : narrow ? 18 : 72;
  const bottomReserve = opts.bottomReserve ?? (narrow ? 250 : 230);
  const availableH = Math.max(120, (viewport.height || 800) - top - bottomReserve);
  const z = clamp(
    Math.min(availableW / Math.max(1, bounds.width), availableH / Math.max(1, bounds.height)),
    layout.showTurns ? TURN_FIT_MIN_ZOOM : FIT_MIN_ZOOM,
    1.18,
  );
  const x = -bounds.minX * z + (width - bounds.width * z) / 2;
  const y = top - bounds.minY * z;
  return { x, y, z };
}

/** Center one node in the viewport without changing zoom. */
export function centerOn(node, viewport, z, nodeW = NODE_W, nodeH = NODE_H) {
  const { w, h } = sizeOf(node, nodeW, nodeH);
  return {
    x: (viewport.width || 900) / 2 - (node.x + w / 2) * z,
    y: (viewport.height || 700) / 2 - (node.y + h / 2) * z,
    z,
  };
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
