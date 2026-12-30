// 拼接区（Stitch Dock）模型：普通模式成图的横向拼接队列，按「区块」分组
// 区块 = { id, items: [条目] }；条目 = 板面快照（state）+ 展示设置（opts，含水平/垂直截断）。
// 拼接核心不变量：指板 Y 向几何恒定（不随品窗变化），各图按指板坐标上下对齐；
// 垂直截断只裁掉上下留白，剩余部分按其所在位置参与对齐。
// 本模块保持纯 JS（可被 node 冒烟测试），渲染相关能力在 StitchDock.jsx / stitchExport.js。

import { CONSTS } from "../constants.js";
import { boardGeometry, generateNotes, computeNoteName, computeNoteIndex } from "./fretboardCalculations.js";
import { LEVEL1_COLORS, tintAt } from "../colorConfig.js";

const KEY = "fretboard-stitch";

// ============ 本地存储（localStorage + 滚动备份 ×3） ============

const isItem = (v) => !!v && typeof v === "object" && !!v.state && typeof v.state === "object";
const isBlock = (v) => !!v && typeof v === "object" && Array.isArray(v.items);

// 存量数据兼容：旧版直接存条目数组（单队列）→ 包成一个区块；空区块一律不落库
export function normalizeStitchBlocks(raw) {
	if (!Array.isArray(raw)) return [];
	const blocks = raw.filter(isBlock)
		.map(b => ({
			id: typeof b.id === "string" && b.id ? b.id : newBlockId(),
			items: b.items.filter(isItem).map(it => (it.id ? it : { ...it, id: newStitchId() })),
		}))
		.filter(b => b.items.length);
	if (blocks.length) return blocks;
	const legacy = raw.filter(isItem).map(it => (it.id ? it : { ...it, id: newStitchId() }));
	return legacy.length ? [{ id: newBlockId(), items: legacy }] : [];
}

export function loadStitch() {
	try {
		const raw = localStorage.getItem(KEY);
		return normalizeStitchBlocks(raw ? JSON.parse(raw) : []);
	} catch (error) {
		console.error("读取拼接区失败:", error);
		return [];
	}
}

export function persistStitch(blocks) {
	try {
		for (let i = 2; i >= 1; i--) {
			const cur = localStorage.getItem(`fretboard-stitch-bak-${i}`);
			if (cur) localStorage.setItem(`fretboard-stitch-bak-${i + 1}`, cur);
		}
		const prev = localStorage.getItem(KEY);
		if (prev) localStorage.setItem("fretboard-stitch-bak-1", prev);
		localStorage.setItem(KEY, JSON.stringify(blocks));
	} catch (error) {
		console.error("保存拼接区失败:", error);
	}
}

export function newStitchId() {
	return `st-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function newBlockId() {
	return `sb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// ============ 区块操作（纯函数：入参 blocks 不改写，返回新数组） ============

// 定位条目：{ block, index, item }；找不到返回 null
export function findStitchItem(blocks, itemId) {
	for (const block of blocks || []) {
		const index = block.items.findIndex(it => it.id === itemId);
		if (index !== -1) return { block, index, item: block.items[index] };
	}
	return null;
}

// 新图默认进最新区块（末尾）末尾；一个区块都没有时建第一个
export function appendStitchItem(blocks, item) {
	if (!blocks.length) return [{ id: newBlockId(), items: [item] }];
	const last = blocks[blocks.length - 1];
	return [...blocks.slice(0, -1), { ...last, items: [...last.items, item] }];
}

// 移除单张；被清空的区块随之消失（没这张就原样返回，引用不变）
export function removeStitchItem(blocks, itemId) {
	if (!findStitchItem(blocks, itemId)) return blocks;
	return blocks
		.map(b => ({ ...b, items: b.items.filter(it => it.id !== itemId) }))
		.filter(b => b.items.length);
}

export function removeStitchBlock(blocks, blockId) {
	const next = blocks.filter(b => b.id !== blockId);
	return next.length === blocks.length ? blocks : next;
}

// 拖到下方：把该张移出原区块，单独成立一个新区块（追加到末尾）
export function moveStitchItemToNewBlock(blocks, itemId) {
	const found = findStitchItem(blocks, itemId);
	if (!found) return blocks;
	return [...removeStitchItem(blocks, itemId), { id: newBlockId(), items: [found.item] }];
}

// 拖到另一张上：同区块=换位（沿用旧语义：先摘除再插到目标原位），跨区块=移入目标所在位置
export function moveStitchItem(blocks, itemId, targetItemId) {
	if (itemId === targetItemId) return blocks;
	const src = findStitchItem(blocks, itemId);
	const dst = findStitchItem(blocks, targetItemId);
	if (!src || !dst) return blocks;
	const next = blocks.map(b => {
		const items = b.items.filter(it => it.id !== itemId);
		if (b.id !== dst.block.id) return { ...b, items };
		items.splice(Math.min(dst.index, items.length), 0, src.item);
		return { ...b, items };
	});
	return next.filter(b => b.items.length);
}

// ============ 单图裁剪框 ============

// 音名只影响文字不影响几何，裁剪计算不需要唱名真值
const NO_SOLFEGE = () => "";
function notesOf(state) {
	return generateNotes(
		state.startFret,
		state.endFret,
		state.data,
		state.displayMode,
		state.rootNote,
		state.enharmonic,
		state.visibility,
		(fret, string) => computeNoteName(fret, string, state.enharmonic),
		computeNoteIndex,
		NO_SOLFEGE
	);
}

// 可见音符（含选中态）联合范围 → 裁剪框；无可见音符 / 未开截断返回 null（整框）。
// pad 语义：左右 14；上下含品数标尺 30、关标尺 8；窗口退化下限 120×80。
export function stitchCropBox(state, opts = {}, full) {
	if (!opts.horizontalCrop && !opts.verticalCrop) return null;
	const R = CONSTS.circleRadius;
	const notes = notesOf(state);
	let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
	Object.entries(state.data || {}).forEach(([id, n]) => {
		if (!n || (n.visibility !== "visible" && n.visibility !== "selected")) return;
		const p = notes.find(q => q.id === id);
		if (!p) return;
		minX = Math.min(minX, p.x - R); maxX = Math.max(maxX, p.x + R);
		minY = Math.min(minY, p.y - R); maxY = Math.max(maxY, p.y + R);
	});
	if (minX === Infinity) return null;
	const padX = 14, padY = opts.includeMarkers === false ? 8 : 30;
	let cx = full.x, cy = full.y, cw = full.w, ch = full.h;
	if (opts.horizontalCrop) {
		const x1 = Math.max(full.x, minX - padX), x2 = Math.min(full.x + full.w, maxX + padX);
		cx = x1; cw = Math.max(120, x2 - x1);
	}
	if (opts.verticalCrop) {
		const y1 = Math.max(full.y, minY - padY), y2 = Math.min(full.y + full.h, maxY + padY);
		cy = y1; ch = Math.max(80, y2 - y1);
	}
	return { x: cx, y: cy, w: cw, h: ch };
}

// 单条目 → 渲染框：full=整板框，vb=实际输出框（含截断）。y 方向锚定指板坐标。
export function stitchFrame(item) {
	const geo = boardGeometry(item.state.startFret, item.state.endFret);
	const full = { x: geo.svgViewBoxX, y: geo.svgViewBoxY, w: geo.svgViewBoxWidth, h: geo.svgViewBoxHeight };
	const crop = stitchCropBox(item.state, item.opts || {}, full);
	const vb = crop || full;
	return { full, vb, crop };
}

// ============ 拼接布局（从左到右 + 指板上下对齐 + 段间分割） ============
// 所有长度均为 SVG 单位；gap 为段间留白，divider 竖线位于留白中央。
// segs[i] = { x, y, w, h, vb, full }：x 为拼接画布内左缘，y 已按指板坐标换算
// （y = vb.y - unionY，即"截断后剩余部分落在画布何处"）。

export function stitchLayout(items, { gap = 26 } = {}) {
	if (!items.length) return { w: 0, h: 0, segs: [], dividers: [] };
	const frames = items.map(stitchFrame);
	const unionY = Math.min(...frames.map(f => f.vb.y));
	const unionB = Math.max(...frames.map(f => f.vb.y + f.vb.h));
	const unionH = unionB - unionY;
	let x = 0;
	const segs = frames.map((f, i) => {
		const seg = { x, y: f.vb.y - unionY, w: f.vb.w, h: f.vb.h, vb: f.vb, full: f.full };
		x += f.vb.w + (i < frames.length - 1 ? gap : 0);
		return seg;
	});
	const dividers = [];
	for (let i = 0; i < frames.length - 1; i++) {
		dividers.push(segs[i].x + segs[i].w + gap / 2);
	}
	return { w: x, h: unionH, y0: unionY, segs, dividers, gap };
}

// 复制/下载输出分辨率：3 倍 SVG 单位，与单板复制 canvas 的 scale=3 一致；
// 超高/超宽拼接按上限收缩（下限只防退化成 0）
export function stitchScale(layout, { targetHeight = 1440, maxWidth = 8192, maxScale = 3 } = {}) {
	if (!layout || !layout.h || !layout.w) return 1;
	return Math.max(0.05, Math.min(targetHeight / layout.h, maxWidth / layout.w, maxScale));
}

// #rrggbb / rgb() → rgba()（分割线取主题文字色降透明度；解析失败原样返回）
export function withAlpha(color, alpha) {
	if (!color) return color;
	const hex = color.match(/^#([0-9a-f]{6})$/i);
	if (hex) {
		const n = parseInt(hex[1], 16);
		return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
	}
	const rgb = color.match(/^rgba?\(([^)]+)\)$/i);
	if (rgb) {
		const parts = rgb[1].split(",").map(s => parseFloat(s));
		return `rgba(${parts[0]}, ${parts[1] ?? 0}, ${parts[2] ?? 0}, ${alpha})`;
	}
	return color;
}

// ============ 统一色系（仅拼接渲染，不改写条目数据） ============

// 第一张图的色系名：全部非透明色系音符的颜色名恰为一个时有效；
// 白色/透明色不算色系色，零种或多种都视为无效（设置不生效）
export function unifySchemeOf(items) {
	if (!Array.isArray(items) || !items.length) return null;
	const names = new Set();
	Object.entries(items[0].state?.data || {}).forEach(([, n]) => {
		if (!n || typeof n !== "object") return;
		const c = n.color;
		const cname = c && typeof c === "object" ? c.name : c;
		if (cname && cname !== "white" && cname !== "trans" && cname in LEVEL1_COLORS) names.add(cname);
	});
	return names.size === 1 ? [...names][0] : null;
}

// 勾选后第 k 张的重涂态：全部色系音符统一成第一张的色系，深浅按 k/(N-1) 线性分布
//（第 1 张最浅，往后逐张加深，任意张数单调）；透明音（幽灵音）与白色不动；
// 无效（多色系/无色系）时原样返回。
export function unifyStitchState(items, k) {
	if (!Array.isArray(items) || !items[k]) return null;
	const name = unifySchemeOf(items);
	if (!name) return items[k].state;
	const total = items.length;
	const custom = tintAt(name, total > 1 ? k / (total - 1) : 0);
	const data = { ...items[k].state.data };
	Object.entries(data).forEach(([id, n]) => {
		if (!n || typeof n !== "object") return;
		const c = n.color;
		const cname = c && typeof c === "object" ? c.name : c;
		if (cname && cname !== "white" && cname !== "trans" && cname in LEVEL1_COLORS) {
			data[id] = { ...n, color: { name, custom } };
		}
	});
	return { ...items[k].state, data };
}
