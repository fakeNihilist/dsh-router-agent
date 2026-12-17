import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLayout, edgePath, fitSelection, NODE_H, NODE_W, TURN_H, TURN_W } from '../../src/client/layout.js';

const rows = [
  { sessionId: 'a', title: 'A', lastActiveAt: 10, parentSessionId: null, boundaries: [] },
  { sessionId: 'a1', title: 'A1', lastActiveAt: 30, parentSessionId: 'a', boundaries: [] },
  { sessionId: 'b', title: 'B', lastActiveAt: 20, parentSessionId: null, boundaries: [] },
  { sessionId: 'b1', title: 'B1', lastActiveAt: 40, parentSessionId: 'b', boundaries: [] },
  { sessionId: 'b2', title: 'B2', lastActiveAt: 50, parentSessionId: 'b', boundaries: [] },
];

test('vertical: roots run left to right by their own activity', () => {
  const layout = buildLayout(rows, 'vertical');
  const byId = Object.fromEntries(layout.nodes.map((node) => [node.sessionId, node]));
  assert.ok(byId.a.x < byId.b.x);
  assert.equal(byId.a.y, 0);
  assert.equal(byId.b.y, 0);
  assert.equal(layout.roots[0], 'a');
});

test('vertical: forks grow downward and parent centers over children', () => {
  const layout = buildLayout(rows, 'vertical');
  const byId = Object.fromEntries(layout.nodes.map((node) => [node.sessionId, node]));
  assert.equal(byId.a1.y, NODE_H + 78);
  const childSpan = Math.max(byId.b1.x + NODE_W, byId.b2.x + NODE_W) - Math.min(byId.b1.x, byId.b2.x);
  const parentCenter = byId.b.x + NODE_W / 2;
  const childrenCenter = (Math.min(byId.b1.x, byId.b2.x) + Math.max(byId.b1.x + NODE_W, byId.b2.x + NODE_W)) / 2;
  assert.ok(Math.abs(parentCenter - childrenCenter) < 0.01);
  assert.ok(childSpan >= NODE_W * 2);
});

test('vertical: siblings run left to right by activity and do not overlap', () => {
  const layout = buildLayout(rows, 'vertical');
  const byId = Object.fromEntries(layout.nodes.map((node) => [node.sessionId, node]));
  assert.ok(byId.b1.x + NODE_W <= byId.b2.x);
  assert.ok(byId.b1.y === byId.b2.y);
});

test('horizontal: roots run top to bottom, forks grow right', () => {
  const layout = buildLayout(rows, 'horizontal');
  const byId = Object.fromEntries(layout.nodes.map((node) => [node.sessionId, node]));
  assert.ok(byId.a.y < byId.b.y);
  assert.equal(byId.a.x, 0);
  assert.equal(byId.a1.x, NODE_W + 96);
  assert.ok(byId.b1.y < byId.b2.y);
  assert.ok(byId.b1.y + NODE_H <= byId.b2.y);
  assert.equal(byId.b1.x, byId.b2.x);
  const parentCenter = byId.b.y + NODE_H / 2;
  const childCenter = (byId.b1.y + byId.b2.y + NODE_H) / 2;
  assert.ok(Math.abs(parentCenter - childCenter) < 0.01);
});

test('edges connect parent bottom to child top in vertical mode', () => {
  const layout = buildLayout(rows, 'vertical');
  const edge = layout.edges.find((item) => item.from === 'b' && item.to === 'b1');
  const path = edgePath(edge, 'vertical');
  assert.match(path, /^M /);
  assert.match(path, / C /);
});

test('fitSelection narrows to the most recent roots on small viewports', () => {
  const layout = buildLayout(rows, 'vertical');
  const narrow = fitSelection(layout, { width: 500, height: 700 }, 'vertical');
  const wide = fitSelection(layout, { width: 1200, height: 800 }, 'vertical');
  assert.ok(narrow.z >= 0.42);
  assert.ok(wide.z >= 0.42);
  assert.ok(narrow.x !== wide.x || narrow.z !== wide.z);
});

test('a 60-node forest lays out with finite, separated positions', () => {
  const many = [];
  for (let index = 0; index < 60; index += 1) {
    many.push({
      sessionId: `s${index}`,
      title: `Session ${index}`,
      lastActiveAt: index,
      parentSessionId: index > 0 && index % 7 !== 0 ? `s${index - 1}` : null,
      boundaries: [],
    });
  }
  const vertical = buildLayout(many, 'vertical');
  assert.equal(vertical.nodes.length, 60);
  assert.ok(vertical.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)));
  assert.ok(vertical.width > 0 && vertical.height > 0);
  const horizontal = buildLayout(many, 'horizontal');
  assert.equal(horizontal.nodes.length, 60);
  assert.ok(horizontal.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)));
});

test('empty layout is safe', () => {
  const layout = buildLayout([], 'vertical');
  assert.equal(layout.nodes.length, 0);
  assert.equal(layout.width, 0);
  assert.deepEqual(fitSelection(layout, { width: 800, height: 600 }), { x: 0, y: 0, z: 1 });
});

test('showTurns adds read-only turn nodes in a band under each session, off by default', () => {
  const withBounds = [
    {
      sessionId: 'a',
      title: 'A',
      lastActiveAt: 10,
      parentSessionId: null,
      boundaries: [
        { turn: 1, atSeq: 5, label: '第一轮', timeLabel: '10:00' },
        { turn: 2, atSeq: 9, label: '第二轮', timeLabel: '10:05' },
      ],
    },
    { sessionId: 'a1', title: 'A1', lastActiveAt: 20, parentSessionId: 'a', boundaries: [] },
  ];
  const off = buildLayout(withBounds, 'vertical');
  assert.equal(off.nodes.length, 2);
  assert.ok(off.nodes.every((node) => node.kind === 'session'));
  assert.equal(off.nodes.filter((node) => node.kind === 'turn').length, 0);
  assert.equal(off.edges.length, 1);

  const on = buildLayout(withBounds, 'vertical', { showTurns: true });
  assert.equal(on.nodes.length, 4);
  const turns = on.nodes.filter((node) => node.kind === 'turn');
  assert.equal(turns.length, 2);
  assert.deepEqual(turns.map((node) => node.turn), [1, 2]);
  assert.equal(turns[0].sessionId, 'a');
  assert.equal(turns[0].w, TURN_W);
  assert.equal(turns[0].h, TURN_H);
  assert.equal(turns[0].timeLabel, '10:00');
  assert.deepEqual([...new Set(on.nodes.map((node) => node.id))], on.nodes.map((node) => node.id));
  const turnEdges = on.edges.filter((edge) => edge.toKind === 'turn');
  assert.equal(turnEdges.length, 2);
  assert.ok(turnEdges.every((edge) => edge.from === 'a'));
  assert.ok(on.edges.some((edge) => edge.from === 'a' && edge.to === 'a1'));
  const session = on.nodes.find((node) => node.id === 'a');
  const a1 = on.nodes.find((node) => node.id === 'a1');
  const t1 = on.nodes.find((node) => node.kind === 'turn' && node.turn === 1);
  const t2 = on.nodes.find((node) => node.kind === 'turn' && node.turn === 2);
  // Two turns form one row directly below the session; the fork child starts
  // below the whole band, not beside it.
  assert.ok(t1.y >= session.y + NODE_H);
  assert.equal(t1.y, t2.y);
  assert.ok(t1.x + TURN_W <= t2.x);
  assert.ok(t1.y + TURN_H < a1.y);
  assert.ok(a1.x >= session.x);
});

test('showTurns in horizontal mode puts the band right of the session and forks after it', () => {
  const rows = [
    {
      sessionId: 'a',
      title: 'A',
      lastActiveAt: 10,
      parentSessionId: null,
      boundaries: [
        { turn: 1, atSeq: 5, label: '第一轮', timeLabel: '10:00' },
        { turn: 2, atSeq: 9, label: '第二轮', timeLabel: '10:05' },
      ],
    },
    { sessionId: 'a1', title: 'A1', lastActiveAt: 20, parentSessionId: 'a', boundaries: [] },
  ];
  const layout = buildLayout(rows, 'horizontal', { showTurns: true });
  const session = layout.nodes.find((node) => node.id === 'a');
  const a1 = layout.nodes.find((node) => node.id === 'a1');
  const turns = layout.nodes.filter((node) => node.kind === 'turn');
  assert.ok(turns.every((node) => node.x >= session.x + NODE_W));
  assert.ok(turns.every((node) => node.x + TURN_W < a1.x));
  // Horizontal mode fills columns top → bottom.
  assert.equal(turns[0].x, turns[1].x);
  assert.ok(turns[1].y > turns[0].y);
});

test('turn node edges use the turn height so the path ends at its top edge', () => {
  const layout = buildLayout(
    [
      {
        sessionId: 'a',
        title: 'A',
        lastActiveAt: 10,
        parentSessionId: null,
        boundaries: [{ turn: 1, atSeq: 5, label: '第一轮', timeLabel: '10:00' }],
      },
    ],
    'vertical',
    { showTurns: true },
  );
  const edge = layout.edges.find((item) => item.toKind === 'turn');
  const turn = layout.nodes.find((node) => node.id === edge.to);
  const path = edgePath(edge, 'vertical');
  const endY = Number(/ ([^ ]+) ([^ ]+)$/.exec(path)?.[2]);
  assert.ok(Number.isFinite(endY));
  assert.ok(Math.abs(endY - turn.y) < 0.01, `path should end at turn top ${turn.y}, got ${endY}`);
  assert.equal(edge.toH, TURN_H);
});

test('showTurns layout keeps roots session-only and every node finite', () => {
  const many = [];
  for (let index = 0; index < 8; index += 1) {
    many.push({
      sessionId: `s${index}`,
      title: `Session ${index}`,
      lastActiveAt: index,
      parentSessionId: index % 3 === 0 ? null : `s${index - 1}`,
      boundaries: [
        { turn: 1, atSeq: 1, label: 'one', timeLabel: '10:00' },
        { turn: 2, atSeq: 2, label: 'two', timeLabel: '10:01' },
      ],
    });
  }
  for (const mode of ['vertical', 'horizontal']) {
    const layout = buildLayout(many, mode, { showTurns: true });
    assert.ok(layout.roots.every((id) => !String(id).startsWith('turn:')));
    assert.ok(layout.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)));
    assert.equal(new Set(layout.nodes.map((node) => node.id)).size, layout.nodes.length);
  }
});

test('a long session wraps its turns into a bounded grid band', () => {
  const boundaries = Array.from({ length: 100 }, (_, index) => ({
    turn: index + 1,
    atSeq: index,
    label: `第 ${index + 1} 轮`,
    timeLabel: '10:00',
  }));
  const rows = [{ sessionId: 'long', title: 'Long', lastActiveAt: 1, parentSessionId: null, boundaries }];
  const vertical = buildLayout(rows, 'vertical', { showTurns: true });
  const vTurns = vertical.nodes.filter((node) => node.kind === 'turn');
  assert.equal(vTurns.length, 100);
  assert.ok(new Set(vTurns.map((node) => node.x)).size <= 8, 'vertical band wraps at 8 columns');
  assert.ok(vertical.width <= 8 * TURN_W + 7 * 20 + 2, 'vertical band stays bounded');
  assert.ok(vertical.height < 100 * (TURN_H + 14), 'vertical band is much shorter than one row');
  // Reading order is left → right, then next row.
  assert.equal(vTurns[0].x, vTurns[1].x - (TURN_W + 20));
  assert.equal(vTurns[0].y, vTurns[1].y);

  const horizontal = buildLayout(rows, 'horizontal', { showTurns: true });
  const hTurns = horizontal.nodes.filter((node) => node.kind === 'turn');
  assert.equal(hTurns.length, 100);
  assert.ok(new Set(hTurns.map((node) => node.y)).size <= 12, 'horizontal band wraps at 12 rows');
  assert.ok(horizontal.width < 100 * (TURN_W + 20), 'horizontal band is much narrower than one column');
  assert.equal(hTurns[0].x, hTurns[1].x);
  assert.equal(hTurns[0].y, hTurns[1].y - (TURN_H + 14));
});

test('fit keeps a 100-turn session and its whole band inside the viewport', () => {
  const boundaries = Array.from({ length: 100 }, (_, index) => ({
    turn: index + 1,
    atSeq: index,
    label: `第 ${index + 1} 轮`,
    timeLabel: '10:00',
  }));
  const rows = [{ sessionId: 'long', title: 'Long', lastActiveAt: 1, parentSessionId: null, boundaries }];
  const viewport = { width: 900, height: 700 };
  for (const mode of ['vertical', 'horizontal']) {
    const layout = buildLayout(rows, mode, { showTurns: true });
    const view = fitSelection(layout, viewport, mode);
    assert.ok(view.z >= 0.28, `${mode}: fit zoom ${view.z} is not below the turn floor`);
    const left = -view.x / view.z;
    const top = -view.y / view.z;
    const right = (viewport.width - view.x) / view.z;
    const bottom = (viewport.height - view.y) / view.z;
    for (const node of layout.nodes) {
      assert.ok(node.x >= left - 0.01, `${mode}: ${node.id} is clipped on the left`);
      assert.ok(node.y >= top - 0.01, `${mode}: ${node.id} is clipped on the top`);
      assert.ok(node.x + node.w <= right + 0.01, `${mode}: ${node.id} is clipped on the right`);
      assert.ok(node.y + node.h <= bottom + 0.01, `${mode}: ${node.id} is clipped on the bottom`);
    }
    // The Session and its newest turn must be inside the viewport.
    const session = layout.nodes.find((node) => node.kind === 'session');
    const newest = layout.nodes.find((node) => node.kind === 'turn' && node.turn === 100);
    for (const node of [session, newest]) {
      assert.ok(node.x >= left && node.x + node.w <= right, `${mode}: ${node.id} outside horizontally`);
      assert.ok(node.y >= top && node.y + node.h <= bottom, `${mode}: ${node.id} outside vertically`);
    }
  }
});

test('fit drops older root subtrees when their turn bands would not fit', () => {
  const longBoundaries = Array.from({ length: 100 }, (_, index) => ({
    turn: index + 1,
    atSeq: index,
    label: `第 ${index + 1} 轮`,
    timeLabel: '10:00',
  }));
  const rows = [
    { sessionId: 'old', title: 'Old', lastActiveAt: 1, parentSessionId: null, boundaries: longBoundaries },
    { sessionId: 'new', title: 'New', lastActiveAt: 2, parentSessionId: null, boundaries: longBoundaries },
  ];
  const viewport = { width: 900, height: 700 };
  const layout = buildLayout(rows, 'vertical', { showTurns: true });
  const view = fitSelection(layout, viewport, 'vertical');
  const left = -view.x / view.z;
  const right = (viewport.width - view.x) / view.z;
  const newest = layout.nodes.find((node) => node.id === 'new');
  assert.ok(newest.x >= left && newest.x + newest.w <= right, 'newest root is visible');
  assert.ok(view.z >= 0.28);
});

test('showTurns ignores invalid turns, dedupes by turn, sorts and keeps IDs disjoint', () => {
  const layout = buildLayout(
    [
      {
        sessionId: 's',
        title: 'S',
        lastActiveAt: 10,
        parentSessionId: null,
        boundaries: [
          { turn: 3, atSeq: 30, label: '第三', timeLabel: '10:03' },
          { turn: 1, atSeq: 10, label: '旧一', timeLabel: '10:01' },
          { turn: 'bad' },
          { turn: 0 },
          { turn: 1.5 },
          { turn: -2 },
          { turn: 1, atSeq: 11, label: '新一', timeLabel: '10:11' },
          { turn: 2, atSeq: 20, label: '   ', timeLabel: '' },
        ],
      },
      // A Session ID equal to another Session's natural turn ID must not alias it.
      { sessionId: 'turn:s:1', title: 'Collision', lastActiveAt: 5, parentSessionId: null, boundaries: [] },
    ],
    'vertical',
    { showTurns: true },
  );
  const turns = layout.nodes.filter((node) => node.kind === 'turn' && node.sessionId === 's');
  assert.deepEqual(turns.map((node) => node.turn), [1, 2, 3]);
  assert.equal(turns[0].label, '新一', 'the later boundary for a duplicated turn wins');
  assert.equal(turns[0].atSeq, 11);
  assert.equal(turns[1].label, '第 2 轮', 'an empty label falls back to the turn number');
  assert.equal(turns[1].timeLabel, '', 'a missing time stays empty so the client hides it');
  assert.equal(turns[2].label, '第三');
  assert.equal(new Set(layout.nodes.map((node) => node.id)).size, layout.nodes.length);
  assert.equal(layout.edges.filter((edge) => edge.toKind === 'turn').length, 3);
  assert.ok(turns.every((node) => node.x >= 0 && node.y >= 0));
});
