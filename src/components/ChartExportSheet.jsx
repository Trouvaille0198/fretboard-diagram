// 导出专用谱面（PNG 长图 / PDF 分页共用）——白纸黑字排版，100% 内联样式与字面值颜色：
// 经 SVG <foreignObject> 栅格化时不依赖外部样式表 / CSS 变量，所见即所得。
import React from "react";
import { chordSignParts } from "../utils/chordLib";
import { keySpellOf, keyLabelText, normalizeBoldRanges, normalizeFigOpts, unfoldPasses } from "../utils/chordChartModel";
import { expandSong, effectiveHouses } from "../utils/chartPlayback";
import { boardFigData, figSvg, figGeometry } from "../utils/chordFig";
import { EXPORT_PAPER } from "../colorConfig";

export const PDF_LAYOUT = {
	pageW: 1120,
	pageH: 792,
	padX: 54,
	padTop: 34,
	padBottom: 34,
	headerFullH: 74,
	headerCompactH: 36,
	headerGap: 12,
	footerReserve: 22,
	rowGap: 16,
};
PDF_LAYOUT.contentW = PDF_LAYOUT.pageW - PDF_LAYOUT.padX * 2;

export const LONG_LAYOUT = {
	width: 1280,
	padX: 64,
	padTop: 44,
	padBottom: 44,
	headerFullH: 82,
	headerCompactH: 40,
	headerGap: 16,
	rowGap: 20,
};
LONG_LAYOUT.contentW = LONG_LAYOUT.width - LONG_LAYOUT.padX * 2;

const FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Helvetica Neue", Arial, sans-serif';
const { white: PAPER_WHITE, black: INK_BOLD, ink: INK, ink2: INK2, body: INK_BODY, muted: MUTED, faint: FAINT, hairline: HAIRLINE, keyMark: KEY_MARK, badge: BADGE_COLOR, tints: PAPER_TINTS, figTheme: FIG_THEME } = EXPORT_PAPER;

export function effectiveKeyAt(song, mi) {
	let key = { root: song.key?.root ?? 0, minor: !!song.key?.minor, enharmonic: song.enharmonic };
	for (let i = 0; i <= mi && song.measures.length; i++) {
		const m = song.measures[i];
		if (m && m.keyRoot != null) key = { root: m.keyRoot, minor: !!m.keyMinor, enharmonic: song.enharmonic };
	}
	return key;
}

function nearestPrevChord(measures, mi, si, half) {
	for (let m = mi; m >= 0; m--) {
		const slots = measures[m]?.slots || [];
		const sStart = Math.min(slots.length - 1, m === mi ? si : slots.length - 1);
		for (let s = sStart; s >= 0; s--) {
			const sl = slots[s];
			const us = sl && sl.split ? sl.split : (sl ? [sl] : []);
			const hStart = Math.min(us.length - 1, m === mi && s === si ? (half == null ? us.length - 1 : half) : us.length - 1);
			for (let h = hStart; h >= 0; h--) {
				const u = us[h];
				if (u && u.kind === "chord" && u.chord) return u.chord;
			}
		}
	}
	return null;
}

// 和弦记号：音名模式基线对齐（A9sus4 不拆成数学上标）；数字级数沿用 8pu 上标风格但更紧凑
function ExportSign({ chord, display, viewKey, size = 22 }) {
	const parts = chordSignParts(chord, display, viewKey);
	if (!parts) return null;
	const isName = display === "name";
	const sup = !isName && /^[0-9]/.test(parts.suffix || "");
	const m = /^([0-9]+)(.*)$/.exec(parts.suffix || "");
	return (
		<span style={{ display: "inline-flex", alignItems: isName ? "baseline" : (sup ? "flex-start" : "center"), justifyContent: "center", lineHeight: 1, color: INK, whiteSpace: "nowrap" }}>
			<span style={{ fontSize: isName ? size * 0.95 : size, fontWeight: isName ? 700 : 800 }}>{parts.degree}</span>
			{m ? (
				<span style={{ fontSize: sup ? size * 0.6 : size * 0.78, fontWeight: 700, alignSelf: sup ? "flex-start" : "center", color: INK2 }}>
					<span style={{ fontSize: sup ? size * 0.68 : size * 0.78 }}>{m[1]}</span>{m[2] || ""}
				</span>
			) : parts.suffix ? (
				<span style={{ fontSize: size * (isName ? 0.8 : 0.72), fontWeight: 700, color: INK2 }}>{parts.suffix}</span>
			) : null}
			{parts.bass ? (
				<span style={{ fontSize: size * 0.5, fontWeight: 600, marginLeft: 1, color: MUTED, alignSelf: "flex-end", marginBottom: 1 }}>{parts.bass}</span>
			) : null}
		</span>
	);
}

function ExportLyric({ text, boldRanges }) {
	const t = String(text || "");
	if (!t) return null;
	const ranges = normalizeBoldRanges(boldRanges || [], t.length);
	const out = [];
	let i = 0, k = 0;
	for (const [a, b] of ranges) {
		if (a > i) out.push(<span key={`n${k++}`}>{t.slice(i, a)}</span>);
		out.push(<span key={`b${k++}`} style={{ fontWeight: 800, color: INK_BOLD }}>{t.slice(a, b)}</span>);
		i = b;
	}
	if (i < t.length) out.push(<span key="tail">{t.slice(i)}</span>);
	return <span>{out}</span>;
}

// 指法小图按自然纵横比等比缩放放进指定像素框（显式写死 svg width/height，不依赖外部 CSS）
function renderFigBox(u, chord, vk, opts, boxW, boxH, figOptsFull) {
	const f = boardFigData(u.fig, chord, vk);
	if (!f || f.fail || !f.points.length) return null;
	const fullOpts = { ...figOptsFull, degMode: opts.degMode, size: opts.size, boxW: undefined, boxH: undefined };
	const nat = figGeometry(f, fullOpts);
	const scale = Math.min(boxW / nat.W, boxH / nat.H);
	const w = Math.max(20, Math.round(nat.W * scale)), h = Math.max(20, Math.round(nat.H * scale));
	const html = figSvg(f, { ...fullOpts, key: vk, theme: FIG_THEME }).replace(/<svg[^>]*>/, m => {
		const clean = m.replace(/\swidth="[^"]*"/g, "").replace(/\sheight="[^"]*"/g, "").replace(/\sstyle="[^"]*"/g, "");
		return clean.replace("<svg ", `<svg width="${w}" height="${h}" style="display:block;margin:0 auto" `);
	});
	return html;
}

function drawBarline(b, rowM, colW, barH) {
	const n = rowM.length;
	const bx = b * colW;
	const lines = [];
	let dotsLeft = false, dotsRight = false, timesBadge = null;
	const addLine = (x, w) => lines.push(<line key={`l${x.toFixed(1)}`} x1={x} y1={0} x2={x} y2={barH} stroke={INK2} strokeWidth={w} strokeLinecap="butt" />);
	if (b === 0) {
		if (rowM[0].repeatStart) { addLine(bx, 3.2); addLine(bx + 5.5, 1.6); dotsRight = true; }
		else addLine(bx, 1.6);
	} else if (b === n) {
		const m = rowM[n - 1];
		if (m.endBar === "final") { addLine(bx - 6.5, 1.6); addLine(bx, 3.4); }
		else if (m.endBar === "double") { addLine(bx - 5, 1.6); addLine(bx, 1.6); }
		else if (m.endBar === "repeatEnd") { addLine(bx - 7, 1.6); addLine(bx, 3.2); dotsLeft = true; if (m.repeatTimes > 1) timesBadge = `×${m.repeatTimes}`; }
		else addLine(bx, 1.6);
	} else {
		const leftM = rowM[b - 1], rightM = rowM[b];
		const endRep = leftM.endBar === "repeatEnd", startRep = !!rightM.repeatStart;
		if (endRep && startRep) { dotsLeft = true; addLine(bx - 6, 1.6); addLine(bx + 6, 1.6); dotsRight = true; }
		else if (endRep) { addLine(bx - 7, 1.6); addLine(bx, 3.2); dotsLeft = true; if (leftM.repeatTimes > 1) timesBadge = `×${leftM.repeatTimes}`; }
		else if (startRep) { addLine(bx, 3.2); addLine(bx + 5.5, 1.6); dotsRight = true; }
		else if (leftM.endBar === "final") { addLine(bx - 6.5, 1.6); addLine(bx, 3.4); }
		else if (leftM.endBar === "double") { addLine(bx - 5, 1.6); addLine(bx, 1.6); }
		else addLine(bx, 1.6);
	}
	const y1 = barH * 0.36, y2 = barH * 0.64, dr = 2.1;
	return (
		<g key={`bar${b}`}>
			{lines}
			{dotsLeft ? <circle cx={bx - 13.5} cy={y1} r={dr} fill={INK2} /> : null}
			{dotsLeft ? <circle cx={bx - 13.5} cy={y2} r={dr} fill={INK2} /> : null}
			{dotsRight ? <circle cx={bx + 13} cy={y1} r={dr} fill={INK2} /> : null}
			{dotsRight ? <circle cx={bx + 13} cy={y2} r={dr} fill={INK2} /> : null}
			{timesBadge ? <text x={bx - 3} y={-3} fontSize={10} fontWeight={800} fill={BADGE_COLOR} textAnchor="end" fontFamily={FONT}>{timesBadge}</text> : null}
		</g>
	);
}

// 一个小节内的指法图占位：按相邻有图组的等分中点划分互不重叠的宽度区间（与谱面同款思路，无跨小节溢出）
function measureFigSpans(slots) {
	const groups = slots.map((sl, si) => ({ key: si, units: (sl.split || [sl]).map((u, h) => ({ u, si, half: sl.split ? h : null })) }));
	const flags = groups.map(g => g.units.some(({ u }) => u && u.fig && Object.keys(u.fig).length));
	const figIdxs = flags.map((f, i) => (f ? i : -1)).filter(i => i >= 0);
	return figIdxs.map((gi, fi) => {
		const prev = fi > 0 ? figIdxs[fi - 1] : null;
		const next = fi < figIdxs.length - 1 ? figIdxs[fi + 1] : null;
		const L = prev == null ? 0 : prev + 1 + Math.ceil((gi - prev - 1) / 2);
		const R = next == null ? groups.length : gi + 1 + Math.ceil((next - gi - 1) / 2);
		return { key: groups[gi].key, units: groups[gi].units, L, span: Math.max(1, R - L) };
	});
}

function ExportRow({ song, rowIndices, per, contentWidth, display, figOpts, showLyrics, uPasses, voltaEff, playedFirst }) {
	const colW = contentWidth / per;
	const rowHasFig = rowIndices.some(mi => {
		const m = song.measures[mi];
		return (m.slots || []).some(sl => (sl.split || [sl]).some(u => u && u.fig && Object.keys(u.fig).length));
	});
	const figRowH = rowHasFig ? (figOpts.orientation === "v" ? 116 : 92) : 0;
	const figGap = rowHasFig ? 12 : 4;
	const beatH = 38; // 节奏格（谱框）高：上下横线 + 小节竖线构成连续谱框
	const rowHasVolta = rowIndices.some(mi => !!voltaEff[mi]);
	const rowHasTags = rowIndices.some(mi => {
		const m = song.measures[mi];
		const prevU = song.measures[mi - 1]?.unfold;
		return m.section || m.keyRoot != null || (m.unfold && (!prevU || prevU.id !== m.unfold.id || uPasses[mi - 1] !== uPasses[mi]));
	});
	const voltaH = rowHasVolta ? 20 : 0;
	const tagsH = rowHasTags ? 19 : 0;
	const topSpacer = (voltaH || tagsH) ? 2 : 4;
	const lyricH = showLyrics && rowIndices.some(mi => String(song.measures[mi].lyrics || "").trim()) ? 25 : 4;
	const playedNo = (playedFirst.get(rowIndices[0]) ?? rowIndices[0]) + 1;

	const runs = [];
	for (let k = 0; k < rowIndices.length; k++) {
		const h = voltaEff[rowIndices[k]];
		if (!h) continue;
		const last = runs[runs.length - 1];
		if (last && last.h === h && last.end === k - 1) last.end = k;
		else runs.push({ h, start: k, end: k });
	}

	return (
		<div data-export-row={rowIndices[0]} style={{ position: "relative", width: contentWidth, fontFamily: FONT, boxSizing: "border-box" }}>
			{/* 演奏序号（行号）放左页边 */}
			<span style={{ position: "absolute", left: -38, top: topSpacer + voltaH + tagsH + figRowH + figGap + 8, fontSize: 10.5, color: FAINT, fontWeight: 700 }}>{playedNo}</span>

			{/* 结尾括线（1. / 2.） */}
			{voltaH ? (
				<div style={{ position: "relative", height: voltaH, width: contentWidth }}>
					{runs.map(r => {
						const left = r.start * colW + 5, width = (r.end - r.start + 1) * colW - 10;
						return (
							<div key={`v${r.start}`} style={{ position: "absolute", left, width, top: 1, height: 17 }}>
								<div style={{ position: "absolute", left: 0, right: 0, top: 0, borderTop: `1.5px solid ${INK2}` }} />
								<div style={{ position: "absolute", left: 0, top: 0, height: 8, borderLeft: `1.5px solid ${INK2}` }} />
								<div style={{ position: "absolute", right: 0, top: 0, height: 8, borderRight: `1.5px solid ${INK2}` }} />
								<span style={{ position: "absolute", left: 6, top: 1, fontSize: 11, fontWeight: 800, color: INK2, lineHeight: 1.25 }}>{r.h}.</span>
							</div>
						);
					})}
				</div>
			) : null}

			{/* 段落排练记号 / 转调 */}
			{tagsH ? (
				<div style={{ position: "relative", height: tagsH, width: contentWidth }}>
					{rowIndices.map((mi, k) => {
						const m = song.measures[mi];
						const prevU = song.measures[mi - 1]?.unfold;
						const passNo = m.unfold && (!prevU || prevU.id !== m.unfold.id || uPasses[mi - 1] !== uPasses[mi]) ? uPasses[mi] : 0;
						return (
							<div key={`tag${mi}`} style={{ position: "absolute", left: k * colW + 7, top: 0, display: "flex", alignItems: "center", gap: 6, height: tagsH }}>
								{m.section ? <span style={{ border: `1.3px solid ${INK}`, borderRadius: 3, padding: "0px 5px", fontSize: 10.5, fontWeight: 800, lineHeight: 1.35, color: INK, background: PAPER_WHITE }}>{m.section}</span> : null}
								{m.keyRoot != null ? <span style={{ fontSize: 11, fontWeight: 800, color: KEY_MARK }}>{keyLabelText(m.keyLetter ?? keySpellOf(m.keyRoot).letter, m.keyAcc ?? 0, !!m.keyMinor)}</span> : null}
								{passNo ? <span style={{ fontSize: 10.5, fontWeight: 800, color: MUTED }}>{passNo}.</span> : null}
							</div>
						);
					})}
				</div>
			) : null}
			<div style={{ height: topSpacer }} />

			{/* 小节内容（标色底 + 图行 + 节奏谱框） */}
			<div style={{ position: "relative", width: contentWidth }}>
				<div style={{ display: "grid", gridTemplateColumns: `repeat(${per}, minmax(0, 1fr))`, columnGap: 0, alignItems: "stretch" }}>
					{rowIndices.map((mi) => {
						const m = song.measures[mi];
						const vk = effectiveKeyAt(song, mi);
						const slots = m.slots && m.slots.length ? m.slots : Array.from({ length: song.timeSig || 4 }, () => ({ kind: "empty" }));
						const nSlots = slots.length;
						const cellW = colW - 16;
						const spans = figRowH ? measureFigSpans(slots) : [];
						return (
							<div key={m.id || mi} data-mi={mi} style={{ position: "relative", boxSizing: "border-box", padding: "0 8px", background: (m.tint && PAPER_TINTS[m.tint]) || "transparent", minWidth: 0 }}>
								{/* 图行：按中点分段的互不重叠区域居中等比绘制 */}
								{figRowH ? (
									<div style={{ position: "relative", height: figRowH, width: cellW }}>
										{spans.map(sp => {
											const boxW = (sp.span / nSlots) * cellW - 6;
											const boxH = figRowH - 2;
											return (
												<div key={sp.key} style={{ position: "absolute", left: (sp.L / nSlots) * cellW + 3, width: boxW, height: boxH, display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}>
													{sp.units.map(({ u, si, half }) => {
														if (!u || !u.fig || !Object.keys(u.fig).length) return null;
														const chord = nearestPrevChord(song.measures, mi, si, half);
														const html = renderFigBox(u, chord, vk, { degMode: figOpts.degMode || "chord", size: 72 }, boxW / sp.units.length, boxH, { orientation: figOpts.orientation || "h" });
														return html ? <span key={half == null ? 0 : half} style={{ display: "flex", justifyContent: "center", alignItems: "center", maxWidth: "100%" }} dangerouslySetInnerHTML={{ __html: html }} /> : null;
													})}
												</div>
											);
										})}
									</div>
								) : null}
								<div style={{ height: figGap }} />

								{/* 节奏谱框：小节线外侧画，这里放拍内容与拍间细线 */}
								<div style={{ display: "grid", gridTemplateColumns: `repeat(${nSlots}, minmax(0, 1fr))`, height: beatH, alignItems: "stretch" }}>
									{slots.map((sl, si) => {
										const units = sl.split || [sl];
										const renderUnit = (u, scale) => (
											<div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", position: "relative", minWidth: 0, height: "100%" }}>
												{u && u.kind === "chord" && u.chord ? <ExportSign chord={u.chord} display={display} viewKey={vk} size={Math.round(21 * scale)} /> : null}
												{u && u.kind === "rest" ? <span style={{ fontSize: 17 * scale, fontWeight: 600, color: MUTED, lineHeight: 1 }}>0</span> : null}
												{u && u.kind === "hold" ? <span style={{ fontSize: 19 * scale, fontWeight: 600, color: INK2, lineHeight: 1 }}>—</span> : null}
												{u && u.rhythm ? <span style={{ position: "absolute", bottom: 2, right: 3, fontSize: 9.5 * scale, color: MUTED, lineHeight: 1 }}>{u.rhythm === "ballad" ? "∼" : u.rhythm === "block" ? "▮" : "③"}</span> : null}
											</div>
										);
										return (
											<div key={si} style={{ display: "flex", alignItems: "stretch", borderLeft: si > 0 ? `1px solid ${HAIRLINE}` : "none", minWidth: 0 }}>
												{units.map((u, h) => (
													<div key={h} style={{ flex: 1, display: "flex", minWidth: 0, borderLeft: h > 0 ? `1px dashed ${HAIRLINE}` : "none", position: "relative" }}>{renderUnit(u, sl.split ? 0.78 : 1)}</div>
												))}
											</div>
										);
									})}
								</div>
							</div>
						);
					})}
				</div>

				{/* 谱框上下横线 + 小节线：只包节奏谱框（图在谱框上方不被竖线切过） */}
				{(() => {
					const staffTop = figRowH + figGap;
					const barW = rowIndices.length * colW;
					return (
						<svg xmlns="http://www.w3.org/2000/svg" width={contentWidth} height={beatH} viewBox={`0 0 ${contentWidth} ${beatH}`}
							style={{ position: "absolute", left: 0, top: staffTop, pointerEvents: "none", overflow: "visible" }}>
							<line x1={0} y1={0} x2={barW} y2={0} stroke={INK2} strokeWidth={1.5} />
							<line x1={0} y1={beatH} x2={barW} y2={beatH} stroke={INK2} strokeWidth={1.5} />
							{Array.from({ length: rowIndices.length + 1 }, (_, b) => drawBarline(b, rowIndices.map(i => song.measures[i]), colW, beatH))}
						</svg>
					);
				})()}
			</div>

			{/* 歌词 */}
			<div style={{ display: "grid", gridTemplateColumns: `repeat(${per}, minmax(0, 1fr))`, columnGap: 0, minHeight: lyricH }}>
				{rowIndices.map(mi => {
					const m = song.measures[mi];
					return (
						<div key={`ly${mi}`} style={{ boxSizing: "border-box", padding: showLyrics ? "4px 9px 0 9px" : "0", fontSize: 12, lineHeight: 1.4, color: INK_BODY, minHeight: lyricH, wordBreak: "break-word", fontFamily: FONT }}>
							{showLyrics ? <ExportLyric text={m.lyrics} boldRanges={m.lyricsBold} /> : null}
						</div>
					);
				})}
			</div>
		</div>
	);
}

function ExportHeader({ song, compact, contentWidth, fullH, compactH }) {
	const kLabel = keyLabelText(song.key?.letter ?? keySpellOf(song.key?.root ?? 0).letter, song.key?.acc ?? 0, !!song.key?.minor);
	const meta = `${kLabel}   ·   ${song.timeSig ?? 4}/${song.timeSigUnit === 8 ? 8 : 4}   ·   ♩ = ${song.bpm ?? 72}`;
	if (compact) {
		return (
			<div data-export-header style={{ height: compactH, boxSizing: "border-box", borderBottom: `1px solid ${HAIRLINE}`, display: "flex", alignItems: "center", justifyContent: "space-between", fontFamily: FONT }}>
				<span style={{ fontSize: 13, fontWeight: 700, color: INK2 }}>{song.name || "未命名曲目"}</span>
				<span style={{ fontSize: 11.5, color: MUTED, whiteSpace: "pre" }}>{meta}</span>
			</div>
		);
	}
	return (
		<div data-export-header style={{ height: fullH, boxSizing: "border-box", borderBottom: `1.5px solid ${INK2}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", fontFamily: FONT, paddingBottom: 8 }}>
			<div style={{ fontSize: 28, fontWeight: 800, color: INK, letterSpacing: 0.5, lineHeight: 1.15, maxWidth: contentWidth, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{song.name || "未命名曲目"}</div>
			<div style={{ marginTop: 5, fontSize: 12.5, color: MUTED, letterSpacing: 0.5, whiteSpace: "pre" }}>{meta}</div>
		</div>
	);
}

export function ChartExportSheet({ song, display = "degree", figOpts, per = 4, showLyrics = true, mode = "long", pageRows = null, pageIndex = 0, pageCount = 1, layout }) {
	const fig = { orientation: "h", degMode: "chord", ...normalizeFigOptsSafe(figOpts) };
	const playedFirst = new Map();
	try { expandSong(song).forEach((mi, i) => { if (!playedFirst.has(mi)) playedFirst.set(mi, i); }); } catch (e) { /* 忽略 */ }
	const voltaEff = effectiveHouses(song.measures || []);
	const uPasses = unfoldPassesSafe(song.measures || []);

	if (mode === "page") {
		const L = layout || PDF_LAYOUT;
		const isFirst = pageIndex === 0;
		return (
			<div style={{ width: L.pageW, height: L.pageH, boxSizing: "border-box", padding: `${L.padTop}px ${L.padX}px ${L.padBottom}px`, background: PAPER_WHITE, position: "relative", overflow: "hidden", fontFamily: FONT }}>
				<ExportHeader song={song} compact={!isFirst} contentWidth={L.contentW} fullH={L.headerFullH} compactH={L.headerCompactH} />
				<div data-export-body style={{ marginTop: isFirst ? L.headerGap : Math.round(L.headerGap * 0.8), display: "flex", flexDirection: "column", gap: L.rowGap }}>
					{(pageRows || []).map(indices => (
						<ExportRow key={indices[0]} song={song} rowIndices={indices} per={per} contentWidth={L.contentW} display={display} figOpts={fig} showLyrics={showLyrics} uPasses={uPasses} voltaEff={voltaEff} playedFirst={playedFirst} />
					))}
				</div>
				{pageCount > 1 ? (
					<div data-export-footer style={{ position: "absolute", left: L.padX, right: L.padX, bottom: 12, display: "flex", justifyContent: "space-between", fontSize: 10.5, color: FAINT, fontFamily: FONT }}>
						<span>第 {pageIndex + 1} / {pageCount} 页</span>
						<span>{song.name || ""}</span>
					</div>
				) : null}
			</div>
		);
	}

	const L = layout || LONG_LAYOUT;
	return (
		<div data-export-sheet style={{ width: L.width, boxSizing: "border-box", padding: `${L.padTop}px ${L.padX}px ${L.padBottom}px`, background: PAPER_WHITE, fontFamily: FONT }}>
			<ExportHeader song={song} compact={false} contentWidth={L.contentW} fullH={L.headerFullH} compactH={L.headerCompactH} />
			<div data-export-body style={{ marginTop: L.headerGap, display: "flex", flexDirection: "column", gap: L.rowGap }}>
				{(pageRows || []).map(indices => (
					<ExportRow key={indices[0]} song={song} rowIndices={indices} per={per} contentWidth={L.contentW} display={display} figOpts={fig} showLyrics={showLyrics} uPasses={uPasses} voltaEff={voltaEff} playedFirst={playedFirst} />
				))}
			</div>
		</div>
	);
}

function normalizeFigOptsSafe(o) { return normalizeFigOpts(o || {}); }
function unfoldPassesSafe(ms) { try { return unfoldPasses(ms); } catch (e) { return []; } }
