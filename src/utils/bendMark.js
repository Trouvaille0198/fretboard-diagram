// 推弦记号（静态按弦标注）：存在音符对象 note.bend = { dir } 上（dir 为弦号增量：
// +1 = 向大弦号/6弦方向推，-1 = 向小弦号/1弦方向推；0 <= string + dir <= 5）。
// 外观 = 吉他谱标准弯折箭头（Guitar Pro / MuseScore 六线谱规范）：水平起笔，
// 平滑指数弯折至垂直箭轴，顶端配利落实心三角箭头，终点不画圆点——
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

// 标准吉他谱推弦箭头几何（Guitar Pro / MuseScore / 六线谱规范）：
// 起点从音符右侧严格水平出线（切线 = +fretUnit），平滑指数加速弯折至严格垂直（切线 = dir * stringUnit），
// 顶端配窄长利落的谱面标准实心三角箭头（高:宽 ≈ 1.45:1，无终点圆点）。
// 主指板与圆点留 3px 清晰呼吸间隙，紧凑和弦小图贴圆周起笔；横/竖图自动转置。
export function bendGlyph({
	cx,
	cy,
	r,
	stringSpacing,
	fretSpacing,
	dir,
	fretUnit = { x: 1, y: 0 },
	stringUnit = { x: 0, y: 1 },
}) {
	const fSp = fretSpacing != null ? fretSpacing : Math.max(stringSpacing * 1.25, r * 3.2);
	const at = (df, ds) => ({
		x: cx + fretUnit.x * df + stringUnit.x * (dir * ds),
		y: cy + fretUnit.y * df + stringUnit.y * (dir * ds),
	});
	const roomy = Math.max(0, Math.min(1, (fSp / r - 2.4) / 1.4));
	const fRatio = Math.max(0, Math.min(1, (fSp / stringSpacing - 1.0) / 0.35));

	// 垂直箭轴：主指板落在本品格内（0.415*fSp ≈ 33px），既避开邻弦圆点，又离品丝（0.50*fSp=40px）留出 7px 清晰空气；
	// 紧凑和弦小图落到品间通道（0.48*fSp），确保与圆点不粘连。
	const shaftDf = roomy > 0.5 ? Math.min(0.415 * fSp, 1.66 * r) : Math.min(0.50 * fSp, 1.66 * r);
	// 主指板留出 0.12r 呼吸间隙水平起笔；紧凑小图从圆缘起笔避免压邻品圆点
	const startDf = roomy > 0.5 ? r + 0.12 * r : 0.72 * r;
	const startDs = roomy > 0.5 ? 0 : (0.28 - 0.12 * fRatio) * r;

	// 舒展推弦高度：主指板 0.90*弦距，横向小图 0.80*弦距，紧凑竖图 0.70*弦距
	const tipDs = (0.70 + 0.10 * fRatio + 0.10 * roomy) * stringSpacing;
	// 实心三角箭头：主指板窄长利落（高:宽 ≈ 1.43:1），紧凑小图略宽以确保小字号下箭翼清晰突出于线宽
	const arrowLen = (0.64 - 0.04 * roomy) * r;
	const arrowHalfW = arrowLen * (0.46 - 0.11 * roomy);
	const baseDs = tipDs - arrowLen;

	const dx = Math.max(0.1 * r, shaftDf - startDf);
	const dy = Math.max(0.2 * r, baseDs - startDs);

	const s = at(startDf, startDs);
	const c1 = at(startDf + dx * (0.72 + 0.06 * roomy), startDs);
	const c2 = at(shaftDf, startDs + dy * (0.34 - 0.04 * roomy));
	const bx = at(shaftDf, baseDs + arrowLen * 0.08);
	const e = at(shaftDf, tipDs);
	const p1 = at(shaftDf - arrowHalfW, baseDs);
	const p2 = at(shaftDf + arrowHalfW, baseDs);

	const f = (n) => Number(n.toFixed(2));
	return {
		s, c1, c2, e, bx, p1, p2,
		d: `M ${f(s.x)} ${f(s.y)} C ${f(c1.x)} ${f(c1.y)}, ${f(c2.x)} ${f(c2.y)}, ${f(bx.x)} ${f(bx.y)}`,
		points: `${f(e.x)},${f(e.y)} ${f(p1.x)},${f(p1.y)} ${f(p2.x)},${f(p2.y)}`,
	};
}
