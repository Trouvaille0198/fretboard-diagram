// 动图导出（GIF / WebM / MP4 / SMIL SVG / JSON / 累积并集 PNG 快照）hook（自 Fretboard.jsx 拆出）
import { useCallback, useState } from 'react';
import { getT, fmt } from '../i18n';
import { CANVAS_COLORS, resolveNoteVisualStyle } from '../colorConfig';
import { expandTimeline, accumulateStates } from '../utils/timeline';
import { stageWindowOf, cropBoxOfNotes } from '../utils/animStage';
import { exportGifAnimation, exportWebmAnimation } from '../utils/animatedExport';
import { buildActionOverlay } from '../utils/staticSummary';
import { getNotePosition } from '../utils/fretboardCalculations';
import { boardGeometry, renderBoardImage, buildNotes } from '../components/ScorePieces';

function triggerDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function useDynamicExport({
  framesRef,
  transitionsRef,
  animSettingsRef,
  dynamic,
  cumulativeView,
  includeMarkers,
  showNotes,
  horizontalCrop,
  verticalCrop,
  showToast,
}) {
  const [exporting, setExporting] = useState(null); // 'gif' | 'webm' | 'svganim' | 'png' | null

  const buildExportBlob = useCallback(async (format, opts = {}) => {
    const frames = framesRef.current;
    const specs = transitionsRef.current;
    const preCheck = expandTimeline(frames, specs, 300, 200);
    if (preCheck.states.length < 2 && !(preCheck.fx || []).length) throw new Error(getT().fretboard.needTwoFrames);
    const settings = animSettingsRef.current;
    const holdMs = Number(settings.holdMs) > 0 ? Number(settings.holdMs) : 300;
    const transMs = Number(settings.transMs) > 0 ? Number(settings.transMs) : 200;
    const tl = expandTimeline(frames, specs, holdMs, transMs, { leadBlank: !!settings.leadBlank });
    const stage = stageWindowOf(frames, tl.states, { horizontalCrop, verticalCrop, includeMarkers });
    const exStates = opts.cumulative ? accumulateStates(stage.windowed) : stage.windowed;
    const { specs: exSpecs, fx: exFx, frameOf: exFrameOf, sub: exSub } = tl;
    const viewBox = stage.cropBox
      ? `${stage.cropBox.x} ${stage.cropBox.y} ${stage.cropBox.w} ${stage.cropBox.h}`
      : `${stage.full.x} ${stage.full.y} ${stage.full.w} ${stage.full.h}`;
    const displayOpts = { includeMarkers, showNotes, horizontalCrop, verticalCrop, cropBox: stage.cropBox };
    const encOpts = {
      holdMs,
      transMs,
      fps: Number(settings.fps) > 0 ? Number(settings.fps) : 30,
      width: Number(settings.width) || 720,
      background: getComputedStyle(document.documentElement).getPropertyValue('--background-color').trim() || CANVAS_COLORS.bgFallback,
      labelColor: getComputedStyle(document.documentElement).getPropertyValue('--text-color').trim() || CANVAS_COLORS.textFallback,
      noteStyle: resolveNoteVisualStyle() || undefined,
    };

    if (format === 'mp4') return buildExportBlob('webm-mp4');
    if (format === 'svganim') {
      const { buildAnimatedSvg } = await import('../utils/animatedSvg');
      const svgStr = await buildAnimatedSvg({
        states: exStates,
        fx: exFx || [],
        frameOf: exFrameOf,
        sub: exSub,
        labelColor: encOpts.labelColor,
        noteStyle: encOpts.noteStyle,
        holdMs: encOpts.holdMs,
        transMs: encOpts.transMs,
        renderSvg: async (state) => renderBoardImage(state, encOpts.width, { ...displayOpts, svgOnly: true }),
      });
      return new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    }

    const boardImages = [];
    for (const frame of exStates) {
      boardImages.push(await renderBoardImage(frame, encOpts.width, displayOpts));
    }
    return format === 'gif'
      ? exportGifAnimation({
          states: exStates,
          specs: exSpecs,
          boardImages,
          viewBox,
          opts: { ...encOpts, fx: exFx || [], frameOf: exFrameOf, sub: exSub },
          onProgress: opts.onProgress,
        })
      : exportWebmAnimation({
          states: exStates,
          specs: exSpecs,
          boardImages,
          viewBox,
          opts: { ...encOpts, fx: exFx || [], frameOf: exFrameOf, sub: exSub, preferMp4: format === 'webm-mp4' },
          onProgress: opts.onProgress,
        });
  }, [framesRef, transitionsRef, animSettingsRef, includeMarkers, showNotes, horizontalCrop, verticalCrop]);

  const exportClip = useCallback(async (format) => {
    try {
      setExporting(format);
      let blob;
      if (format === 'json') {
        const settings = animSettingsRef.current;
        blob = new Blob([JSON.stringify({
          format: 'fretboard-clip-data',
          version: 1,
          clip: { id: dynamic.sessionClip?.id, name: dynamic.sessionClip?.name, frames: framesRef.current, transitions: transitionsRef.current },
          animSettings: { holdMs: settings.holdMs, transMs: settings.transMs, fps: settings.fps, width: settings.width },
          exportedAt: new Date().toISOString(),
        }, null, 2)], { type: 'application/json;charset=utf-8' });
      } else {
        let lastPct = -1;
        blob = await buildExportBlob(format, {
          cumulative: cumulativeView,
          onProgress: (i, n) => {
            const pct = Math.floor((i / n) * 100);
            if (pct >= lastPct + 10 || i === n) {
              lastPct = pct;
              showToast(fmt(getT().fretboard.encoding, { i, n }), 'info');
            }
          },
        });
      }
      const ext = format === 'svganim' ? 'svg' : format === 'webm-mp4' ? 'mp4' : format;
      triggerDownload(blob, `fretboard-${Date.now()}.${ext}`);
      showToast(fmt(getT().fretboard.exportedSize, { ext: ext.toUpperCase(), kb: (blob.size / 1024).toFixed(0) }), 'success');
    } catch (error) {
      console.error('导出失败:', error);
      showToast(fmt(getT().fretboard.exportFail, { msg: error.message }), 'error');
    } finally {
      setExporting(null);
    }
  }, [animSettingsRef, dynamic.sessionClip, framesRef, transitionsRef, showToast, buildExportBlob, cumulativeView]);

  const saveSvgBlobToDisk = useCallback(async (buildFn) => {
    const tf0 = getT().fretboard;
    try {
      showToast(tf0.generatingSvg, 'info');
      setExporting('svganim');
      const svgBlob = await buildFn();
      triggerDownload(svgBlob, `fretboard-${Date.now()}.svg`);
      showToast(fmt(tf0.downloadedSvg, { kb: (svgBlob.size / 1024).toFixed(0) }), 'success');
    } catch (error) {
      showToast(fmt(tf0.saveFail, { msg: error.message }), 'error');
    } finally {
      setExporting(null);
    }
  }, [showToast]);

  const copyGifToClipboard = useCallback(async () => {
    await saveSvgBlobToDisk(() => buildExportBlob('svganim', { cumulative: cumulativeView }));
  }, [saveSvgBlobToDisk, buildExportBlob, cumulativeView]);

  const copyUnionSnapshot = useCallback(async () => {
    const tf0 = getT().fretboard;
    try {
      setExporting('png');
      const frames = framesRef.current;
      if (!frames.length) throw new Error(tf0.clipEmpty);
      const specs = transitionsRef.current;
      const settings = animSettingsRef.current;
      const tl = expandTimeline(
        frames,
        specs,
        Number(settings.holdMs) > 0 ? Number(settings.holdMs) : 300,
        Number(settings.transMs) > 0 ? Number(settings.transMs) : 200,
        { leadBlank: !!settings.leadBlank }
      );
      const acc = accumulateStates(tl.states);
      let union = acc[acc.length - 1];
      if (!union) throw new Error(tf0.clipEmpty);
      let wStart = Infinity, wEnd = -Infinity;
      frames.forEach((f) => {
        wStart = Math.min(wStart, f.startFret);
        wEnd = Math.max(wEnd, f.endFret);
      });
      if (wEnd - wStart > 16) wEnd = wStart + 16;
      union = { ...union, startFret: wStart, endFret: wEnd };
      const geo = boardGeometry(wStart, wEnd);
      const fullVB = { x: geo.svgViewBoxX, y: geo.svgViewBoxY, w: geo.svgViewBoxWidth, h: geo.svgViewBoxHeight };
      const cropBox = cropBoxOfNotes([union], fullVB, { horizontalCrop, verticalCrop, includeMarkers });
      const lastState = tl.states[tl.states.length - 1];
      const finalActiveIds = new Set(
        Object.entries(lastState?.data || {})
          .filter(([, n]) => n && (n.visibility === 'visible' || n.visibility === 'selected'))
          .map(([id]) => id)
      );
      let boardSvg = await renderBoardImage(union, Number(settings.width) || 720, {
        includeMarkers,
        showNotes,
        horizontalCrop,
        verticalCrop,
        cropBox,
        svgOnly: true,
      });
      const doc = new DOMParser().parseFromString(boardSvg, 'image/svg+xml');
      doc.querySelectorAll('g.note').forEach((g) => {
        const cls = g.getAttribute('class') || '';
        if (!/(^|\s)(visible|selected)(\s|$)/.test(cls)) return;
        if (finalActiveIds.has(g.id)) return;
        g.setAttribute('style', `${g.getAttribute('style') || ''};opacity:0.4`);
      });
      const unionNotes = buildNotes(union);
      const { under, over } = buildActionOverlay({ transitions: specs, frames, posOf: (id) => getNotePosition(id, unionNotes) });
      const fragNode = (s) => {
        const d = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${s}</svg>`, 'image/svg+xml');
        return d.documentElement && d.documentElement.firstChild ? doc.importNode(d.documentElement.firstChild, true) : null;
      };
      if (under) {
        const node = fragNode(under);
        const notesG = doc.querySelector('g.notes');
        if (node && notesG) notesG.parentNode.insertBefore(node, notesG);
        else if (node) doc.documentElement.appendChild(node);
      }
      if (over) {
        const node = fragNode(over);
        if (node) doc.documentElement.appendChild(node);
      }
      boardSvg = new XMLSerializer().serializeToString(doc);
      const img = await new Promise((resolve, reject) => {
        const blob = new Blob([boardSvg], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
        image.onerror = () => { URL.revokeObjectURL(url); reject(new Error(tf0.snapshotDecodeFail)); };
        image.src = url;
      });
      const w = img.naturalWidth || Number(settings.width) || 720;
      const h = img.naturalHeight || Math.round(w * (cropBox ? cropBox.h / cropBox.w : fullVB.h / fullVB.w));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--background-color').trim() || CANVAS_COLORS.bgFallback;
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      if (!blob) throw new Error(tf0.pngEncodeFail);
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast(tf0.snapshotCopied, 'success');
      } else {
        triggerDownload(blob, `fretboard-${Date.now()}.png`);
        showToast(tf0.clipboardFallback, 'info');
      }
    } catch (error) {
      showToast(fmt(tf0.copySnapshotFail, { msg: error.message }), 'error');
    } finally {
      setExporting(null);
    }
  }, [framesRef, transitionsRef, animSettingsRef, includeMarkers, showNotes, horizontalCrop, verticalCrop, showToast]);

  return { exporting, buildExportBlob, exportClip, copyGifToClipboard, copyUnionSnapshot };
}
