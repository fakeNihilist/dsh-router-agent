import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLayout,
  edgePath,
  fitSelection,
  NODE_H,
  NODE_W,
  TURN_CHAIN_GAP,
  TURN_GAP_X,
  TURN_GAP_Y,
  TURN_H,
  TURN_W,
} from '../../src/client/layout.js';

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

const turnRows = [
  {
    sessionId: 'a',
    title: 'A',
    lastActiveAt: 10,
    parentSessionId: null,
    boundaries: [
      { turn: 3, atSeq: 30, label: '第三', timeLabel: '10:03' },
      { turn: 1, atSeq: 10, label: '第一', timeLabel: '10:01' },
      { turn: 1, atSeq: 11, label: '新一', timeLabel: '10:11' },
      { turn: 2, atSeq: 20, label: '  ', timeLabel: '' },
      { turn: 'bad' },
    ],
  },
  {
    sessionId: 'a1',
    title: 'A1',
    lastActiveAt: 30,
    parentSessionId: 'a',
    boundaries: [{ turn: 1, atSeq: 31, label: '子会话一轮', timeLabel: '11:00' }],
  },
  {
    sessionId: 'b',
    title: 'B',
    lastActiveAt: 20,
    parentSessionId: null,
    boundaries: [
      { turn: 1, atSeq: 40, label: 'B1', timeLabel: '11:10' },
      { turn: 2, atSeq: 50, label: 'B2', timeLabel: '11:20' },
    ],
  },
];

const turnsOf = (layout, sessionId) =>
  layout.nodes
    .filter((node) => node.kind === 'turn' && node.sessionId === sessionId)
    .sort((left, right) => left.turn - right.turn);

test('showTurns draws a straight vertical turn chain under every Session, not just a selected one', () => {
  const layout = buildLayout(turnRows, 'vertical', { showTurns: true });
  assert.equal(layout.nodes.some((node) => node.kind === 'timeline'), false, 'the old selected-only timeline panel is gone');
  assert.equal(layout.nodes.filter((node) => node.kind === 'session').length, 3);
  assert.equal(layout.nodes.filter((node) => node.kind === 'turn').length, 6, 'all Sessions get their own turn chain');
  assert.equal(layout.showTurns, true);

  const session = layout.nodes.find((node) => node.id === 'a');
  const turns = turnsOf(layout, 'a');
  assert.deepEqual(turns.map((turn) => turn.turn), [1, 2, 3]);
  assert.deepEqual(turns.map((turn) => turn.id), ['turn:a:1', 'turn:a:2', 'turn:a:3']);
  assert.equal(turns[0].label, '新一', 'the later duplicate boundary wins');
  assert.equal(turns[1].label, '第 2 轮', 'empty labels fall back');
  assert.equal(turns[1].timeLabel, '');
  assert.equal(turns[2].timeLabel, '10:03');
  turns.forEach((turn, index) => {
    assert.equal(turn.w, TURN_W);
    assert.equal(turn.h, TURN_H);
    assert.equal(turn.x, session.x + (NODE_W - TURN_W) / 2);
    assert.equal(turn.y, session.y + NODE_H + TURN_CHAIN_GAP + index * (TURN_H + TURN_GAP_Y));
    assert.equal(turn.title, turn.label);
  });
  assert.equal(turns[0].parentId, 'a');
  assert.equal(turns[1].parentId, 'turn:a:1');
  assert.equal(turns[2].parentId, 'turn:a:2');

  const child = layout.nodes.find((node) => node.id === 'a1');
  assert.ok(child.y >= turns[2].y + TURN_H + 78, 'fork children start after the parent turn chain');
  assert.equal(turnsOf(layout, 'a1').length, 1, 'child Sessions also get their own turns');
  assert.equal(turnsOf(layout, 'b').length, 2, 'root siblings get their turns without selecting them');

  const turnEdges = layout.edges.filter((edge) => edge.kind === 'turn');
  assert.equal(turnEdges.length, 6, 'one straight incoming link per turn node');
  assert.ok(turnEdges.every((edge) => edge.straight === true));
  const firstEdge = layout.edges.find((edge) => edge.from === 'a' && edge.to === 'turn:a:1');
  assert.ok(firstEdge, 'the Session links straight to its first turn');
  assert.equal(layout.edges.filter((edge) => edge.from === 'a' && edge.kind === 'turn').length, 1, 'turn chains never branch');
  const firstPath = edgePath(firstEdge, 'vertical');
  assert.equal(firstPath.includes('C'), false, 'turn links are straight lines, not tree curves');
  const [fx1, fy1, fx2, fy2] = firstPath.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(fx1, fx2);
  assert.equal(fy1, session.y + NODE_H);
  assert.equal(fy2, turns[0].y);
  const nextEdge = layout.edges.find((edge) => edge.from === 'turn:a:1' && edge.to === 'turn:a:2');
  assert.ok(nextEdge);
  assert.equal(nextEdge.kind, 'turn');
  assert.equal(nextEdge.straight, true);
  const [nx1, ny1, nx2, ny2] = edgePath(nextEdge, 'vertical').match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(nx1, nx2);
  assert.equal(ny1, turns[0].y + TURN_H);
  assert.equal(ny2, turns[1].y);
  for (const edge of turnEdges) {
    assert.ok(layout.edges.filter((candidate) => candidate.from === edge.from && candidate.kind === 'turn').length <= 1, 'each turn has at most one next turn');
  }
  const forkEdge = layout.edges.find((edge) => edge.from === 'a' && edge.to === 'a1');
  assert.ok(forkEdge);
  assert.equal(forkEdge.kind, 'session');
  assert.equal(forkEdge.straight, false);
  assert.match(edgePath(forkEdge, 'vertical'), / C /, 'Session forks keep their curved tree edge');
});

test('horizontal turn chain: every Session points straight right and children start after its turns', () => {
  const layout = buildLayout(turnRows, 'horizontal', { showTurns: true });
  const session = layout.nodes.find((node) => node.id === 'a');
  const turns = turnsOf(layout, 'a');
  assert.equal(layout.nodes.filter((node) => node.kind === 'turn').length, 6);
  turns.forEach((turn, index) => {
    assert.equal(turn.x, session.x + NODE_W + TURN_CHAIN_GAP + index * (TURN_W + TURN_GAP_X));
    assert.equal(turn.y, session.y + (NODE_H - TURN_H) / 2);
  });
  const child = layout.nodes.find((node) => node.id === 'a1');
  assert.ok(child.x >= turns[2].x + TURN_W + 96, 'fork children start after the parent turn chain');
  const edge = layout.edges.find((item) => item.from === 'a' && item.to === 'turn:a:1');
  assert.ok(edge);
  const path = edgePath(edge, 'horizontal');
  assert.equal(path.includes('C'), false);
  const [x1, y1, x2, y2] = path.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(y1, y2);
  assert.equal(x1, session.x + NODE_W);
  assert.equal(x2, turns[0].x);
});

test('showTurns has no effect on Sessions without valid turns and matches the plain layout', () => {
  const plainRows = turnRows.map((row) => ({ ...row, boundaries: [] }));
  const plain = buildLayout(plainRows, 'vertical');
  const withoutTurns = buildLayout(plainRows, 'vertical', { showTurns: true });
  assert.equal(plain.nodes.some((node) => node.kind === 'turn'), false);
  assert.equal(withoutTurns.nodes.some((node) => node.kind === 'turn'), false);
  const shape = (layout) => layout.nodes.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
  assert.deepEqual(shape(withoutTurns), shape(plain));
  const noShowTurns = buildLayout(turnRows, 'vertical');
  assert.equal(noShowTurns.nodes.some((node) => node.kind === 'turn'), false, 'turns stay hidden while showTurns is off');
  const invalidOnly = buildLayout(
    [{ sessionId: 'x', title: 'X', lastActiveAt: 1, parentSessionId: null, boundaries: [{ turn: 0 }, { turn: 'bad' }] }],
    'vertical',
    { showTurns: true },
  );
  assert.equal(invalidOnly.nodes.some((node) => node.kind === 'turn'), false);
});

test('fitSelection includes the turn chains of kept roots and can zoom out to fit them', () => {
  const long = {
    sessionId: 'long',
    title: 'Long',
    lastActiveAt: 1,
    parentSessionId: null,
    boundaries: Array.from({ length: 24 }, (_, index) => ({
      turn: index + 1,
      atSeq: index + 1,
      label: `第 ${index + 1} 轮`,
      timeLabel: '10:00',
    })),
  };
  const withTurns = buildLayout([long], 'vertical', { showTurns: true });
  const fitted = fitSelection(withTurns, { width: 500, height: 700 }, 'vertical');
  assert.ok(fitted.z >= 0.28 && fitted.z < 0.42, `fit includes the long chain instead of ignoring it (${fitted.z})`);
  const plain = buildLayout([long], 'vertical');
  assert.ok(fitSelection(plain, { width: 500, height: 700 }, 'vertical').z >= 0.42);
});