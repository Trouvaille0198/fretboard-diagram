import React, { useEffect, useRef, useMemo, useCallback, useState } from 'react';
import { CONSTS } from './constants';
import { updateNote, inlineCSS, noteToSolfege, calculateConnectionColor } from './utils';
import { initColorCSSVariables } from './colorConfig';
import { useFretboardState } from './hooks/useFretboardState';
import { useConnectionState } from './hooks/useConnectionState';
import { useHistory } from './hooks/useHistory';
import { useNoteEditing } from './hooks/useNoteEditing';
import { useBrushPaint } from './hooks/useBrushPaint';
import { computeNoteIndex, computeNoteName, generateNotes, generateMarkers, generateFretPath, generateStringPath, getNotePosition } from './utils/fretboardCalculations';
import { detectDropdownDirection, openConnectionToolbar, handleConnectionClick, updateConnectionColors, nextConnectionColor } from './utils/connectionUtils';
import { selectColor, cycleLevel1Color, cycleLevel2Color, toggleVisibility, toggleEnharmonic, reset, saveSVG, setFretWindow, replaceAllTintNotes } from './utils/fretboardActions';
import { generateTintVariants, getLevel1FillColor, getLevel2Color } from './colorConfig';
import { createNoteClickHandler, createNoteContextMenuHandler, createDeleteNoteHandler, createFinishEditingHandler, createNoteMouseDownHandler, createConnectionDragEndHandler } from './handlers/noteHandlers';
import { createSvgClickHandler, createSvgContextMenuHandler, createSvgMouseMoveHandler, createSvgMouseDownHandler, createSvgWheelHandler, createEditableKeyDownHandler, createEditableClickHandler } from './handlers/svgHandlers';
import { createKeyboardHandler } from './handlers/keyboardHandlers';
import { useBendTool } from './hooks/useBendTool';
import { FretboardMenu } from './components/FretboardMenu';
import { boardGeometry } from './components/ScorePieces';
import { loadStitch, persistStitch, newStitchId, unifySchemeOf, appendStitchItem, removeStitchItem, removeStitchBlock, moveStitchItem, moveStitchItemToNewBlock, findStitchItem } from './utils/stitchModel';
import { copyStitchImage } from './utils/stitchExport';
import { StitchDock } from './components/StitchDock';
import { Toast } from './components/Toast';
import { FretboardSVG } from './components/FretboardSVG';
import { FretWindowThumb } from './components/FretWindowThumb';
import { useLanguage, getT, fmt, zh } from './i18n';

function Fretboard() {
  const { t } = useLanguage();
  const tf = t?.fretboard ?? zh.fretboard;

  // 使用自定义hooks
  const fretboardState = useFretboardState();
  const connectionState = useConnectionState();
  const noteEditing = useNoteEditing();

  // 解构状态
  const {
    selected, setSelected,
    selectedColorLevel, setSelectedColorLevel,
    selectedColor, setSelectedColor,
    hoveredNoteId, setHoveredNoteId,
    hoveredConnectionId, setHoveredConnectionId,
    visibility, setVisibility,
    startFret, setStartFret,
    endFret, setEndFret,
    enharmonic, setEnharmonic,
    displayMode, setDisplayMode,
    rootNote, setRootNote,
    data, setData,
    errorMessage, setErrorMessage,
    toastMessage, setToastMessage,
    toastType, setToastType,
    includeMarkers, setIncludeMarkers,
    copyOnly, setCopyOnly,
    showNotes, setShowNotes,
    horizontalCrop, setHorizontalCrop,
    verticalCrop, setVerticalCrop,
    dataRef,
    selectedTimeoutRef
  } = fretboardState;

  const historySnapshot = useMemo(() => ({
    data,
    startFret,
    endFret,
    enharmonic,
    displayMode,
    rootNote,
    visibility
  }), [data, startFret, endFret, enharmonic, displayMode, rootNote, visibility]);

  const applyHistorySnapshot = useCallback((snapshot) => {
    setData(snapshot?.data || {});
    setStartFret(typeof snapshot?.startFret === 'number' ? snapshot.startFret : 0);
    setEndFret(typeof snapshot?.endFret === 'number' ? snapshot.endFret : 12);
    setEnharmonic(typeof snapshot?.enharmonic === 'number' ? snapshot.enharmonic : 1);
    setDisplayMode(snapshot?.displayMode || 'note');
    setRootNote(snapshot?.rootNote ?? null);
    setVisibility(snapshot?.visibility || 'transparent');
  }, [setData, setStartFret, setEndFret, setEnharmonic, setDisplayMode, setRootNote, setVisibility]);

  const { undo, redo, beginBatch, endBatch } = useHistory(historySnapshot, applyHistorySnapshot);

  const {
    connectionMode, setConnectionMode,
    connectionStartNote, setConnectionStartNote,
    connectionStartPosition, setConnectionStartPosition,
    mousePosition, setMousePosition,
    previewHoverNote, setPreviewHoverNote,
    useColor2Level, setUseColor2Level,
    selectedConnection, setSelectedConnection,
    connectionToolbarVisible, setConnectionToolbarVisible,
    connectionToolbarPosition, setConnectionToolbarPosition,
    toolbarDropdown, setToolbarDropdown,
    toolbarDropdownDirection, setToolbarDropdownDirection,
    connectionPresetId, connectionPreset, selectConnectionPreset
  } = connectionState;

  const {
    editableText, setEditableText,
    editingNote, setEditingNote,
    editableDivVisible, setEditableDivVisible,
    editableDivX, editableDivY,
    editableDivRef,
    editNoteLabel
  } = noteEditing;

  // 下载选项状态

  // 异色模式标记
  const [inTintMode, setInTintMode] = useState(false);

  // 拼接区（普通模式）：Ctrl+S 逐张加入最新区块末尾；多标签间经 storage 事件同步
  const [stitchBlocks, setStitchBlocks] = useState(() => loadStitch());
  // 统一色系（仅拼接渲染）：勾选后每张图按第一张的色系统一涂色、逐张加深；随拼接区一起跨标签同步
  const [stitchUnify, setStitchUnify] = useState(() => {
    try { return localStorage.getItem('fretboard-stitch-unify') === '1'; } catch (e) { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('fretboard-stitch-unify', stitchUnify ? '1' : '0'); } catch (e) { /* 忽略 */ }
  }, [stitchUnify]);
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === 'fretboard-stitch') setStitchBlocks(loadStitch());
      else if (e.key === 'fretboard-stitch-unify') {
        try { setStitchUnify(localStorage.getItem('fretboard-stitch-unify') === '1'); } catch (err) { /* 忽略 */ }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // 动态编辑模式
  const captureBoard = useCallback((dataOverride) => ({
    data: dataOverride !== undefined ? dataOverride : dataRef.current,
    startFret,
    endFret,
    enharmonic,
    displayMode,
    rootNote,
    visibility
  }), [startFret, endFret, enharmonic, displayMode, rootNote, visibility, dataRef]);

  const showToast = useCallback((message, type) => {
    setToastMessage(message);
    setToastType(type || 'success');
  }, [setToastMessage, setToastType]);

  // Ctrl+S：当前板面 + 展示设置（截断等）快照加入最新区块末尾
  const addToStitch = useCallback(() => {
    const item = {
      id: newStitchId(),
      createdAt: Date.now(),
      state: captureBoard(),
      opts: { includeMarkers, showNotes, horizontalCrop, verticalCrop },
    };
    const next = appendStitchItem(loadStitch(), item); // 以 localStorage 为准，避免旧闭话覆盖
    persistStitch(next);
    setStitchBlocks(next);
    const total = next.reduce((sum, b) => sum + b.items.length, 0);
    showToast(fmt(getT().fretboard.stitchAdded, { n: total }), 'success');
  }, [captureBoard, includeMarkers, showNotes, horizontalCrop, verticalCrop, showToast]);

  // Ctrl+Shift+C：复制最新区块（Ctrl+S 默认就加在那里）；拼接区为空时静默无事发生
  const copyStitchToClipboard = useCallback(() => {
    const last = loadStitch().at(-1);
    if (!last) return;
    copyStitchImage(last.items, { unify: stitchUnify, t, showToast });
  }, [stitchUnify, t, showToast]);

  // 拼接区改动统一落库（同样以 localStorage 为准，多标签不互踩）
  const commitStitch = useCallback((next) => {
    persistStitch(next);
    setStitchBlocks(next);
  }, []);
  // 拖到另一张上：同区块换位 / 跨区块移入
  const moveStitch = useCallback((itemId, targetItemId) => {
    commitStitch(moveStitchItem(loadStitch(), itemId, targetItemId));
  }, [commitStitch]);
  // 拖到下方落点：单独成立一个新区块
  const moveStitchToNewBlock = useCallback((itemId) => {
    commitStitch(moveStitchItemToNewBlock(loadStitch(), itemId));
  }, [commitStitch]);
  const removeStitchItemById = useCallback((itemId) => {
    commitStitch(removeStitchItem(loadStitch(), itemId));
  }, [commitStitch]);
  const removeStitchBlockById = useCallback((blockId) => {
    commitStitch(removeStitchBlock(loadStitch(), blockId));
  }, [commitStitch]);

  // 勾选"统一色系"：区块首图含多种色系（白/透明不算色系色）时该区块设置无效，提示一次
  const toggleStitchUnify = useCallback((v) => {
    setStitchUnify(v);
    if (v && stitchBlocks.some(b => b.items.length && !unifySchemeOf(b.items))) {
      showToast(getT().fretboard.stitchUnifyMulti, 'info');
    }
  }, [stitchBlocks, showToast]);

  // ===== 配图编辑会话（#/chords 的配图槽跳进来）：载入已有板 / 完成后回存 =====
  const [attachEdit, setAttachEdit] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('fretboard-attach-edit') || 'null'); } catch (e) { return null; }
  });

  // 挂载：载入配图/指法小图板面（一次性）
  useEffect(() => {
    if (!attachEdit) return;
    if (attachEdit.kind === 'board' && attachEdit.frame) {
      applyHistorySnapshot(attachEdit.frame);
    }
    sessionStorage.removeItem('fretboard-attach-entry-loaded');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finishAttach = useCallback(async (image) => {
    try {
      const { loadCharts, saveChart } = await import('./utils/chordChartModel');
      const song = loadCharts().find(c => c.id === attachEdit.songId);
      if (!song) throw new Error('song missing');
      // 一个和弦（拍格实例）一张图：回存到该槽位（board=板面配图）
      const t = attachEdit.target || {};
      const measures = song.measures.map((m, mi) => {
        if (mi !== t.mi) return m;
        const slots = m.slots.map((sl, si) => {
          if (si !== t.si) return sl;
          const patch = { image };
          if (sl.split && t.half != null) {
            const split = sl.split.map((u, h) => (h === t.half ? { ...u, ...patch } : u));
            return { ...sl, split };
          }
          return { ...sl, ...patch };
        });
        return { ...m, slots };
      });
      saveChart({ ...song, measures });
    } catch (e) { console.error('配图回存失败', e); }
    sessionStorage.removeItem('fretboard-attach-edit');
    window.location.hash = '#/chords';
  }, [attachEdit]);

  // 主题
  // 主题切换已上移到全局 TopNav（localStorage 'fretboard-theme' + html[data-theme]）

  // Refs
  const svgElementRef = useRef(null);
  const notesElementRef = useRef(null);
  const toolbarRef = useRef(null);
  const buttonClickRef = useRef({ preset: false, reverseCurvature: false, grayed: false });
  const prevNoteColorsRef = useRef({});
  const connectionDragActiveRef = useRef(false);

  // 板面几何（boardGeometry）：当前品窗整框；静态板右缘死边距裁掉（最右品后 ~40 单位空白）
  const geoView = boardGeometry(startFret, endFret);
  const staticTrim = 70; // viewBox 右死区固定 80 单位(=offsetX+半品余量)，裁 70 留 10 安全边
  const svgWidth = geoView.svgWidth - staticTrim;
  const svgHeight = geoView.svgHeight;
  const svgViewBoxX = geoView.svgViewBoxX;
  const svgViewBoxY = geoView.svgViewBoxY;
  const svgViewBoxWidth = geoView.svgViewBoxWidth - staticTrim;
  const svgViewBoxHeight = geoView.svgViewBoxHeight;
  const fretboardWidth = geoView.fretboardWidth;

  // 主板 SVG 宽度内联钉死：CSS 内在尺寸计算会塌 0 或撑爆；宽度必须只由品窗决定
  useEffect(() => {
    if (svgElementRef.current) {
      svgElementRef.current.style.width = `${svgWidth}px`;
    }
  }, [svgWidth, data]);

  // 计算函数
  const computeNoteIndexMemo = useCallback((fret, string) => computeNoteIndex(fret, string), []);
  const computeNoteNameMemo = useCallback((fret, string) => computeNoteName(fret, string, enharmonic), [enharmonic]);

  // 生成数据
  const notes = useMemo(() =>
    generateNotes(startFret, endFret, data, displayMode, rootNote, enharmonic, visibility, computeNoteNameMemo, computeNoteIndexMemo, noteToSolfege),
    [startFret, endFret, data, displayMode, rootNote, enharmonic, visibility, computeNoteNameMemo, computeNoteIndexMemo]
  );
  const markers = useMemo(() => generateMarkers(startFret, endFret), [startFret, endFret]);
  const fretPath = useMemo(() => generateFretPath(startFret, endFret), [startFret, endFret]);
  const connections = useMemo(() => (data && data.connections) ? data.connections : {}, [data]);

  // 获取note位置
  const getNotePositionMemo = useCallback((noteId) => getNotePosition(noteId, notes), [notes]);

  // 初始化
  useEffect(() => {
    initColorCSSVariables();
  }, []);

  // 自动解除selected状态
  useEffect(() => {
    if (selectedTimeoutRef.current) {
      clearTimeout(selectedTimeoutRef.current);
      selectedTimeoutRef.current = null;
    }

    if (selected) {
      selectedTimeoutRef.current = setTimeout(() => {
        const noteElement = selected.element || document.getElementById(selected.id);
        if (noteElement) {
          updateNote(noteElement, data, { visibility: 'visible' });
          setData(prevData => {
            const newData = { ...prevData };
            if (selected.id in newData) {
              newData[selected.id] = { ...newData[selected.id], visibility: 'visible' };
            }
            return newData;
          });
        }
        setSelected(null);
        selectedTimeoutRef.current = null;
      }, 500);
    }

    return () => {
      if (selectedTimeoutRef.current) {
        clearTimeout(selectedTimeoutRef.current);
        selectedTimeoutRef.current = null;
      }
    };
  }, [selected, data, setData, setSelected]);

  // 连线颜色更新
  useEffect(() => {
    updateConnectionColors(data, setData, calculateConnectionColor);
  }, [data, setData]);

  // 初始化notes数据
  useEffect(() => {
    notes.forEach(note => {
      if (!(note.id in data)) {
        setData(prevData => ({
          ...prevData,
          [note.id]: { type: 'note', color: 'white', visibility: visibility }
        }));
      }
    });

    if (selected) {
      const noteIds = notes.map(n => n.id);
      if (!noteIds.includes(selected.id)) {
        setSelected(null);
      }
    }
  }, [notes, selected, data, visibility, setData, setSelected]);

  // 更新DOM中的note样式
  useEffect(() => {
    if (notesElementRef.current) {
      notes.forEach(note => {
        const noteElement = document.getElementById(note.id);
        if (noteElement) {
          const noteData = data[note.id] || { type: 'note', color: 'white', visibility: visibility };
          updateNote(noteElement, data, {
            type: noteData.type || 'note',
            color: noteData.color || 'white',
            color2: noteData.color2 || null,
            visibility: noteData.visibility || visibility
          });
        }
      });
    }
  }, [notes, data, visibility]);

  // 下拉菜单方向检测
  useEffect(() => {
    if (toolbarDropdown && toolbarRef.current) {
      setTimeout(() => {
        const buttonSelector = `.toolbar-icon-btn[data-tool="${toolbarDropdown}"]`;
        const button = toolbarRef.current?.querySelector(buttonSelector);
        if (button) {
          const direction = detectDropdownDirection(button, toolbarRef, svgElementRef);
          if (direction !== toolbarDropdownDirection) {
            setToolbarDropdownDirection(direction);
          }
        }
      }, 0);
    }
  }, [toolbarDropdown, toolbarDropdownDirection, setToolbarDropdownDirection]);

  const {
    startBrushPaint,
    shouldBrushPaint,
    markBrushDragging,
    applyBrushPaintToNote,
    consumePendingBrushClick,
  } = useBrushPaint({
    selectedColorLevel,
    selectedColor,
    visibility,
    connectionMode,
    connectionPresetId,
    dataRef,
    setData,
    beginBatch,
    endBatch,
  });

  // 全局点击事件
  useEffect(() => {
    const handleDocumentClick = (event) => {
      if (connectionToolbarVisible) {
        const toolbarElement = document.querySelector('.connection-toolbar');
        if (toolbarElement && !toolbarElement.contains(event.target)) {
          setConnectionToolbarVisible(false);
          setToolbarDropdown(null);
        }
      }
    };

    if (connectionToolbarVisible) {
      setTimeout(() => {
        document.addEventListener('click', handleDocumentClick);
      }, 0);
    }

    return () => {
      document.removeEventListener('click', handleDocumentClick);
    };
  }, [connectionToolbarVisible, setConnectionToolbarVisible, setToolbarDropdown]);

  // 全局右键事件
  useEffect(() => {
    const handleDocumentContextMenu = (event) => {
      if (connectionMode) {
        event.preventDefault();
        setConnectionMode(false);
        setConnectionStartNote(null);
        setConnectionStartPosition(null);
        setMousePosition(null);
        setPreviewHoverNote(null);
        setUseColor2Level(false);
      }
    };

    if (connectionMode) {
      document.addEventListener('contextmenu', handleDocumentContextMenu);
    }

    return () => {
      document.removeEventListener('contextmenu', handleDocumentContextMenu);
    };
  }, [connectionMode, setConnectionMode, setConnectionStartNote, setConnectionStartPosition, setMousePosition, setPreviewHoverNote, setUseColor2Level]);

  // 创建事件处理器
  const baseNoteClick = useCallback(createNoteClickHandler({
    data, setData, visibility, selected, setSelected,
    selectedColorLevel, selectedColor, setSelectedColorLevel, setSelectedColor,
    connectionMode, consumePendingBrushClick, updateNote: updateNote
  }), [data, setData, visibility, selected, setSelected, selectedColorLevel, selectedColor,
    setSelectedColorLevel, setSelectedColor,
    connectionMode, consumePendingBrushClick]);

  const {
    preview: bendPreviewState,
    handleNoteMouseDown: bendMouseDown,
    handleNoteClick: bendClick,
  } = useBendTool({
    active: connectionMode && connectionPresetId === 'bend',
    data, setData, visibility, svgElementRef,
  });

  const handleNoteClick = useCallback((event, noteId) => {
    if (bendClick(event, noteId)) return;
    // Ctrl+点击：涂透明色（trans 幽灵音，背景色圆——独立于色系）；已是 trans 再 Ctrl+点击则熄灭复原
    if (event.ctrlKey) {
      const cur = dataRef.current[noteId] || {};
      const isTrans = cur.color === 'trans';
      setData(prev => ({
        ...prev,
        [noteId]: { ...cur, type: 'note', color: isTrans ? 'white' : 'trans', color2: null, visibility: isTrans ? visibility : 'visible' }
      }));
      return;
    }
    baseNoteClick(event, noteId);
  }, [baseNoteClick, visibility, dataRef, setData, bendClick]);

  // 按下音符：推弦工具优先，否则走连线拖拽
  const baseNoteMouseDown = useCallback(createNoteMouseDownHandler({
    connectionMode, data, visibility, notes,
    setConnectionStartNote, setConnectionStartPosition, connectionDragActiveRef
  }), [connectionMode, data, visibility, notes, setConnectionStartNote, setConnectionStartPosition]);

  const handleNoteMouseDown = useCallback((event, noteId) => {
    if (bendMouseDown(event, noteId)) return;
    baseNoteMouseDown(event, noteId);
  }, [baseNoteMouseDown, bendMouseDown]);

  // hover 已完成连线 + 右键：连线颜色在两端点全部颜色（各 color+color2，最多 4 种）间循环；
  // 手动色存 conn.colorCycle（渲染优先于自动色，updateConnectionColors 对其跳过；
  // 音符变色后候选即随之漂移，循环序列始终取自当前数据）
  const handleConnectionColorCycle = useCallback((connId) => {
    const conn = connections[connId];
    if (!conn) return;
    const next = nextConnectionColor(conn, data[conn.startNoteId], data[conn.endNoteId]);
    if (!next) return;
    setData(prev => {
      const c = prev.connections?.[connId];
      if (!c) return prev;
      return { ...prev, connections: { ...prev.connections, [connId]: { ...c, colorCycle: next } } };
    });
  }, [connections, data, setData]);

  // Chrome 不认 SVG 元素上的 touch-action，触屏拖拽连线会被滚动手势打断；
  // 用非被动 touchmove 在拖拽进行时阻止默认滚动，其余情况照常滚屏
  useEffect(() => {
    const svg = svgElementRef.current;
    if (!svg) {
      return;
    }
    const guardTouchScroll = (event) => {
      if (connectionDragActiveRef.current) {
        event.preventDefault();
      }
    };
    svg.addEventListener('touchmove', guardTouchScroll, { passive: false });
    return () => svg.removeEventListener('touchmove', guardTouchScroll);
  }, []);

  // 拖拽连线松开：落在可见音符上生成连线，否则取消；空音符起拖按半音划音校验（同弦相邻一品的实音）
  const handleConnectionDragEnd = useCallback(createConnectionDragEndHandler({
    connectionMode, connectionStartNote, notes, data, visibility, svgElementRef,
    connections, connectionPreset, useColor2Level, setData,
    setConnectionStartNote, setConnectionStartPosition, setMousePosition,
    setPreviewHoverNote, setUseColor2Level, connectionDragActiveRef, toast: showToast
  }), [connectionMode, connectionStartNote, notes, data, visibility, svgElementRef,
    connections, connectionPreset, useColor2Level, setData, showToast,
    setConnectionStartNote, setConnectionStartPosition, setMousePosition,
    setPreviewHoverNote, setUseColor2Level]);

  // 拖拽期间监听 window 的 pointerup（触屏/鼠标统一），拖出指板松开也能正确收尾
  useEffect(() => {
    if (!connectionMode || !connectionStartNote) {
      return;
    }
    window.addEventListener('pointerup', handleConnectionDragEnd);
    window.addEventListener('pointercancel', handleConnectionDragEnd);
    return () => {
      window.removeEventListener('pointerup', handleConnectionDragEnd);
      window.removeEventListener('pointercancel', handleConnectionDragEnd);
    };
  }, [connectionMode, connectionStartNote, handleConnectionDragEnd]);

  const handleNoteContextMenu = useCallback(createNoteContextMenuHandler({
    selected, setSelected, data, setData, updateNote: updateNote
  }), [selected, setSelected, data, setData]);

  const deleteNote = useCallback(createDeleteNoteHandler({
    selected, setSelected, visibility, data, setData, updateNote: updateNote
  }), [selected, setSelected, visibility, data, setData]);

  const finishEditing = useCallback(createFinishEditingHandler({
    editingNote, setEditingNote, editableText, setEditableText, setEditableDivVisible, data, setData, updateNote: updateNote
  }), [editingNote, setEditingNote, editableText, setEditableText, setEditableDivVisible, data, setData]);

  const handleSvgClick = useCallback(createSvgClickHandler({
    connectionMode, connectionStartNote, setConnectionStartNote, setConnectionStartPosition,
    setMousePosition, setPreviewHoverNote, setUseColor2Level, selected, setSelected,
    data, setData, connectionToolbarVisible, setConnectionToolbarVisible, setToolbarDropdown,
    consumePendingBrushClick,
    updateNote: updateNote
  }), [connectionMode, connectionStartNote, setConnectionStartNote, setConnectionStartPosition,
    setMousePosition, setPreviewHoverNote, setUseColor2Level, selected, setSelected,
    data, setData, connectionToolbarVisible, setConnectionToolbarVisible, setToolbarDropdown, consumePendingBrushClick]);

  const handleSvgContextMenu = useCallback(createSvgContextMenuHandler({
    connectionMode, setConnectionMode, setConnectionStartNote, setConnectionStartPosition,
    setMousePosition, setPreviewHoverNote, setUseColor2Level
  }), [connectionMode, setConnectionMode, setConnectionStartNote, setConnectionStartPosition,
    setMousePosition, setPreviewHoverNote, setUseColor2Level]);

  const handleSvgMouseMove = useCallback(createSvgMouseMoveHandler({
    connectionMode, connectionStartNote, svgElementRef, setMousePosition,
    notes, data, visibility, setPreviewHoverNote, previewHoverNote,
    shouldBrushPaint, applyBrushPaintToNote, markBrushDragging
  }), [connectionMode, connectionStartNote, setMousePosition, notes, data, visibility, setPreviewHoverNote, previewHoverNote, shouldBrushPaint, applyBrushPaintToNote, markBrushDragging]);

  const handleSvgMouseDown = useCallback(createSvgMouseDownHandler({
    connectionMode, startBrushPaint
  }), [connectionMode, startBrushPaint]);
  const handleSvgWheel = useCallback(createSvgWheelHandler({
    connectionMode, connectionStartNote, previewHoverNote, data, visibility, useColor2Level, setUseColor2Level
  }), [connectionMode, connectionStartNote, previewHoverNote, data, visibility, useColor2Level, setUseColor2Level]);

  const handleEditableKeyDown = useCallback(createEditableKeyDownHandler(), []);
  const handleEditableClick = useCallback(createEditableClickHandler(), []);

  // 连线相关处理器
  const openConnectionToolbarMemo = useCallback((connectionId) => {
    openConnectionToolbar(connectionId, connections, getNotePositionMemo,
      setConnectionToolbarPosition, setSelectedConnection, setConnectionToolbarVisible, setToolbarDropdown);
  }, [connections, getNotePositionMemo, setConnectionToolbarPosition, setSelectedConnection, setConnectionToolbarVisible, setToolbarDropdown]);

  const handleConnectionClickMemo = useCallback((event, connectionId) => {
    handleConnectionClick(event, connectionId, openConnectionToolbarMemo);
  }, [openConnectionToolbarMemo]);

  // 工具函数
  const selectColorMemo = useCallback((level, color, customColor = null) => {
    selectColor(level, color, selectedColorLevel, selectedColor, setSelectedColorLevel, setSelectedColor, customColor);
    // 单击退出异色模式
    if (!customColor) {
      setInTintMode(false);
    }
  }, [selectedColorLevel, selectedColor, setSelectedColorLevel, setSelectedColor]);

  // 单击颜色：选中基色并展开异色版本面板
  const openTintPaletteMemo = useCallback((level, color) => {
    selectColor(level, color, selectedColorLevel, selectedColor, setSelectedColorLevel, setSelectedColor);
    setInTintMode(color !== 'trans');
  }, [selectedColorLevel, selectedColor, setSelectedColorLevel, setSelectedColor]);

  const cycleLevel1ColorMemo = useCallback(() => {
    cycleLevel1Color(selectedColorLevel, selectedColor, selectColorMemo, generateTintVariants, getLevel1FillColor, inTintMode, 1);
  }, [selectedColorLevel, selectedColor, selectColorMemo, inTintMode]);

  const cycleLevel1ColorReverseMemo = useCallback(() => {
    cycleLevel1Color(selectedColorLevel, selectedColor, selectColorMemo, generateTintVariants, getLevel1FillColor, inTintMode, -1);
  }, [selectedColorLevel, selectedColor, selectColorMemo, inTintMode]);

  const cycleLevel2ColorMemo = useCallback(() => {
    cycleLevel2Color(selectedColorLevel, selectedColor, selectColorMemo, generateTintVariants, getLevel2Color, inTintMode, 1);
  }, [selectedColorLevel, selectedColor, selectColorMemo, inTintMode]);

  const cycleLevel2ColorReverseMemo = useCallback(() => {
    cycleLevel2Color(selectedColorLevel, selectedColor, selectColorMemo, generateTintVariants, getLevel2Color, inTintMode, -1);
  }, [selectedColorLevel, selectedColor, selectColorMemo, inTintMode]);

  const cyclePaletteTintColorMemo = useCallback((colorName, direction = 1) => {
    const tintVariants = generateTintVariants(getLevel1FillColor(colorName));
    const actualColorName = selectedColor && typeof selectedColor === 'object' ? selectedColor.name : selectedColor;
    const currentCustom = selectedColor && typeof selectedColor === 'object' ? selectedColor.custom : null;
    const currentIndex = selectedColorLevel === 1 && actualColorName === colorName && currentCustom
      ? tintVariants.indexOf(currentCustom)
      : -1;
    const nextIndex = currentIndex === -1
      ? direction > 0 ? 0 : tintVariants.length - 1
      : (currentIndex + direction + tintVariants.length) % tintVariants.length;

    selectColorMemo(1, colorName, tintVariants[nextIndex]);
    setInTintMode(true);
  }, [selectedColorLevel, selectedColor, selectColorMemo, setInTintMode]);

  const toggleVisibilityMemo = useCallback(() => {
    toggleVisibility(visibility, setVisibility, notesElementRef, data, updateNote);
    setData(prevData => {
      const newData = { ...prevData };
      for (const [key, value] of Object.entries(newData)) {
        if (key.startsWith('conn-')) continue;
        if (value && typeof value === 'object' && value.visibility !== 'visible' && value.visibility !== 'selected') {
          newData[key] = { ...value, visibility: visibility === 'hidden' ? 'transparent' : 'hidden' };
        }
      }
      return newData;
    });
  }, [visibility, setVisibility, data, setData]);

  const toggleEnharmonicMemo = useCallback(() => {
    toggleEnharmonic(enharmonic, setEnharmonic);
  }, [enharmonic, setEnharmonic]);

  const replaceAllTintNotesMemo = useCallback((targetColorName) => {
    replaceAllTintNotes(targetColorName, data, setData, notesElementRef, updateNote, generateTintVariants, getLevel1FillColor, getLevel2Color);
  }, [data, setData, generateTintVariants, getLevel1FillColor, getLevel2Color]);

  const resetMemo = useCallback(() => {
    reset(visibility, setData, setSelected, notesElementRef, data, updateNote, setStartFret, setEndFret, setDisplayMode, setRootNote, setEnharmonic);
  }, [visibility, setData, setSelected, data, setStartFret, setEndFret, setDisplayMode, setRootNote, setEnharmonic]);

  const saveSVGMemo = useCallback(() => {
    saveSVG(selected, setSelected, data, updateNote, connectionToolbarVisible, setConnectionToolbarVisible, svgElementRef, inlineCSS, displayMode, rootNote, enharmonic, startFret, endFret, includeMarkers, copyOnly, showNotes, setToastMessage, setToastType, visibility, setVisibility, horizontalCrop, verticalCrop, t);
  }, [selected, setSelected, data, connectionToolbarVisible, setConnectionToolbarVisible, displayMode, rootNote, enharmonic, startFret, endFret, includeMarkers, copyOnly, showNotes, setToastMessage, setToastType, visibility, setVisibility, horizontalCrop, verticalCrop, t]);

  // 手机竖屏：挂载时品窗收到 ~7 品（全跨度塞进窄屏会让板高只剩 ~90px）；
  // 用户仍可拖右侧拖块随时拉长（板会等比缩放）
  useEffect(() => {
    if (window.innerWidth > 640) return;
    if (endFret - startFret <= 7) return;
    setEndFret(Math.min(22, startFret + 7));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setFretWindowMemo = useCallback((fretWindow) => {
    setFretWindow(fretWindow, startFret, endFret, selected, setSelected, data, setData, updateNote, setToastMessage, setStartFret, setEndFret);
  }, [startFret, endFret, selected, setSelected, data, setData, setToastMessage, setStartFret, setEndFret]);

  // 把一份板面快照载入当前编辑板面（品窗/显示模式等一并回来）
  const applyClipBoard = useCallback((board) => {
    setData(board.data || {});
    dataRef.current = board.data || {};
    if (typeof board.startFret === 'number') setStartFret(board.startFret);
    if (typeof board.endFret === 'number') setEndFret(board.endFret);
    if (typeof board.enharmonic === 'number') setEnharmonic(board.enharmonic);
    if (board.displayMode) setDisplayMode(board.displayMode);
    setRootNote(board.rootNote ?? null);
    if (board.visibility) setVisibility(board.visibility);
  }, [setData, dataRef, setStartFret, setEndFret, setEnharmonic, setDisplayMode, setRootNote, setVisibility]);

  // 双击拼接段：把该条目快照还原到当前编辑板面（走 applyClipBoard，撤销历史照常记录，Ctrl+Z 可回到还原前）
  const restoreStitch = useCallback((id) => {
    const found = findStitchItem(loadStitch(), id);
    if (!found) return;
    applyClipBoard(found.item.state);
    showToast(fmt(getT().fretboard.stitchRestored, { n: found.index + 1 }), 'success');
  }, [applyClipBoard, showToast]);


  // 键盘事件 - 使用 ref 保持最新值，避免频繁重新注册导致重复触发
  const handlerParamsRef = useRef();
  handlerParamsRef.current = {
    selected, deleteNote, selectColor: selectColorMemo, cycleLevel1Color: cycleLevel1ColorMemo,
    cycleLevel1ColorReverse: cycleLevel1ColorReverseMemo, cycleLevel2Color: cycleLevel2ColorMemo,
    cycleLevel2ColorReverse: cycleLevel2ColorReverseMemo, undo, redo, hoveredNoteId, hoveredConnectionId, data, setData, visibility,
    connectionMode, setConnectionMode, setConnectionStartNote, setConnectionStartPosition,
    setMousePosition, setPreviewHoverNote, setUseColor2Level,
    toggleVisibility: toggleVisibilityMemo, reset: resetMemo, saveSVG: saveSVGMemo,
    selectedColorLevel, selectConnectionPreset,
    stitchAdd: addToStitch,
    stitchCopy: copyStitchToClipboard
  };

  useEffect(() => {
    const handleKeyDown = (event) => {
      // 检查是否在输入框中
      if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA' || event.target.isContentEditable) {
        return;
      }

      const handler = createKeyboardHandler(handlerParamsRef.current);
      handler(event);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []); // 空依赖数组，只注册一次

  // 生成字符串路径
  const generateStringPathMemo = useCallback((stringIndex) => generateStringPath(stringIndex, fretboardWidth), [fretboardWidth]);

  // 键盘事件 - 使用 ref 保持最新值，避免频繁重新注册导致重复触发

  return (
    <>
      {attachEdit ? (
        <div className="attach-bar">
          <span className="attach-bar-label">🖼 {tf.editingStaticAttach}</span>
          <button className="button sm accent" onClick={() => finishAttach({ kind: 'board', frame: captureBoard() })}>{tf.finishAttach}</button>
          <button className="button sm" onClick={() => {
            sessionStorage.removeItem('fretboard-attach-edit');
            window.location.hash = '#/chords';
          }}>{tf.cancel}</button>
        </div>
      ) : null}
      <div className="fretboard-stage-wrap">
      <figure className="fretboard-stage">
        <FretboardSVG
          svgElementRef={svgElementRef}
          svgWidth={svgWidth}
          svgHeight={svgHeight}
          svgViewBoxX={svgViewBoxX}
          svgViewBoxY={svgViewBoxY}
          svgViewBoxWidth={svgViewBoxWidth}
          svgViewBoxHeight={svgViewBoxHeight}
          handleSvgClick={handleSvgClick}
          handleSvgMouseMove={handleSvgMouseMove}
          handleSvgMouseDown={handleSvgMouseDown}
          handleSvgContextMenu={handleSvgContextMenu}
          handleSvgWheel={handleSvgWheel}
          fretPath={fretPath}
          markers={markers}
          generateStringPathMemo={generateStringPathMemo}
          notes={notes}
          notesElementRef={notesElementRef}
          data={data}
          visibility={visibility}
          selected={selected}
          connectionMode={connectionMode}
          connectionStartNote={connectionStartNote}
          previewHoverNote={previewHoverNote}
          editingNote={editingNote}
          handleNoteClick={handleNoteClick}
          handleNoteMouseDown={handleNoteMouseDown}
          setPreviewHoverNote={setPreviewHoverNote}
          setUseColor2Level={setUseColor2Level}
          setHoveredNoteId={setHoveredNoteId}
          setHoveredConnectionId={setHoveredConnectionId}
          computeNoteNameMemo={computeNoteNameMemo}
          connections={connections}
          getNotePositionMemo={getNotePositionMemo}
          handleConnectionClickMemo={handleConnectionClickMemo}
          onConnectionColorCycle={handleConnectionColorCycle}
          connectionStartPosition={connectionStartPosition}
          mousePosition={mousePosition}
          useColor2Level={useColor2Level}
          editableDivVisible={editableDivVisible}
          editableDivX={editableDivX}
          editableDivY={editableDivY}
          editableDivRef={editableDivRef}
          editableText={editableText}
          finishEditing={finishEditing}
          handleEditableKeyDown={handleEditableKeyDown}
          handleEditableClick={handleEditableClick}
          setEditableText={setEditableText}
          connectionToolbarVisible={connectionToolbarVisible}
          selectedConnection={selectedConnection}
          connectionToolbarPosition={connectionToolbarPosition}
          toolbarRef={toolbarRef}
          toolbarDropdown={toolbarDropdown}
          toolbarDropdownDirection={toolbarDropdownDirection}
          setToolbarDropdown={setToolbarDropdown}
          setToolbarDropdownDirection={setToolbarDropdownDirection}
          detectDropdownDirection={detectDropdownDirection}
          dataRef={dataRef}
          buttonClickRef={buttonClickRef}
          setData={setData}
          setConnectionToolbarVisible={setConnectionToolbarVisible}
          setSelectedConnection={setSelectedConnection}
          bendPreview={bendPreviewState}
        />
        <FretWindowThumb startFret={startFret} endFret={endFret}
          onFretWindowChange={w => {
            // 与指法弹窗同语义：拖长超出可放宽度时不缩小板，改为窗口右滑（右缘顶到，左边删品）
            const stageEl = svgElementRef.current && svgElementRef.current.parentElement;
            if (!stageEl) { setFretWindowMemo(w); return; }
            const capPx = Math.min(stageEl.clientWidth, window.innerWidth - 30) - 28; // 减拖块
            const maxSpan = Math.max(2, Math.floor((capPx - 50) / CONSTS.fretWidth)); // 自然宽 = span*80+50(右缘已裁70)
            let start = w.start ?? startFret;
            let end = w.end ?? endFret;
            if (end - start > maxSpan) {
              end = Math.min(22, end);
              start = Math.max(0, end - maxSpan);
              end = start + maxSpan;
            }
            setFretWindowMemo({ start, end });
          }} svgRef={svgElementRef} />
      </figure>
      </div>

      <FretboardMenu
        selectedColorLevel={selectedColorLevel}
        selectedColor={selectedColor}
        inTintMode={inTintMode}
        onSelectColor={selectColorMemo}
        onOpenTintPalette={openTintPaletteMemo}
        onCycleTintColor={cyclePaletteTintColorMemo}
        onReplaceAllTintNotes={replaceAllTintNotesMemo}
        enharmonic={enharmonic}
        onToggleEnharmonic={toggleEnharmonicMemo}
        onToggleVisibility={toggleVisibilityMemo}
        connectionMode={connectionMode}
        connectionPresetId={connectionPresetId}
        onSelectConnectionPreset={selectConnectionPreset}
        onSaveSVG={saveSVGMemo}
        includeMarkers={includeMarkers}
        setIncludeMarkers={setIncludeMarkers}
        copyOnly={copyOnly}
        setCopyOnly={setCopyOnly}
        showNotes={showNotes}
        setShowNotes={setShowNotes}
        horizontalCrop={horizontalCrop}
        setHorizontalCrop={setHorizontalCrop}
        verticalCrop={verticalCrop}
        setVerticalCrop={setVerticalCrop}
        onReset={resetMemo}
        rootNote={rootNote}
        onRootNoteSelect={setRootNote}
        displayMode={displayMode}
        setDisplayMode={setDisplayMode}
        stitchUnify={stitchUnify}
        setStitchUnify={toggleStitchUnify}
        stitchUnifyVisible
        t={t}
      />

      <StitchDock
        blocks={stitchBlocks}
        unify={stitchUnify}
        onRestore={restoreStitch}
        showToast={showToast}
        t={t}
        onMoveItem={moveStitch}
        onMoveToNewBlock={moveStitchToNewBlock}
        onRemoveItem={removeStitchItemById}
        onRemoveBlock={removeStitchBlockById}
      />

      <Toast
        message={toastMessage}
        type={toastType}
        duration={toastType === 'error' ? 3000 : 2000}
        onClose={() => setToastMessage('')}
      />
    </>
  );
}

export default Fretboard;
