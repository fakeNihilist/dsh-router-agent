/**
 * Pure tidy-tree layouts for the infinite canvas.
 *
 * vertical:   roots run left → right by their own last activity; forks grow
 *             downward; siblings run left → right; a parent is centered over
 *             its children and never moves because a child was active.
 * horizontal: roots run top → bottom; forks grow right; siblings top → bottom;
 *             a parent is centered vertically over its children.
 *
 * When `showTurns` is on, every completed turn boundary of a Session is laid
 * out as a smaller read-only node (kind: 'turn') ordered by turn. Turn nodes
 * never become roots and the Session's fork children stay direct children of
 * the Session. To keep a long Session from becoming one unbounded row/column,
 * turns are wrapped into a bounded grid band: below the Session in vertical
 * mode, to its right in horizontal mode. Fork children start after the band.
 */
export const NODE_W = 248;
export const NODE_H = 88;
export const TURN_W = 248;
export const TURN_H = 52;

/** Gaps inside a wrapped turn band. */
const TURN_GAP_X = 20;
const TURN_GAP_Y = 14;
/** Gap between a Session node and the turn band below/right of it. */
const TURN_BAND_GAP = 24;
/** Bounds of the wrapped grid: 100 turns still fit one screen at fit zoom. */
const TURN_MAX_COLS = 8;
const TURN_MAX_ROWS = 12;
const FIT_MIN_ZOOM = 0.42;
/** Fit may zoom out a little further when turn nodes are shown. */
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
 * Turn nodes for one Session: positive integer turns only, de-duplicated (the
 * last boundary for a turn wins) and ordered by turn. IDs live in a separate
 * namespace from Session IDs so a crafted Session ID cannot alias a turn.
 */
function turnNodesFor(row, turnW, turnH, usedIds) {
  const byTurn = new Map();
  for (const boundary of Array.isArray(row.boundaries) ? row.boundaries : []) {
    const turn = Number(boundary?.turn);
    if (!Number.isInteger(turn) || turn < 1) continue;
    byTurn.set(turn, boundary);
  }
  const turns = [];
  for (const [turn, boundary] of [...byTurn.entries()].sort((left, right) => left[0] - right[0])) {
    let id = `turn:${row.sessionId}:${turn}`;
    while (usedIds.has(id)) id += '#';
    usedIds.add(id);
    const label = String(boundary?.label ?? '').trim() || `第 ${turn} 轮`;
    turns.push({
      kind: 'turn',
      id,
      sessionId: row.sessionId,
      turn,
      atSeq: boundary?.atSeq,
      label,
      timeLabel: typeof boundary?.timeLabel === 'string' ? boundary.timeLabel : '',
      title: label,
      lastActiveAt: 0,
      parentId: row.sessionId,
      w: turnW,
      h: turnH,
    });
  }
  return turns;
}

/**
 * Grid shape for `count` turn nodes. Vertical mode grows wide first (reading
 * order left → right, row by row); horizontal mode grows tall first (column by
 * column), so the band follows the tree's cross axis instead of running away
 * along its depth axis.
 */
function turnGrid(count, mode, turnW, turnH) {
  if (!count) return { cols: 0, rows: 0, width: 0, height: 0 };
  let cols;
  let rows;
  if (mode === 'horizontal') {
    rows = Math.min(TURN_MAX_ROWS, Math.max(1, Math.ceil(Math.sqrt(count * 1.6))));
    cols = Math.ceil(count / rows);
  } else {
    cols = Math.min(TURN_MAX_COLS, Math.max(1, Math.ceil(Math.sqrt(count))));
    rows = Math.ceil(count / cols);
  }
  return {
    cols,
    rows,
    width: cols * turnW + (cols - 1) * TURN_GAP_X,
    height: rows * turnH + (rows - 1) * TURN_GAP_Y,
  };
}

/** Layout with turn nodes: Session tree plus one wrapped turn band per Session. */
function layoutWithTurns(rows, mode, options) {
  const { gapX, gapY, nodeW, nodeH, turnW, turnH } = options;
  const usedIds = new Set(rows.map((row) => row.sessionId));
  const sessions = rows.map((row) => ({
    ...row,
    kind: 'session',
    id: row.sessionId,
    parentId: row.parentSessionId ?? null,
    w: nodeW,
    h: nodeH,
  }));
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const allNodes = [];
  const turnsBySession = new Map();
  for (const session of sessions) {
    allNodes.push(session);
    const turns = turnNodesFor(session, turnW, turnH, usedIds);
    if (turns.length) turnsBySession.set(session.id, turns);
    allNodes.push(...turns);
  }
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
  const bands = new Map();
  const measure = (session) => {
    const known = metrics.get(session.id);
    if (known) return known;
    const kids = sessionKids.get(session.id) ?? [];
    const turns = turnsBySession.get(session.id) ?? [];
    const band = turnGrid(turns.length, mode, turnW, turnH);
    bands.set(session.id, band);
    const childMetrics = kids.map(measure);
    const childrenHeight =
      childMetrics.reduce((sum, item) => sum + item.height, 0) +
      (kids.length > 1 ? gapY * (kids.length - 1) : 0);
    let width;
    let height;
    if (mode === 'horizontal') {
      const childrenWidth = childMetrics.reduce((max, item) => Math.max(max, item.width), 0);
      width =
        nodeW +
        (band.width ? gapX + band.width : 0) +
        (childrenWidth ? gapX + childrenWidth : 0);
      height = Math.max(nodeH, band.height, childrenHeight);
    } else {
      const childrenWidth =
        childMetrics.reduce((sum, item) => sum + item.width, 0) +
        (kids.length > 1 ? gapX * (kids.length - 1) : 0);
      width = Math.max(nodeW, band.width, childrenWidth);
      height =
        nodeH +
        (band.height ? TURN_BAND_GAP + band.height : 0) +
        (childrenHeight ? gapY + childrenHeight : 0);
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
      const band = bands.get(session.id) ?? { rows: 0, width: 0, height: 0 };
      if (band.width) {
        cursorX += gapX;
        const bandTop = center - band.height / 2;
        turns.forEach((turn, index) => {
          const col = Math.floor(index / band.rows);
          const row = index % band.rows;
          positions.set(turn.id, {
            x: cursorX + col * (turnW + TURN_GAP_X),
            y: bandTop + row * (turnH + TURN_GAP_Y),
            depth: depth + 1,
          });
        });
        cursorX += band.width;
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
      const band = bands.get(session.id) ?? { cols: 0, width: 0, height: 0 };
      if (band.width) {
        const bandLeft = left + (metric.width - band.width) / 2;
        turns.forEach((turn, index) => {
          const col = index % band.cols;
          const row = Math.floor(index / band.cols);
          positions.set(turn.id, {
            x: bandLeft + col * (turnW + TURN_GAP_X),
            y: top + nodeH + TURN_BAND_GAP + row * (turnH + TURN_GAP_Y),
            depth: depth + 1,
          });
        });
        cursorY += TURN_BAND_GAP + band.height;
      }
      const kids = sessionKids.get(session.id) ?? [];
      if (kids.length) {
        const kidsWidth =
          kids.reduce((sum, kid) => sum + (metrics.get(kid.id)?.width ?? nodeW), 0) +
          gapX * (kids.length - 1);
        let cursorX = left + (metric.width - kidsWidth) / 2;
        cursorY += gapY;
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

  const edges = [];
  for (const node of allNodes) {
    if (!node.parentId || !allById.has(node.parentId)) continue;
    const from = positions.get(node.parentId);
    const to = positions.get(node.id);
    if (!from || !to) continue;
    const fromNode = allById.get(node.parentId);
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
    maxX = Math.max(maxX, node.x + node.w);
    maxY = Math.max(maxY, node.y + node.h);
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
  const showTurns = !!opts.showTurns;
  const gapX = opts.gapX ?? (mode === 'horizontal' ? 96 : 44);
  const gapY = opts.gapY ?? (mode === 'horizontal' ? 46 : 78);
  const nodeW = opts.nodeW ?? NODE_W;
  const nodeH = opts.nodeH ?? NODE_H;
  const turnW = opts.turnW ?? TURN_W;
  const turnH = opts.turnH ?? TURN_H;

  if (showTurns) {
    return layoutWithTurns(rows, mode, { gapX, gapY, nodeW, nodeH, turnW, turnH });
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
    showTurns: false,
  };
}

export function edgePath(edge, mode = 'vertical') {
  const { fromPos, toPos } = edge;
  const fromW = Number(edge.fromW) || NODE_W;
  const fromH = Number(edge.fromH) || NODE_H;
  const toW = Number(edge.toW) || NODE_W;
  const toH = Number(edge.toH) || NODE_H;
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
 * subtree; wide panels show more. With turn nodes on, the number of root
 * subtrees is reduced further when their wrapped turn bands would not fit at
 * the minimum fit zoom, so the newest Session always stays visible with its
 * recent turns. This is what keeps a 57% zoom from making every title
 * unreadable on first paint.
 */
export function fitSelection(layout, viewport, mode = 'vertical', opts = {}) {
  if (!layout.nodes.length) return { x: 0, y: 0, z: 1 };
  const width = Math.max(320, viewport.width || 900);
  const narrow = width < 700;
  const medium = width < 980;
  const showTurns = !!layout.showTurns;
  const rootIds = new Set(layout.roots);
  const roots = layout.nodes
    .filter((node) => (node.kind ?? 'session') === 'session' && rootIds.has(node.sessionId))
    .sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0));
  const keep = narrow ? 1 : medium ? 3 : 4;
  const children = new Map();
  for (const node of layout.nodes) {
    const parentId = node.parentId ?? node.parentSessionId ?? null;
    if (!parentId) continue;
    const list = children.get(parentId) ?? [];
    list.push(node);
    children.set(parentId, list);
  }
  const subtreeIds = (root) => {
    const ids = new Set();
    const stack = [root.id ?? root.sessionId];
    while (stack.length) {
      const id = stack.pop();
      if (ids.has(id)) continue;
      ids.add(id);
      for (const child of children.get(id) ?? []) stack.push(child.id ?? child.sessionId);
    }
    return ids;
  };
  const padding = narrow ? 18 : 48;
  const availableW = Math.max(120, width - padding * 2);
  const chosen = [];
  let nodes = [];
  for (const root of roots) {
    if (chosen.length >= keep) break;
    const ids = subtreeIds(root);
    const subtree = layout.nodes.filter((node) => ids.has(node.id ?? node.sessionId));
    if (showTurns && chosen.length > 0) {
      const bounds = boundsOf([...nodes, ...subtree], layout.nodeW, layout.nodeH);
      // Keep adding roots only while the selected forest fits at the minimum
      // fit zoom; otherwise the newest root remains readable on its own.
      if (bounds.width * TURN_FIT_MIN_ZOOM > availableW) break;
    }
    chosen.push(root);
    nodes = [...nodes, ...subtree];
  }
  if (nodes.length === 0) nodes = layout.nodes;
  const bounds = boundsOf(nodes, layout.nodeW, layout.nodeH);
  const top = mode === 'horizontal' ? 28 : narrow ? 18 : 72;
  const bottomReserve = opts.bottomReserve ?? (narrow ? 250 : 230);
  const availableH = Math.max(120, (viewport.height || 800) - top - bottomReserve);
  const z = clamp(
    Math.min(availableW / Math.max(1, bounds.width), availableH / Math.max(1, bounds.height)),
    showTurns ? TURN_FIT_MIN_ZOOM : FIT_MIN_ZOOM,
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
