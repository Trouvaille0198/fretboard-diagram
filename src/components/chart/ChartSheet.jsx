// 统一和弦谱面渲染组件（编辑态 / 预览态 / PNG 导出 / PDF 分页 100% 共用同一套结构与样式）
import React from "react";
import { SECTION_TINTS } from "../../colorConfig";
import { ChordSign } from "../ChordSign";
import { FigView } from "../ChordFig.jsx";
import { keySpellOf, keyLabelText, normalizeBoldRanges, toggleBoldRange } from "../../utils/chordChartModel";
import { boardFigData, figGeometry } from "../../utils/chordFig";
import {
	figVisible,
	effectiveKeyAt,
	nearestPrevChord,
	compactPairUnits,
	computeMeasureFigSpans,
} from "../../utils/chartSheetLayout";
import { fmt, zh } from "../../i18n";

const TINTS = {
	red: SECTION_TINTS.red,
	blue: SECTION_TINTS.blue,
	green: SECTION_TINTS.green,
	gold: SECTION_TINTS.gold,
};

function richLyric(text, ranges) {
	const t = String(text || "");
	if (!t) return null;
	const segs = normalizeBoldRanges(ranges || [], t.length);
	const out = [];
	let i = 0;
	segs.forEach(([a, b], k) => {
		if (a > i) out.push(<span key={`p${k}`}>{t.slice(i, a)}</span>);
		out.push(<b key={`b${k}`}>{t.slice(a, b)}</b>);
		i = b;
	});
	if (i < t.length) out.push(<span key="tail">{t.slice(i)}</span>);
	return out;
}

function rhythmGlyph(rhythm) {
	if (rhythm === "ballad") return "∼";
	if (rhythm === "block") return "▮";
	if (rhythm === "waltz") return "③";
	return "";
}

function SheetHeader({ song, mode, compactHeader, onRename, onRenameBlur, ts }) {
	const kLabel = keyLabelText(
		song.key?.letter ?? keySpellOf(song.key?.root ?? 0).letter,
		song.key?.acc ?? 0,
		!!song.key?.minor
	);
	const timeSigText = `${song.timeSig ?? 4}/${song.timeSigUnit === 8 ? 8 : 4}`;
	const bpmText = `♩ = ${song.bpm ?? 72}`;

	if (compactHeader) {
		return (
			<div className="cc-sheet-head compact" data-export-header>
				<span className="cc-sheet-head-title">{song.name || ts.untitled || "未命名曲目"}</span>
				<span className="cc-sheet-head-meta">
					<span>{kLabel}</span>
					<span className="cc-meta-dot" aria-hidden="true">·</span>
					<span>{timeSigText}</span>
					<span className="cc-meta-dot" aria-hidden="true">·</span>
					<span>{bpmText}</span>
				</span>
			</div>
		);
	}

	return (
		<div className="cc-sheet-head" data-export-header>
			<div className="cc-sheet-title-row">
				{mode === "edit" ? (
					<input
						className="cc-score-title"
						value={song.name}
						onChange={(e) => onRename?.(e.target.value)}
						onBlur={() => onRenameBlur?.()}
						onKeyDown={(e) => {
							if (e.key === "Enter") {
								e.preventDefault();
								onRenameBlur?.();
								e.target.blur();
							}
						}}
					/>
				) : (
					<h1 className="cc-score-title static">{song.name || ts.untitled || "未命名曲目"}</h1>
				)}
				{mode !== "export" && song.localOnly ? (
					<span className="cc-score-local" title={ts.localBadgeTip ?? "只存本机，未上传到云端"}>
						{ts.localBadge ?? "本地"}
					</span>
				) : null}
			</div>
			<div className="cc-sheet-meta">
				<span className="cc-sheet-meta-item key">{kLabel}</span>
				<span className="cc-meta-dot" aria-hidden="true">·</span>
				<span className="cc-sheet-meta-item">{timeSigText}</span>
				<span className="cc-meta-dot" aria-hidden="true">·</span>
				<span className="cc-sheet-meta-item">{bpmText}</span>
			</div>
		</div>
	);
}

export function ChartSheet({
	song,
	layout,
	rows: rowsOverride,
	mode = "preview", // "edit" | "preview" | "export"
	display = "degree",
	figOpts,
	compactView = false,
	lyricsOn = true,
	copyMode = false,
	selRange = null,
	cursor = null,
	cursorOn = false,
	repToggle = null,
	ts = zh.chords,
	scoreRef = null,
	compactHeader = false,
	pageIndex = 0,
	pageCount = 1,
	copyBarNode = null,
	popupNode = null,
	renderCellMenu = null,
	handlers = {},
}) {
	const editing = mode === "edit";
	const exporting = mode === "export";
	const showInlineFigs = (figOpts?.mode || "inline") === "inline";
	const rows = rowsOverride || layout.rows;
	const { per, rowStartSet, voltaEff, uPasses, playedFirst } = layout;

	const figChordOf = (u, mi, si, half) => u.chord || nearestPrevChord(song.measures, mi, si, half);

	const renderBeatContent = (u, compact, mi, si, half, viewKey) => {
		const hoverFig =
			!exporting && u.fig && !showInlineFigs ? (
				<FigView
					data={u.fig}
					chord={figChordOf(u, mi, si, half)}
					viewKey={viewKey}
					opts={{ ...figOpts, compact, size: compact ? 56 : figOpts.size }}
					onClick={(e) => {
						e.stopPropagation();
						if (editing) handlers.onEditFig?.(mi, si, half);
					}}
				/>
			) : null;

		if (u.kind === "chord" && u.chord) {
			return (
				<>
					{hoverFig}
					<ChordSign chord={u.chord} display={display} viewKey={viewKey} compact={compact} />
				</>
			);
		}
		if (u.kind === "rest") {
			return (
				<>
					{hoverFig}
					<span className="cc-glyph rest">0</span>
				</>
			);
		}
		if (u.kind === "hold") {
			return (
				<>
					{hoverFig}
					<span className="cc-glyph hold">—</span>
				</>
			);
		}
		return hoverFig;
	};

	const renderFullSlot = (m, mi, si, viewKey) => {
		const slot = m.slots[si];
		const units = slot.split ? slot.split : [slot];
		const isCur = editing && cursorOn && cursor && cursor.mi === mi && cursor.si === si;
		return (
			<div
				key={si}
				className={`cc-beat${isCur ? " cur" : ""}${slot.split ? " is-split" : ""}`}
				data-mi={mi}
				data-si={si}
				onMouseEnter={editing ? () => handlers.onHoverBeat?.({ mi, si, half: null }) : undefined}
				onMouseLeave={editing ? () => handlers.onLeaveBeat?.(mi, si) : undefined}
				onClick={editing ? handlers.onTapChord?.(mi, si, null) : undefined}
				onDoubleClick={editing ? handlers.onDblFig?.(mi, si, null) : undefined}
			>
				{slot.split ? <span className="cc-beat-splitmark" title={ts.splitTip}>╱</span> : null}
				{editing && isCur && !slot.split && slot.kind === "chord" ? (
					<button
						className="cc-add-beat-btn"
						title={ts.splitHint}
						onClick={(e) => {
							e.stopPropagation();
							handlers.onToggleSplit?.();
						}}
					>
						＋
					</button>
				) : null}
				<div className={`cc-beat-units${slot.split ? " halved" : ""}`}>
					{units.map((u, h) => {
						const active = isCur && slot.split && cursor.half === h;
						const rm = rhythmGlyph(u.rhythm);
						return (
							<div
								key={h}
								className={`cc-beat-unit${active ? " cur" : ""}`}
								onClick={editing ? handlers.onTapChord?.(mi, si, slot.split ? h : null) : undefined}
								onDoubleClick={editing ? handlers.onDblFig?.(mi, si, slot.split ? h : null) : undefined}
							>
								{renderBeatContent(u, !!slot.split, mi, si, slot.split ? h : null, viewKey)}
								{rm ? <span className="cc-rhythm-mark">{rm}</span> : null}
							</div>
						);
					})}
				</div>
			</div>
		);
	};

	const renderCompactPair = (m, mi, siA, siB, viewKey) => {
		const units = compactPairUnits(m.slots, siA, siB, false);
		const pair = siB != null ? [siA, siB] : [siA];
		const isCur = editing && cursorOn && cursor && cursor.mi === mi && pair.includes(cursor.si);
		const first = units[0] || { si: siA, half: null };
		return (
			<div
				key={siA}
				className={`cc-beat cc-beat-pair${units.length > 1 ? " paired" : ""}${isCur ? " cur" : ""}`}
				data-mi={mi}
				data-si={siA}
				onMouseEnter={editing ? () => handlers.onHoverBeat?.({ mi, si: siA, half: null }) : undefined}
				onMouseLeave={editing ? () => handlers.onLeaveBeat?.(mi, siA) : undefined}
				onClick={editing ? handlers.onTapChord?.(mi, first.si, first.half) : undefined}
				onDoubleClick={editing ? handlers.onDblFig?.(mi, first.si, first.half) : undefined}
			>
				{units.length > 1 ? <span className="cc-beat-splitmark" title={ts.splitTip}>╱</span> : null}
				<div className={`cc-beat-units${units.length > 1 ? " halved" : ""}`}>
					{units.map(({ u, si, half }, i) => {
						const rm = rhythmGlyph(u.rhythm);
						const unitCur = isCur && cursor.si === si && (half == null || cursor.half === half);
						return (
							<div
								key={i}
								className={`cc-beat-unit${unitCur ? " cur" : ""}`}
								onClick={editing ? handlers.onTapChord?.(mi, si, half) : undefined}
								onDoubleClick={editing ? handlers.onDblFig?.(mi, si, half) : undefined}
							>
								{renderBeatContent(u, units.length > 1, mi, si, half, viewKey)}
								{rm ? <span className="cc-rhythm-mark">{rm}</span> : null}
							</div>
						);
					})}
				</div>
			</div>
		);
	};

	const renderMeasureCell = (mi, k, row) => {
		const m = song.measures[mi];
		if (!m) return null;
		const viewKey = effectiveKeyAt(song, mi);
		const inSel = selRange != null && mi >= selRange[0] && mi <= selRange[1];
		const prevU = song.measures[mi - 1]?.unfold;
		const passNo =
			m.unfold && (!prevU || prevU.id !== m.unfold.id || uPasses[mi - 1] !== uPasses[mi])
				? uPasses[mi]
				: 0;
		const repeatJoint =
			m.endBar === "repeatEnd" && !!song.measures[mi + 1]?.repeatStart && !rowStartSet.has(mi + 1);
		const afterRepeatJoint =
			k > 0 && song.measures[mi - 1]?.endBar === "repeatEnd" && !!m.repeatStart && !rowStartSet.has(mi);
		const isCellCur = editing && cursorOn && cursor && cursor.mi === mi;
		const hasMeta = row.rowHasVolta || row.rowHasTags;
		const figData = showInlineFigs && row.rowHasFig ? computeMeasureFigSpans(m.slots, compactView) : null;
		const playedNo = k === 0 ? (playedFirst.get(mi) ?? mi) + 1 : null;
		const voltaH = voltaEff[mi];
		const voltaFirst = voltaH && (voltaEff[mi - 1] || 0) !== voltaH;
		const voltaLast = voltaH && (voltaEff[mi + 1] || 0) !== voltaH;
		const toggleInfo = editing ? repToggle?.get(mi) : null;

		const cellClasses = [
			"cc-cell",
			isCellCur ? "cur" : "",
			inSel ? "sel" : "",
			selRange != null && mi === selRange[0] ? "sel-first" : "",
			selRange != null && mi === selRange[1] ? "sel-last" : "",
		].filter(Boolean).join(" ");

		const staffClasses = [
			"cc-staff-band",
			k === 0 ? "first-in-row" : "",
			k === row.indices.length - 1 ? "last-in-row" : "",
			`end-${m.endBar || "single"}`,
			m.repeatStart ? "rep-start" : "",
			repeatJoint ? "repeat-joint" : "",
			afterRepeatJoint ? "after-repeat-joint" : "",
		].filter(Boolean).join(" ");

		return (
			<div
				key={m.id || mi}
				className={cellClasses}
				data-mi={mi}
				onMouseDown={editing && copyMode ? (e) => { e.preventDefault(); handlers.onBeginSelDrag?.(mi); } : undefined}
				onMouseOver={editing && copyMode ? () => handlers.onExtendSelDrag?.(mi) : undefined}
				onContextMenu={editing && !copyMode ? (e) => handlers.onCellContextMenu?.(e, m, mi) : undefined}
				onClick={editing && !copyMode ? (e) => handlers.onCellClick?.(e, m, mi) : undefined}
			>
				{/* 顶部标记带（结尾括线 + 段落/转调/反复展开）：同排所有格等高占位，保证图行与谱框绝对齐平 */}
				{hasMeta ? (
					<div className="cc-cell-meta">
						{row.rowHasVolta ? (
							<div className="cc-volta-track">
								{voltaH ? (
									<span className={`cc-volta${voltaFirst ? " volta-start" : ""}${voltaLast ? " volta-end" : ""}`}>
										{voltaFirst ? `${voltaH}.` : ""}
									</span>
								) : null}
							</div>
						) : null}
						{row.rowHasTags ? (
							<div className="cc-tags-track">
								{toggleInfo ? (
									<button
										className="cc-rep-toggle"
										title={toggleInfo.kind === "unfold" ? (ts.unfoldRepeat ?? "展开反复") : (ts.foldRepeat ?? "收起反复")}
										aria-label={toggleInfo.kind === "unfold" ? (ts.unfoldRepeat ?? "展开反复") : (ts.foldRepeat ?? "收起反复")}
										onClick={(e) => {
											e.stopPropagation();
											handlers.onToggleRepeat?.(mi);
										}}
									>
										{toggleInfo.kind === "unfold" ? "▸" : "▾"}
									</button>
								) : null}
								{m.section ? (
									<span
										className={`cc-sectionmark${editing ? " editable" : ""}`}
										title={editing ? ts.sectionEditTip : undefined}
										onClick={editing ? (e) => { e.stopPropagation(); handlers.onPromptSection?.(mi); } : undefined}
									>
										{m.section}
									</span>
								) : null}
								{m.keyRoot != null ? (
									<span className="cc-keymark">
										{keyLabelText(
											m.keyLetter ?? keySpellOf(m.keyRoot).letter,
											m.keyAcc ?? 0,
											!!m.keyMinor
										)}
									</span>
								) : null}
							</div>
						) : null}
					</div>
				) : null}

				{/* 指法图行：与拍格同轨，自然比例等比缩放、锚定于所属拍列，绝不拉成失真扁饼 */}
				{figData ? (
					<div className="cc-cell-figs pad" style={{ "--cc-fig-n": figData.colCount }}>
						{figData.spans.map((sp) => (
							<div
								key={sp.key}
								className={`cc-cell-figslot${sp.paired ? " paired" : ""}${sp.span > 1 ? " spanned" : ""}`}
								style={{ gridColumn: `${sp.col + 1} / span ${sp.span}` }}
							>
								{sp.units.map(({ u, si, half }, i) => {
									if (!figVisible(u)) return null;
									const chord = figChordOf(u, mi, si, half);
									// 横向小图拉高弦距（boxH=116）并保持舒展品格比例，上下相邻弦音符间的连线清晰可见；竖向维持自然比例
									let boxW, boxH;
									if (figOpts.orientation === "h" && !sp.paired) {
										const parsed = boardFigData(u.fig, chord, viewKey);
										const nFrets = parsed?.window || 4;
										const nat = figGeometry(parsed, { ...figOpts, compact: false });
										boxH = 116;
										const cellS = boxH / nat.unitsY;
										const cellF = cellS * (nFrets <= 5 ? 1.12 : 1.04);
										boxW = Math.round(nat.unitsX * cellF);
									}
									return (
										<FigView
											key={i}
											data={u.fig}
											chord={chord}
											viewKey={viewKey}
											opts={{
												...figOpts,
												compact: sp.paired,
												size: sp.paired ? 48 : 74,
												boxW,
												boxH,
											}}
											onClick={
												editing
													? (e) => {
															e.stopPropagation();
															handlers.onEditFig?.(mi, si, half);
													  }
													: undefined
											}
										/>
									);
								})}
							</div>
						))}
					</div>
				) : null}

				{/* 节奏谱框带：承载小节线、反复点、×N 徽标、标色底与拍格——线高天然等于拍格高 */}
				<div
					className={staffClasses}
					style={!copyMode && m.tint && TINTS[m.tint] ? { background: TINTS[m.tint] } : undefined}
				>
					{playedNo != null ? <span className="cc-line-no">{playedNo}</span> : null}
					{m.repeatStart ? <span className="cc-bardots start" /> : null}
					{m.endBar === "repeatEnd" ? <span className="cc-bardots end" /> : null}
					{m.endBar === "repeatEnd" && m.repeatTimes > 1 ? (
						<span className="cc-repeat-times" title={fmt(ts.repeatTimesBadge, { n: m.repeatTimes })}>
							×{m.repeatTimes}
						</span>
					) : null}

					<div className="cc-cell-slots" style={{ "--cc-beats": song.timeSig ?? 4 }}>
						{passNo ? <span className="cc-passmark">{passNo}.</span> : null}
						{compactView
							? Array.from({ length: Math.ceil(m.slots.length / 2) }, (_, idx) =>
									renderCompactPair(
										m,
										mi,
										idx * 2,
										idx * 2 + 1 < m.slots.length ? idx * 2 + 1 : null,
										viewKey
									)
							  )
							: m.slots.map((_, si) => renderFullSlot(m, mi, si, viewKey))}
						{editing && mi === song.measures.length - 1 ? (
							<button
								className="cc-append-beat"
								title={ts.appendBeatTip}
								onClick={(e) => {
									e.stopPropagation();
									handlers.onInsertBeat?.(mi, m.slots.length);
								}}
							>
								＋
							</button>
						) : null}
					</div>
				</div>

				{/* 歌词带：编辑态原生输入 + 局部加粗层；预览/导出态纯排版文本，长句自然折行不裁字 */}
				{lyricsOn ? (
					editing ? (
						<span key={`clw-${m.id}-${m.lyrics}`} className={`cc-lyrics-wrap${m.lyrics ? " has" : ""}`}>
							<input
								className={`cc-cell-lyrics${m.lyrics ? " has" : ""}${m.lyricsBold?.length ? " has-b" : ""}`}
								defaultValue={m.lyrics || ""}
								placeholder=""
								onKeyDown={(e) => {
									if (!((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === "b" || e.key === "B"))) return;
									e.preventDefault();
									const inp = e.target;
									const len = (m.lyrics || "").length;
									if (!len) return;
									const hasSel = inp.selectionEnd > inp.selectionStart;
									const s = hasSel ? inp.selectionStart : 0;
									const t = hasSel ? inp.selectionEnd : len;
									const next = toggleBoldRange(m.lyricsBold || [], s, t, len);
									handlers.onPatchMeasure?.(mi, (x) => ({ ...x, lyricsBold: next.length ? next : undefined }));
								}}
								onBlur={(e) =>
									handlers.onPatchMeasure?.(mi, (x) => {
										const v = e.target.value;
										const lb = v.trim() && x.lyricsBold?.length ? normalizeBoldRanges(x.lyricsBold, v.length) : undefined;
										return { ...x, lyrics: v, lyricsBold: lb };
									})
								}
							/>
							{m.lyricsBold?.length ? (
								<span className="cc-lyrics-rich" aria-hidden="true">
									{richLyric(m.lyrics, m.lyricsBold)}
								</span>
							) : null}
						</span>
					) : row.rowHasLyrics ? (
						<div className="cc-lyrics-static">{richLyric(m.lyrics, m.lyricsBold)}</div>
					) : null
				) : null}

				{editing && renderCellMenu ? renderCellMenu(m, mi) : null}
			</div>
		);
	};

	const scoreCls = [
		"cc-score",
		`mode-${mode}`,
		compactView ? "is-compact" : "",
		exporting ? "is-export" : "",
	].filter(Boolean).join(" ");

	return (
		<div className={scoreCls} ref={scoreRef} data-export-sheet={exporting ? "" : undefined}>
			<SheetHeader
				song={song}
				mode={mode}
				compactHeader={compactHeader}
				onRename={handlers.onRename}
				onRenameBlur={handlers.onRenameBlur}
				ts={ts}
			/>

			{copyBarNode}

			<div className="cc-lines" data-export-body={exporting ? "" : undefined}>
				{rows.map((row) => (
					<div
						key={row.start}
						data-export-row={row.start}
						className={`cc-line${row.isBreak ? " brk" : ""}${row.rowHasLyrics ? "" : " no-lyrics"}${row.rowHasFig && showInlineFigs ? " has-figs" : ""}`}
					>
						<div
							className="cc-line-cells"
							style={{ gridTemplateColumns: `repeat(${per}, minmax(0, 1fr))` }}
						>
							{row.indices.map((mi, k) => renderMeasureCell(mi, k, row))}
						</div>
					</div>
				))}
			</div>

			{popupNode}

			{exporting && pageCount > 1 ? (
				<div className="cc-export-footer" data-export-footer>
					<span>第 {pageIndex + 1} / {pageCount} 页</span>
					<span>{song.name || ""}</span>
				</div>
			) : null}
		</div>
	);
}
