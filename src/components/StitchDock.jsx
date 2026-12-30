import React, { useMemo, useRef, useState, useEffect, useCallback } from 'react';
import { zh } from '../i18n';
import { ScoreBoard } from './ScorePieces';
import { stitchLayout, unifyStitchState } from '../utils/stitchModel';
import { copyStitchImage, downloadStitchImage } from '../utils/stitchExport';
import { CANVAS_COLORS } from '../colorConfig';

// 拼接区悬浮舱（普通图片模式）：右上角 FAB，hover 展开实时拼接预览
// 预览 = DOM 版拼接画布（各段按指板坐标上下对齐、段间分割线），
// 复制/下载 = stitchExport 离屏逐段 renderBoardImage → canvas 合成 PNG（与预览同一套布局数据，所见即所得）
// 区块：多张图按区块分组，各自独立复制 / 下载 / 删除；把图拖到面板底部的落点即单独成立一个新区块
// unify（统一色系）= 渲染期重涂（unifyStitchState），条目快照数据不动，勾/取消即时切换（按区块各自判定）

// 区块动作图标（同一套 15px 线性图标，描边粗细一致；文案在 title / aria-label）
const ICON = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
function IconCopy() {
  return <svg {...ICON}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>;
}
function IconDownload() {
  return <svg {...ICON}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>;
}
function IconTrash() {
  return <svg {...ICON}><polyline points="3 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>;
}

// 单段预览：外框=裁剪后的窗口（vb），内嵌整板 svg 按偏移推移——
// CSS 宽高与 viewBox 严格同比，映射 1:1，无 letterbox，多段间像素级对齐。
// draggable：整段可拖到另一段上换位/移入另一区块，或拖到底部落点新建区块（HTML5 DnD）
function StitchSegment({ state, opts, seg, onRemove, removeTitle, dnd, removeId, onDoubleClick }) {
  const { vb, full } = seg;
  const pct = (a, b) => `${(a / b * 100).toFixed(4)}%`;
  return (
    <div
      className={`stitch-seg${dnd.dragging ? ' dragging' : ''}${dnd.dragOver ? ' drag-over' : ''}`}
      style={{ left: pct(seg.x, seg.w0), top: pct(seg.y, seg.h0), width: pct(seg.w, seg.w0), height: pct(seg.h, seg.h0) }}
      draggable
      onDragStart={dnd.onDragStart}
      onDragEnd={dnd.onDragEnd}
      onDragOver={dnd.onDragOver}
      onDragLeave={dnd.onDragLeave}
      onDrop={dnd.onDrop}
      onDoubleClick={onDoubleClick}
      title={dnd.title}
    >
      <div className="stitch-seg-clip">
        {/* 偏移用 top/left 百分比（各按包含块高/宽解析）；不能用 margin 百分比——
            margin-top 也按宽度解析，垂直截断段会错位 */}
        <div
          className="stitch-seg-svg"
          style={{
            left: pct(-(vb.x - full.x), vb.w),
            top: pct(-(vb.y - full.y), vb.h),
            width: pct(full.w, vb.w),
            height: pct(full.h, vb.h),
          }}
        >
          <ScoreBoard snapshot={{ state }} options={{ includeMarkers: opts?.includeMarkers, showNotes: opts?.showNotes }} />
        </div>
      </div>
      <button className="stitch-seg-x" title={removeTitle} onClick={e => { e.stopPropagation(); onRemove(removeId); }} onDoubleClick={e => e.stopPropagation()}>×</button>
    </div>
  );
}

// 一个区块：标题行（序号 + 张数 + 独立复制/下载/删除）+ 该区块的拼接预览
function StitchBlock({ block, index, unify, L, busy, onCopy, onDownload, onRemoveBlock, onRemoveItem, onRestore, dragId, overId, setDragId, setOverId, clearDnd }) {
  const layout = useMemo(() => stitchLayout(block.items), [block.items]);
  // 统一色系的重涂态（勾选时预览用；memo 缓存防 hover/拖拽重渲时反复重涂丢 ScoreBoard 缓存）
  const renderStates = useMemo(
    () => block.items.map((_, i) => (unify ? unifyStitchState(block.items, i) : block.items[i].state)),
    [block.items, unify]
  );
  const busyKind = busy?.blockId === block.id ? busy.kind : null;

  return (
    <div className="stitch-block">
      <div className="stitch-block-head">
        <span className="stitch-block-title">
          {L('block', index + 1)}
          <em>{L('count', block.items.length)}</em>
        </span>
        <div className="stitch-block-actions">
          <button className="stitch-act" disabled={!!busyKind} onClick={() => onCopy(block, layout)} title={L('copy')} aria-label={L('copy')}>
            {busyKind === 'copy' ? <i className="stitch-spin" /> : <IconCopy />}
          </button>
          <button className="stitch-act" disabled={!!busyKind} onClick={() => onDownload(block, layout)} title={L('downloadTitle')} aria-label={L('downloadTitle')}>
            {busyKind === 'download' ? <i className="stitch-spin" /> : <IconDownload />}
          </button>
          <button
            className="stitch-act danger"
            disabled={!!busyKind}
            onClick={() => {
              if (!window.confirm(L('removeBlockConfirm', block.items.length))) return;
              onRemoveBlock(block.id);
            }}
            title={L('removeBlockTitle')}
            aria-label={L('removeBlock')}
          >
            <IconTrash />
          </button>
        </div>
      </div>

      <div className="stitch-preview">
        <div
          className="stitch-canvas"
          style={{
            aspectRatio: `${layout.w} / ${layout.h}`,
            background: cssVarSafe('--background-color', CANVAS_COLORS.bgFallback),
          }}
        >
          {block.items.map((item, i) => {
            const seg = { ...layout.segs[i], w0: layout.w, h0: layout.h };
            const dnd = {
              dragging: dragId === item.id,
              dragOver: overId === item.id && dragId !== null && dragId !== item.id,
              title: `${L('dragTitle')} · ${L('restoreTitle')}`,
              onDragStart: e => {
                setDragId(item.id);
                if (e.dataTransfer) {
                  e.dataTransfer.effectAllowed = 'move';
                  try { e.dataTransfer.setData('text/plain', item.id); } catch (err) { /* dataTransfer 只读环境忽略 */ }
                }
              },
              onDragEnd: clearDnd,
              onDragOver: e => {
                if (dragId === null || dragId === item.id) return;
                e.preventDefault(); // 允许 drop
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                setOverId(oi => (oi === item.id ? oi : item.id));
              },
              onDragLeave: () => setOverId(oi => (oi === item.id ? null : oi)),
              onDrop: e => {
                e.preventDefault();
                if (dragId !== null && dragId !== item.id) onMoveItem(dragId, item.id);
                clearDnd();
              },
            };
            return <StitchSegment key={item.id} state={renderStates[i]} opts={item.opts} seg={seg} onRemove={onRemoveItem} removeTitle={L('removeTitle')} dnd={dnd} removeId={item.id} onDoubleClick={() => onRestore?.(item.id)} />;
          })}
          {layout.dividers.map((dx, i) => (
            <div key={'div' + i} className="stitch-divider" style={{ left: `${(dx / layout.w * 100).toFixed(4)}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function StitchDock({ blocks, onRemoveItem, onRemoveBlock, onMoveItem, onMoveToNewBlock, onRestore, unify, showToast, t }) {
  const ts = t?.stitch ?? zh.stitch;
  const L = (key, ...args) => {
    const f = ts[key];
    return typeof f === 'function' ? f(...args) : (f ?? '');
  };

  const [open, setOpen] = useState(false);        // hover 展开
  const [pinned, setPinned] = useState(false);    // 点击 FAB 钉住（触屏/精细操作）
  const [busy, setBusy] = useState(null);         // { blockId, kind: 'copy' | 'download' }
  const [dragId, setDragId] = useState(null);     // 拖动中的条目 id
  const [overId, setOverId] = useState(null);     // 悬停目标条目 id
  const [zoneOver, setZoneOver] = useState(false);// 悬停在"新建区块"落点上
  const closeTimer = useRef(null);
  const rootRef = useRef(null);

  const clearDnd = useCallback(() => { setDragId(null); setOverId(null); setZoneOver(false); }, []);

  const scheduleClose = useCallback(() => {
    clearTimeout(closeTimer.current);
    if (pinned) return;
    closeTimer.current = setTimeout(() => {
      // 删段等 DOM 变更会让指针下的节点消失、短暂误报 mouseleave；
      // 收起前用 :hover 复核指针是否真的离开了整个悬浮舱
      if (rootRef.current && rootRef.current.matches(':hover')) return;
      setOpen(false);
    }, 260);
  }, [pinned]);
  const cancelClose = useCallback(() => {
    clearTimeout(closeTimer.current);
  }, []);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  // 钉住时点击外部/Esc 收起
  useEffect(() => {
    if (!pinned) return undefined;
    const onDoc = e => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setPinned(false);
    };
    const onKey = e => { if (e.key === 'Escape') setPinned(false); };
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('keydown', onKey);
    };
  }, [pinned]);

  // 面板宽度钳制：fixed 定位的 %/vw 都按"含滚动条"的视口算，窄屏会向左溢出；
  // 以 clientWidth（真实可用宽）为准收一刀，窗口缩放时跟着收
  const showPanel = open || pinned;
  const panelRef = useRef(null);
  useEffect(() => {
    if (!showPanel) return undefined;
    const clamp = () => {
      const el = panelRef.current;
      if (!el) return;
      const avail = document.documentElement.clientWidth;
      el.style.width = `${Math.min(372, avail - 28)}px`;
    };
    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [showPanel]);

  // 不缓存合成画布：主题色（背景/分割线）随时会变，每次现合成保证所见即所得
  const runBlockExport = async (block, layout, kind) => {
    if (busy || !block.items.length) return;
    setBusy({ blockId: block.id, kind });
    if (kind === 'copy') await copyStitchImage(block.items, { unify, layout, t, showToast });
    else await downloadStitchImage(block.items, { unify, layout, t, showToast });
    setBusy(null);
  };

  const total = blocks.reduce((sum, b) => sum + b.items.length, 0);
  const hasItems = total > 0;

  return (
    <div
      className="stitch-dock"
      ref={rootRef}
      onMouseEnter={() => { cancelClose(); setOpen(true); }}
      onMouseLeave={scheduleClose}
    >
      <button
        className={`stitch-fab ${hasItems ? '' : 'empty'} ${pinned ? 'pinned' : ''}`}
        onClick={() => setPinned(p => !p)}
        title={L('fabTitle')}
        aria-expanded={showPanel}
      >
        <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
          <rect x="2" y="4" width="6.5" height="16" rx="1.6" />
          <rect x="10.5" y="4" width="6.5" height="16" rx="1.6" opacity="0.66" />
          <rect x="19" y="4" width="3" height="16" rx="1.2" opacity="0.38" />
        </svg>
        <span className="stitch-fab-label">{L('label')}</span>
        {hasItems && <span className="stitch-fab-badge">{total}</span>}
      </button>

      {showPanel && (
        <div className="stitch-panel" ref={panelRef} role="dialog" aria-label={L('label')}>
          <div className="stitch-panel-head">
            <span className="stitch-panel-title">
              {L('label')}
              {hasItems && <em>{L('count', total)}</em>}
            </span>
          </div>

          {hasItems ? (
            <>
              {blocks.map((block, i) => (
                <StitchBlock
                  key={block.id}
                  block={block}
                  index={i}
                  unify={unify}
                  L={L}
                  busy={busy}
                  onCopy={(b, layout) => runBlockExport(b, layout, 'copy')}
                  onDownload={(b, layout) => runBlockExport(b, layout, 'download')}
                  onRemoveBlock={onRemoveBlock}
                  onRemoveItem={onRemoveItem}
                  onRestore={onRestore}
                  onMoveItem={onMoveItem}
                  dragId={dragId}
                  overId={overId}
                  setDragId={setDragId}
                  setOverId={setOverId}
                  clearDnd={clearDnd}
                />
              ))}
              <div
                className={`stitch-newzone${zoneOver && dragId !== null ? ' over' : ''}`}
                onDragOver={e => {
                  if (dragId === null) return;
                  e.preventDefault(); // 允许 drop
                  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                  setZoneOver(true);
                }}
                onDragLeave={() => setZoneOver(false)}
                onDrop={e => {
                  e.preventDefault();
                  if (dragId !== null) onMoveToNewBlock(dragId);
                  clearDnd();
                }}
              >
                {L('newBlockHint')}
              </div>
              <div className="stitch-panel-foot">{L('hint')}</div>
            </>
          ) : (
            <div className="stitch-empty">
              <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                <rect x="2" y="4" width="6.5" height="16" rx="1.6" />
                <rect x="10.5" y="4" width="6.5" height="16" rx="1.6" opacity="0.66" />
                <rect x="19" y="4" width="3" height="16" rx="1.2" opacity="0.38" />
              </svg>
              <p>{L('empty')}</p>
              <p className="stitch-empty-sub">{L('hint')}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// 渲染期安全取 CSS 变量（SSR/极早期渲染时给兜底色）
function cssVarSafe(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch (e) {
    return fallback;
  }
}
