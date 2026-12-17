import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NodeCard } from './NodeCard.jsx';
import { TurnNode } from './TurnNode.jsx';
import { clamp, edgePath } from './layout.js';

export function Canvas({
  layout,
  view,
  setView,
  selectedId,
  pendingIds,
  newIds,
  search,
  onSelect,
  onOpen,
  onViewportChange,
  onFit,
  onLatest,
}) {
  const canvasRef = useRef(null);
  const [viewport, setViewport] = useState({ width: 900, height: 700 });
  const [panning, setPanning] = useState(false);
  const [activeTurnId, setActiveTurnId] = useState(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const panRef = useRef(null);

  // Polls rebuild the layout object even when no turn changed; keep the
  // highlight across those rebuilds and clear it only when the selected turn
  // disappears (showTurns turned off, project switched, boundary dropped, ...).
  useEffect(() => {
    setActiveTurnId((current) =>
      current && !layout.nodes.some((node) => node.kind === 'turn' && node.id === current)
        ? null
        : current,
    );
  }, [layout]);

  useEffect(() => {
    if (!activeTurnId) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setActiveTurnId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTurnId]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const next = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
      setViewport(next);
      onViewportChange?.(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [onViewportChange]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const current = viewRef.current;
      const factor = event.deltaY > 0 ? 0.9 : 1.1;
      const z = clamp(current.z * factor, 0.25, 2.5);
      const worldX = (px - current.x) / current.z;
      const worldY = (py - current.y) / current.z;
      setView({ x: px - worldX * z, y: py - worldY * z, z });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [setView]);

  const onPointerDown = useCallback(
    (event) => {
      if (event.button !== 0) return;
      const target = event.target;
      if (target.closest?.('.dra-node, .dra-turn, .dra-detail, .dra-zoom, .dra-proposal, .dra-modal, button, select, input, textarea')) {
        return;
      }
      panRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        viewX: viewRef.current.x,
        viewY: viewRef.current.y,
      };
      setPanning(true);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    [],
  );

  const onPointerMove = useCallback((event) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    setView({
      x: pan.viewX + event.clientX - pan.startX,
      y: pan.viewY + event.clientY - pan.startY,
      z: viewRef.current.z,
    });
  }, [setView]);

  const endPan = useCallback(() => {
    panRef.current = null;
    setPanning(false);
  }, []);

  const query = String(search ?? '').trim().toLowerCase();
  const byNodeId = new Map(layout.nodes.map((node) => [node.id, node]));
  // Search targets Sessions; a Session match also keeps its turn band bright.
  // A turn label match keeps that turn (and its edge) while the Session stays
  // dimmed. Enter in the header locates either the Session or the matched turn.
  const matchesQuery = (node) => {
    if (!query) return false;
    if (node?.kind === 'turn') {
      if (String(node.label ?? '').toLowerCase().includes(query)) return true;
      const session = byNodeId.get(node.sessionId);
      return String(session?.title ?? '').toLowerCase().includes(query);
    }
    return String(node?.title ?? '').toLowerCase().includes(query);
  };
  const dimmed = (node) => !!query && !matchesQuery(node);

  return (
    <div
      className="dra-canvas"
      data-canvas
      ref={canvasRef}
      data-panning={panning ? 'true' : 'false'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      onDoubleClick={(event) => {
        if (!event.target.closest?.('.dra-node, .dra-turn')) onFit?.();
      }}
    >
      <div
        className="dra-world"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}
      >
        <svg
          className="dra-edges"
          width={Math.max(1, layout.width)}
          height={Math.max(1, layout.height)}
          aria-hidden
        >
          {layout.edges.map((edge) => (
            <path
              key={`${edge.from}-${edge.to}`}
              className="dra-edge"
              d={edgePath(edge, layout.mode)}
              data-dim={dimmed(byNodeId.get(edge.from)) || dimmed(byNodeId.get(edge.to)) ? 'true' : 'false'}
              data-turn-edge={byNodeId.get(edge.to)?.kind === 'turn' ? 'true' : undefined}
            />
          ))}
        </svg>
        {layout.nodes.map((node) =>
          node.kind === 'turn' ? (
            <TurnNode
              key={node.id}
              node={node}
              x={node.x}
              y={node.y}
              active={activeTurnId === node.id}
              dim={dimmed(node)}
              onActivate={() => setActiveTurnId((current) => (current === node.id ? null : node.id))}
            />
          ) : (
            <NodeCard
              key={node.sessionId}
              node={node}
              x={node.x}
              y={node.y}
              selected={selectedId === node.sessionId}
              pending={pendingIds.has(node.sessionId)}
              isNew={newIds.has(node.sessionId)}
              dim={dimmed(node)}
              onSelect={onSelect}
              onOpen={onOpen}
            />
          ),
        )}
      </div>
      <div className="dra-zoom">
        <button
          className="dra-icon-btn"
          type="button"
          title="缩小"
          onClick={() => setView({ ...view, z: clamp(view.z / 1.15, 0.25, 2.5) })}
        >
          −
        </button>
        <span className="dra-zoom-label">{Math.round(view.z * 100)}%</span>
        <button
          className="dra-icon-btn"
          type="button"
          title="放大"
          onClick={() => setView({ ...view, z: clamp(view.z * 1.15, 0.25, 2.5) })}
        >
          +
        </button>
        <button className="dra-icon-btn" type="button" title="适应画布" onClick={onFit}>
          ⛶
        </button>
        <button className="dra-icon-btn" type="button" title="回到最近" onClick={onLatest}>
          ◎
        </button>
      </div>
    </div>
  );
}
