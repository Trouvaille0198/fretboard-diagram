// 指板鼠标拖染（刷子着色）hook（自 Fretboard.jsx 拆出）
import { useCallback, useEffect, useRef } from 'react';
import { getColorName } from '../utils';

function colorsMatch(left, right) {
  if (left === right) return true;
  if (!left || !right) return false;
  if (typeof left === 'object' && typeof right === 'object') {
    return left.name === right.name && left.custom === right.custom;
  }
  return false;
}

export function useBrushPaint({
  selectedColorLevel,
  selectedColor,
  visibility,
  connectionMode,
  connectionPresetId,
  dataRef,
  setData,
  beginBatch,
  endBatch,
}) {
  const brushPaintStateRef = useRef({ armed: false, dragged: false, lastPaintedNoteId: null });
  const suppressBrushClickRef = useRef(false);

  useEffect(() => {
    const stopBrushPaint = () => {
      const wasBatching = brushPaintStateRef.current.armed;
      brushPaintStateRef.current.armed = false;
      brushPaintStateRef.current.lastPaintedNoteId = null;
      if (wasBatching) endBatch();
    };
    window.addEventListener('pointerup', stopBrushPaint);
    window.addEventListener('pointercancel', stopBrushPaint);
    window.addEventListener('blur', stopBrushPaint);
    return () => {
      window.removeEventListener('pointerup', stopBrushPaint);
      window.removeEventListener('pointercancel', stopBrushPaint);
      window.removeEventListener('blur', stopBrushPaint);
    };
  }, [endBatch]);

  const startBrushPaint = useCallback((pointerType) => {
    if (pointerType === 'touch' || selectedColorLevel === null || selectedColor === null) {
      brushPaintStateRef.current.armed = false;
      brushPaintStateRef.current.dragged = false;
      brushPaintStateRef.current.lastPaintedNoteId = null;
      return;
    }
    brushPaintStateRef.current.armed = true;
    brushPaintStateRef.current.dragged = false;
    brushPaintStateRef.current.lastPaintedNoteId = null;
    beginBatch();
  }, [selectedColorLevel, selectedColor, beginBatch]);

  const shouldBrushPaint = useCallback((event) => {
    if (connectionMode && connectionPresetId === 'bend') return false;
    return brushPaintStateRef.current.armed && (event.buttons & 1) === 1 && selectedColorLevel !== null && selectedColor !== null;
  }, [selectedColorLevel, selectedColor, connectionMode, connectionPresetId]);

  const markBrushDragging = useCallback(() => {
    brushPaintStateRef.current.dragged = true;
  }, []);

  const applyBrushPaintToNote = useCallback((noteId) => {
    if (selectedColorLevel === null || !selectedColor || brushPaintStateRef.current.lastPaintedNoteId === noteId) return;
    if (!document.getElementById(noteId)) return;

    const noteData = dataRef.current[noteId] || { type: 'note', color: 'white', visibility };
    const currentColor = noteData.color || 'white';
    const currentColor2 = noteData.color2 || null;
    const currentVisibility = noteData.visibility || visibility;
    let nextUpdate;

    if (selectedColorLevel === 1) {
      const selectedIsSingleOnly = getColorName(selectedColor) === 'trans';
      const currentHasSingleOnlyColor = getColorName(currentColor) === 'trans' || getColorName(currentColor2) === 'trans';
      if (colorsMatch(currentColor, selectedColor) && currentColor2 === null && currentVisibility === 'visible') {
        nextUpdate = { visibility: 'visible' };
      } else if (selectedIsSingleOnly || currentHasSingleOnlyColor) {
        nextUpdate = { color: selectedColor, color2: null, visibility: 'visible' };
      } else {
        nextUpdate = { color: selectedColor, color2: null, visibility: 'visible' };
      }
    } else {
      nextUpdate = { color2: selectedColor, visibility: 'visible' };
    }

    const nextColor = 'color' in nextUpdate ? nextUpdate.color : currentColor;
    const nextColor2 = 'color2' in nextUpdate ? nextUpdate.color2 : currentColor2;
    const nextVisibility = nextUpdate.visibility || currentVisibility;

    if (colorsMatch(currentColor, nextColor) && colorsMatch(currentColor2, nextColor2) && currentVisibility === nextVisibility) {
      brushPaintStateRef.current.lastPaintedNoteId = noteId;
      return;
    }

    brushPaintStateRef.current.lastPaintedNoteId = noteId;
    suppressBrushClickRef.current = true;

    setData((prevData) => {
      const newData = { ...prevData };
      if (!(noteId in newData)) newData[noteId] = {};
      newData[noteId] = { ...newData[noteId], ...nextUpdate };
      dataRef.current = newData;
      return newData;
    });
  }, [selectedColorLevel, selectedColor, visibility, setData, dataRef]);

  const consumePendingBrushClick = useCallback(() => {
    if (!suppressBrushClickRef.current) return false;
    suppressBrushClickRef.current = false;
    return true;
  }, []);

  return {
    startBrushPaint,
    shouldBrushPaint,
    markBrushDragging,
    applyBrushPaintToNote,
    consumePendingBrushClick,
  };
}
