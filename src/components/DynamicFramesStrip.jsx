// 动图帧缩略条（自 Fretboard.jsx 拆出）
import React from 'react';
import { ScoreBoard } from './ScorePieces';
import { fmt } from '../i18n';

export function DynamicFramesStrip({
  dynamic,
  playingIdx,
  playSteps,
  previewFrame,
  previewFrameRef,
  setPreviewFrame,
  setPlayingIdx,
  tf,
}) {
  if (!dynamic.frames.length) return null;
  const activeIdx =
    dynamic.viewMode === 'edit'
      ? dynamic.editIdx
      : playingIdx !== null
        ? (playSteps.frameOf[playingIdx] ?? 0)
        : (previewFrame ?? 0);

  return (
    <div className="dyn-frames-strip" data-mode={dynamic.viewMode}>
      {dynamic.frames.map((frame, i) => (
        <div
          key={i}
          className={`dyn-frame-thumb ${i === activeIdx ? 'active' : ''}`}
          onClick={() => {
            if (dynamic.viewMode === 'edit') {
              dynamic.gotoFrame(i);
            } else {
              previewFrameRef.current = i;
              setPreviewFrame(i);
              if (playingIdx !== null) setPlayingIdx(null);
            }
          }}
          title={dynamic.viewMode === 'edit' ? fmt(tf.frameN, { n: i + 1 }) : fmt(tf.viewFrameN, { n: i + 1 })}
        >
          <ScoreBoard snapshot={{ state: frame }} />
          <span className="dyn-frame-no">{i + 1}</span>
          {dynamic.viewMode === 'edit' && (
            <button
              className="dyn-thumb-del"
              onClick={(e) => { e.stopPropagation(); dynamic.deleteFrame(i); }}
              disabled={playingIdx !== null || dynamic.frames.length <= 1}
              title={fmt(tf.delFrameN, { n: i + 1 })}
            >
              ×
            </button>
          )}
        </div>
      ))}
      {dynamic.viewMode === 'edit' && (
        <button
          className="dyn-thumb-add"
          onClick={() => dynamic.addFrame(dynamic.frames.length - 1)}
          disabled={playingIdx !== null}
          title={tf.addFrame}
        >
          ＋
        </button>
      )}
    </div>
  );
}
