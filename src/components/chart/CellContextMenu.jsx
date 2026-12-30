// 小节右键菜单（从 ChordChartView 拆出）
import React from "react";
import { createPortal } from "react-dom";
import { fmt } from "../../i18n";

const END_BARS = [
	{ v: "single", label: "|" },
	{ v: "double", label: "‖" },
	{ v: "final", label: "⏨" },
];
const TINT_KEYS = ["red", "blue", "green", "gold"];

export function CellContextMenu({
	menuRef,
	cellMenu,
	measure,
	mi,
	cursor,
	onClose,
	onAddMeasure,
	onDuplicateMeasure,
	onRemoveMeasure,
	onInsertBeat,
	onRemoveBeat,
	onPromptSection,
	onPatchMeasure,
	keyStepperNode,
	ts,
}) {
	if (!cellMenu || cellMenu.mi !== mi || !measure) return null;
	const beatIdx = cursor.mi === mi ? cursor.si : 0;

	return createPortal(
		<div
			ref={menuRef}
			className="cc-mmenu"
			style={{ left: cellMenu.x + 6, top: cellMenu.y + 6 }}
			onClick={(e) => e.stopPropagation()}
		>
			<div className="cc-mmenu-row">
				<button onClick={() => { onAddMeasure(mi); onClose(); }}>＋ {ts.addMeasure}</button>
				<button onClick={() => { onDuplicateMeasure(mi); onClose(); }}>⧉ {ts.dupMeasure}</button>
				<button className="danger" onClick={() => { onRemoveMeasure(mi); onClose(); }}>✕ {ts.delMeasure}</button>
			</div>
			<div className="cc-mmenu-row">
				<button onClick={() => { onInsertBeat(mi, beatIdx); onClose(); }} title={ts.insertBeatTip}>
					⇥ {ts.insertBeat}
				</button>
				<button className="danger" onClick={() => { onRemoveBeat(mi, beatIdx); onClose(); }} title={ts.delBeatTip}>
					⇤ {ts.delBeat}
				</button>
			</div>
			<div className="cc-mmenu-row">
				<button onClick={() => { onClose(); onPromptSection(mi); }}>¶ {ts.sectionBtn}</button>
				<button
					className={measure.lineBreak ? "on" : ""}
					title={ts.newLineTip}
					onClick={() => onPatchMeasure(mi, (x) => ({ ...x, lineBreak: !x.lineBreak }))}
				>
					↵ {ts.newLine}
				</button>
			</div>

			<div className="cc-menu-sep" />
			<div className="cc-mmenu-label">{ts.barlineLabel}</div>
			<div className="cc-mmenu-row">
				{END_BARS.map((b) => (
					<button
						key={b.v}
						className={measure.endBar === b.v ? "on" : ""}
						title={ts.barNames[b.v]}
						onClick={() => onPatchMeasure(mi, (x) => ({ ...x, endBar: b.v }))}
					>
						{ts.barNames[b.v] ?? b.v}
					</button>
				))}
			</div>
			<div className="cc-mmenu-row">
				<button
					className={measure.repeatStart ? "on" : ""}
					title={ts.repeatStart}
					onClick={() => onPatchMeasure(mi, (x) => ({ ...x, repeatStart: !x.repeatStart }))}
				>
					‖: {ts.repeatStart}
				</button>
				<button
					className={measure.endBar === "repeatEnd" ? "on" : ""}
					title={ts.repeatEnd}
					onClick={() =>
						onPatchMeasure(mi, (x) => ({
							...x,
							endBar: x.endBar === "repeatEnd" ? "single" : "repeatEnd",
						}))
					}
				>
					:‖ {ts.repeatEnd}
				</button>
			</div>

			<div className="cc-mmenu-label">{ts.repeatTimesLabel}</div>
			<div className="cc-mmenu-row">
				{[2, 3, 4, 5].map((n) => (
					<button
						key={n}
						className={(measure.repeatTimes || 2) === n ? "on" : ""}
						title={n === 2 ? ts.repeatDefaultTip : fmt(ts.repeatTimesTip, { n })}
						onClick={() =>
							onPatchMeasure(mi, (x) => ({
								...x,
								repeatTimes: (x.repeatTimes || 2) === n ? undefined : n,
								endBar: (x.repeatTimes || 2) === n ? x.endBar : "repeatEnd",
							}))
						}
					>
						×{n}
					</button>
				))}
				<input
					type="number"
					min="2"
					step="1"
					className="cc-mmenu-custom"
					key={`${measure.id}-${measure.repeatTimes || 2}`}
					defaultValue={measure.repeatTimes || 2}
					title={ts.repeatCustomTip}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							e.target.blur();
						}
					}}
					onBlur={(e) => {
						const v = Math.floor(Number(e.target.value));
						const times = Number.isFinite(v) && v >= 2 ? v : 2;
						e.target.value = String(times);
						onPatchMeasure(mi, (x) => ({
							...x,
							repeatTimes: times === 2 ? undefined : times,
							endBar: times === 2 ? x.endBar : "repeatEnd",
						}));
					}}
				/>
			</div>

			<div className="cc-mmenu-label" title={ts.houseLabelTip ?? "反复跳越记号"}>
				{ts.houseLabel ?? "结尾"}
			</div>
			<div className="cc-mmenu-row">
				{[0, 1, 2].map((h) => (
					<button
						key={h}
						className={(measure.house || 0) === h ? "on" : ""}
						onClick={() => onPatchMeasure(mi, (x) => ({ ...x, house: h === 0 ? null : h }))}
					>
						{h === 0 ? ts.none : `${h}.`}
					</button>
				))}
				<button
					className={measure.houseEnd ? "on" : ""}
					title={ts.houseEndTip ?? "结尾止：结尾段到此小节为止"}
					onClick={() =>
						onPatchMeasure(mi, (x) => {
							const y = { ...x };
							if (y.houseEnd) delete y.houseEnd;
							else y.houseEnd = true;
							return y;
						})
					}
				>
					{ts.houseEnd ?? "止"}
				</button>
			</div>

			<div className="cc-menu-sep" />
			<div className="cc-mmenu-label">
				{ts.keyChange}（{ts.keyChangeFrom}）
			</div>
			<div className="cc-mmenu-row">{keyStepperNode}</div>

			<div className="cc-mmenu-label">{ts.tintLabel}</div>
			<div className="cc-mmenu-row">
				{TINT_KEYS.map((k) => (
					<button
						key={k}
						className={`cc-tint ${k} ${(measure.tint || "") === k ? "on" : ""}`}
						title={ts.tintNames[k]}
						onClick={() => onPatchMeasure(mi, (x) => ({ ...x, tint: k }))}
					/>
				))}
				<button onClick={() => onPatchMeasure(mi, (x) => ({ ...x, tint: null }))}>{ts.tintClear}</button>
			</div>
		</div>,
		document.body
	);
}
