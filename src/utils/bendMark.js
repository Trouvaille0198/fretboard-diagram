// 推弦记号（静态按弦标注）：存在音符对象 note.bend = { dir } 上（dir 为弦号增量：
// +1 = 向大弦号/6弦方向推，-1 = 向小弦号/1弦方向推；0 <= string + dir <= 5）。
// 外观 = 斜出直箭头，从本音圆点边缘伸向「邻弦圆点之间的斜角空档」，终点不画圆点——
// 与沿弦两点相连的滑弦/横按连线（两个圆点 + 沿弦方向）天然区分。
// 纯几何无 DOM：FretboardSVG（指板 / 指法图编辑弹窗）与 figSvg（谱面内嵌和弦小图）共用同一公式。

export const BEND_PRESET_ID = 'bend';
import { EXPORT_PAPER } from '../colorConfig.js';
export const BEND_COLOR = EXPORT_PAPER.bend;

export function stringIndexOf(noteId) {
	const m = /-s(\d+)$/.exec(String(noteId || ''));
	return m ? parseInt(m[1], 10) : null;
}

// 合法推弦方向（与动图 bd 一致：s0=1弦在顶无上邻只能往 +1 推，s5=6弦在底只能往 -1 推）
export function validBendDirs(stringIndex) {
	const s = Number(stringIndex);
	if (s === 0) return [1];
	if (s === 5) return [-1];
	return [-1, 1];
}

export function normalizeBendDir(stringIndex, dir) {
	const want = Number(dir) < 0 ? -1 : 1;
	const dirs = validBendDirs(stringIndex);
	return dirs.includes(want) ? want : dirs[0];
}

// 单击循环：无 → 方向1 → 方向2 → 无（边缘弦只有一个方向：无 → 唯一方向 → 无）
export function cycleBendDir(stringIndex, curDir) {
	const dirs = validBendDirs(stringIndex);
	if (curDir == null) return dirs[0];
	const i = dirs.indexOf(Number(curDir));
	if (i < 0) return dirs[0];
	return i + 1 < dirs.length ? dirs[i + 1] : null;
}

// 不可变写入/清除音符推弦标记：内容不变返回原引用（不产空撤销步、不触发无效重渲染）
export function applyBendToData(data, noteId, nextDir, visibility = 'transparent') {
	const prev = data || {};
	const cur = prev[noteId];
	if (!cur) return data;
	const vis = cur.visibility || visibility;
	if (vis !== 'visible' && vis !== 'selected') return data;
	const s = stringIndexOf(noteId);
	const norm = nextDir == null || s == null ? null : normalizeBendDir(s, nextDir);
	const curDir = cur.bend && cur.bend.dir != null ? normalizeBendDir(s, cur.bend.dir) : null;
	if (curDir === norm) return data;
	const nextNote = { ...cur };
	if (norm == null) delete nextNote.bend;
	else nextNote.bend = { ...(cur.bend || {}), dir: norm };
	return { ...prev, [noteId]: nextNote };
}

// 斜出直箭头几何：线身起点 s 在圆内（bend 层画在圆点下层，被不透明圆点盖住 → 视觉正好从圆周长出、不留缝不叠字），
// 箭尖 e 落在「邻弦圆点之间的斜角空档」(1.2r, 0.58*stringSpacing)，箭头三角整体在圆外。
// at(df, ds)：df = 沿品轴增量(px)，ds = 沿推弦方向跨弦增量(px，内部乘 dir*stringUnit)。
export function bendGlyph({ cx, cy, r, stringSpacing, dir, fretUnit = { x: 1, y: 0 }, stringUnit = { x: 0, y: 1 } }) {
	const at = (df, ds) => ({
		x: cx + fretUnit.x * df + stringUnit.x * (dir * ds),
		y: cy + fretUnit.y * df + stringUnit.y * (dir * ds),
	});
	const s = at(0.5 * r, 0.4 * r);
	const e = at(1.2 * r, 0.58 * stringSpacing);
	const dx = e.x - s.x, dy = e.y - s.y, len = Math.hypot(dx, dy) || 1;
	const ux = dx / len, uy = dy / len;
	const arrowLen = 0.68 * r, halfW = arrowLen * 0.38;
	const bx = e.x - ux * arrowLen, by = e.y - uy * arrowLen;
	const p1 = { x: bx - uy * halfW, y: by + ux * halfW };
	const p2 = { x: bx + uy * halfW, y: by - ux * halfW };
	const f = (n) => Number(n.toFixed(2));
	return {
		s, e, bx: { x: bx, y: by }, p1, p2,
		d: `M ${f(s.x)} ${f(s.y)} L ${f(e.x)} ${f(e.y)}`,
		points: `${f(e.x)},${f(e.y)} ${f(p1.x)},${f(p1.y)} ${f(p2.x)},${f(p2.y)}`,
	};
}
