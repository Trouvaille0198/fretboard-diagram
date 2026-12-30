// 和弦谱排版纯计算（无 DOM 依赖，页面 ChordChartView 与 PNG/PDF 导出完全共用）
import { expandSong, effectiveHouses } from "./chartPlayback.js";
import { unfoldPasses } from "./chordChartModel.js";

// 该拍单元是否真的有可绘制的指法图（至少一个可见音；与 FigView 同口径）
export function figVisible(u) {
	return !!(
		u &&
		u.fig &&
		Object.keys(u.fig).some(
			(k) => !k.startsWith("conn") && k !== "connections" && (u.fig[k] || {}).visibility === "visible"
		)
	);
}

// 某小节实际生效的调（含前面小节的转调标记 + 曲谱等音设置）
export function effectiveKeyAt(song, mi) {
	let key = {
		root: song?.key?.root ?? 0,
		minor: !!song?.key?.minor,
		enharmonic: song?.enharmonic,
	};
	const ms = song?.measures || [];
	for (let i = 0; i <= mi && i < ms.length; i++) {
		const m = ms[i];
		if (m && m.keyRoot != null) {
			key = { root: m.keyRoot, minor: !!m.keyMinor, enharmonic: song?.enharmonic };
		}
	}
	return key;
}

// 拍上无和弦时的度数基准：向前找最近的一个和弦及其所在小节
export function nearestPrevChordRef(measures, mi, si, half) {
	const ms = measures || [];
	for (let m = Math.min(mi, ms.length - 1); m >= 0; m--) {
		const slots = ms[m]?.slots || [];
		const sStart = Math.min(slots.length - 1, m === mi ? si : slots.length - 1);
		for (let s = sStart; s >= 0; s--) {
			const sl = slots[s];
			const units = sl && sl.split ? sl.split : (sl ? [sl] : []);
			const hStart = Math.min(
				units.length - 1,
				m === mi && s === si ? (half == null ? units.length - 1 : half) : units.length - 1
			);
			for (let h = hStart; h >= 0; h--) {
				const u = units[h];
				if (u && u.kind === "chord" && u.chord) return { chord: u.chord, mi: m };
			}
		}
	}
	return null;
}

// 拍上无和弦时的度数基准：向前找最近的一个和弦
export function nearestPrevChord(measures, mi, si, half) {
	return nearestPrevChordRef(measures, mi, si, half)?.chord ?? null;
}

// 简略模式：两拍并一格的配对逻辑（页面与导出完全共用）
export function compactPairUnits(slots, siA, siB, withFigs = false) {
	const one = (sl, si) => {
		if (!sl) return [];
		if (sl.split) return [{ u: sl.split[0], si, half: 0 }];
		if (sl.kind !== "empty") return [{ u: sl, si, half: null }];
		return withFigs && figVisible(sl) ? [{ u: sl, si, half: null }] : [];
	};
	const A = one(slots[siA], siA);
	const B = siB != null ? one(slots[siB], siB) : [];
	const isChord = (x) => !!x && x.u.kind === "chord" && !!x.u.chord;
	if (A.length && B.length && isChord(A[0]) && isChord(B[0])) return [A[0], B[0]];
	return withFigs ? [...A, ...B] : [...A, ...B].slice(0, 1);
}

// 计算一小节内图行的槽位分组与每个有图组的列区间 [startCol, endCol)
// 锚定原则：每个指法图固定从自身拍列 gi 起向右延伸到相邻下一个有图拍之前（永不越界重叠），
// 既让图紧贴它所属的和弦拍，又给宽品窗（6..10 品）留出自然伸展空间，绝不拉成失真扁饼。
export function computeMeasureFigSpans(slots, compactView = false) {
	const safeSlots = Array.isArray(slots) ? slots : [];
	const groups = compactView
		? Array.from({ length: Math.ceil(safeSlots.length / 2) }, (_, k) => ({
				key: k * 2,
				units: compactPairUnits(safeSlots, k * 2, k * 2 + 1 < safeSlots.length ? k * 2 + 1 : null, true),
		  }))
		: safeSlots.map((sl, si) => ({
				key: si,
				units: (sl.split || [sl]).map((u, h) => ({ u, si, half: sl.split ? h : null })),
		  }));
	const figIdxs = [];
	groups.forEach((g, i) => {
		if (g.units.some(({ u }) => figVisible(u))) figIdxs.push(i);
	});
	const spans = figIdxs.map((gi, fi) => {
		const next = fi < figIdxs.length - 1 ? figIdxs[fi + 1] : groups.length;
		const paired = groups[gi].units.length > 1;
		// 单图向右借用空拍（不与右侧有图组重叠）；双图挤在同一格内不向右扩张
		const end = paired ? gi + 1 : Math.max(gi + 1, next);
		return {
			key: groups[gi].key,
			col: gi,
			span: end - gi,
			paired,
			units: groups[gi].units,
		};
	});
	return { colCount: groups.length || 1, spans };
}

// 演奏首次出现序号映射（反复展开后的真实小节序号）
export function computePlayedFirst(song) {
	const map = new Map();
	try {
		expandSong(song).forEach((mi, i) => {
			if (!map.has(mi)) map.set(mi, i);
		});
	} catch (e) {
		/* 防御：展开失败退回原始序 */
	}
	return map;
}

// 按每行 per 小节 + lineBreak 手动换行切分系统行，并预计算每行共享的对齐元数据
export function buildChartLayout(song, per = 4, opts = {}) {
	const measures = song?.measures || [];
	const cols = Math.max(1, Math.floor(Number(per) || 4));
	const repToggle = opts.repToggle || null;
	const voltaEff = effectiveHouses(measures);
	let uPasses = [];
	try {
		uPasses = unfoldPasses(measures);
	} catch (e) {
		uPasses = [];
	}
	const playedFirst = computePlayedFirst(song);

	const rawRows = [];
	const rowStartSet = new Set();
	let cur = [];
	let start = 0;
	measures.forEach((m, mi) => {
		if (m && m.lineBreak && cur.length) {
			rawRows.push({ start, indices: cur });
			rowStartSet.add(mi);
			cur = [];
		}
		if (!cur.length) start = mi;
		cur.push(mi);
		if (cur.length === cols) {
			rawRows.push({ start, indices: cur });
			rowStartSet.add(mi + 1);
			cur = [];
		}
	});
	if (cur.length) rawRows.push({ start, indices: cur });

	const rows = rawRows.map((r, rowIndex) => {
		const rowHasFig = r.indices.some((mi) =>
			(measures[mi]?.slots || []).some((sl) => (sl.split || [sl]).some((u) => figVisible(u)))
		);
		const rowHasLyrics = r.indices.some((mi) => String(measures[mi]?.lyrics || "").trim().length > 0);
		const rowHasVolta = r.indices.some((mi) => !!voltaEff[mi]);
		const rowHasTags = r.indices.some((mi) => {
			const m = measures[mi];
			return !!(m?.section || m?.keyRoot != null || repToggle?.has(mi));
		});
		return {
			rowIndex,
			start: r.start,
			indices: r.indices,
			isBreak: !!measures[r.start]?.lineBreak,
			rowHasFig,
			rowHasLyrics,
			rowHasVolta,
			rowHasTags,
		};
	});

	return { rows, rowStartSet, voltaEff, uPasses, playedFirst, per: cols };
}
