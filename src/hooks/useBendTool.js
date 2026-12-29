import { useCallback, useEffect, useRef, useState } from 'react';
import { applyBendToData, cycleBendDir, normalizeBendDir, stringIndexOf } from '../utils/bendMark.js';

// 推弦工具（指板与指法图弹窗共用）：active = 连线模式且当前预设为推弦。
// 在已点亮音符上按下：
//   - 轻点松开 = 循环 无 → 上推(-1) → 下推(+1) → 无（边缘弦仅一个合法方向）；
//   - 按住向弦轴方向拖动松开 = 直接按拖动方向设推弦（终点不要求有音符）；
// 随后触发的 click 由 handleNoteClick 吞掉，避免误触发普通点音着色/连线落点。
// 产生的 setData 走画板自身状态：自动进历史撤销栈与自动保存链路。
export function useBendTool({ active, data, setData, visibility = 'transparent', svgElementRef }) {
    const dataRef = useRef(data);
    dataRef.current = data;
    const dragRef = useRef(null);
    const [preview, setPreview] = useState(null); // { noteId, dir } 拖动中的预览方向

    const commitBend = useCallback((noteId, nextDir) => {
        setData(prev => applyBendToData(prev, noteId, nextDir, visibility));
    }, [setData, visibility]);

    const toBoardPoint = useCallback((clientX, clientY) => {
        const svg = svgElementRef?.current;
        if (svg && svg.getScreenCTM) {
            const ctm = svg.getScreenCTM();
            if (ctm && svg.createSVGPoint) {
                const p = svg.createSVGPoint();
                p.x = clientX;
                p.y = clientY;
                const bp = p.matrixTransform(ctm.inverse());
                return { x: bp.x, y: bp.y };
            }
        }
        return { x: clientX, y: clientY };
    }, [svgElementRef]);

    useEffect(() => {
        if (!active) {
            dragRef.current = null;
            setPreview(null);
            return;
        }
        const onMove = (event) => {
            const d = dragRef.current;
            if (!d) return;
            const p0 = toBoardPoint(d.clientX, d.clientY);
            const p1 = toBoardPoint(event.clientX, event.clientY);
            const dx = p1.x - p0.x, dy = p1.y - p0.y;
            if (!d.moved && Math.hypot(dx, dy) < 8) return;
            d.moved = true;
            const s = stringIndexOf(d.noteId);
            // 两块板弦都沿 x 横排，dy 正负即弦号增/减方向（s+1 在 +y 侧）
            const rawDir = Math.abs(dy) > 1 ? (dy < 0 ? -1 : 1) : (d.dir || -1);
            const dir = normalizeBendDir(s, rawDir);
            if (d.dir !== dir || !d.previewOn) {
                d.dir = dir;
                d.previewOn = true;
                setPreview({ noteId: d.noteId, dir });
            }
        };
        const onUp = (event) => {
            const d = dragRef.current;
            if (!d) return;
            dragRef.current = null;
            setPreview(null);
            if (event.type === 'pointercancel') return;
            if (event.button !== undefined && event.button !== 0) return;
            const s = stringIndexOf(d.noteId);
            if (s == null) return;
            if (d.moved) {
                const next = d.dir ?? d.startDir ?? normalizeBendDir(s, -1);
                commitBend(d.noteId, normalizeBendDir(s, next));
            } else {
                commitBend(d.noteId, cycleBendDir(s, d.startDir));
            }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            dragRef.current = null;
            setPreview(null);
        };
    }, [active, commitBend, toBoardPoint]);

    const handleNoteMouseDown = useCallback((event, noteId) => {
        if (!active) return false;
        if (event.button !== 0) return true; // 非左键在推弦模式下不启动普通连线
        const cur = dataRef.current[noteId] || {};
        const vis = cur.visibility || visibility;
        if (vis !== 'visible' && vis !== 'selected') {
            // 未点亮音上不标推弦，吞掉按下避免触发划音幽灵/着色
            event.preventDefault();
            event.stopPropagation();
            return true;
        }
        event.preventDefault();
        event.stopPropagation();
        dragRef.current = {
            noteId,
            clientX: event.clientX,
            clientY: event.clientY,
            startDir: cur.bend && cur.bend.dir != null ? cur.bend.dir : null,
            dir: null,
            moved: false,
        };
        return true;
    }, [active, visibility]);

    const handleNoteClick = useCallback((event, noteId) => {
        if (!active) return false;
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        return true;
    }, [active]);

    return { preview, handleNoteMouseDown, handleNoteClick };
}
