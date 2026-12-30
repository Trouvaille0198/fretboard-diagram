import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage, getT, fmt, zh } from "../i18n";
import { ChordPopup } from "./ChordPopup";
import { FigBoardEditor } from "./FigBoardEditor.jsx";
import { KeyPicker } from "./KeyPicker";
import { Toast } from "./Toast";
import { ChartToolbar } from "./chart/ChartToolbar.jsx";
import { ChartSheet } from "./chart/ChartSheet.jsx";
import { CellContextMenu } from "./chart/CellContextMenu.jsx";
import { ChartDialog } from "./chart/ChartDialog.jsx";
import { useChartPersistence } from "../hooks/useChartPersistence";
import {
	resolvedQuality,
	diatonicSeventh,
	chordFromNameToken,
	degreePc,
	effectiveEnharmonic,
	sus4Quality,
} from "../utils/chordLib";
import {
	loadCharts,
	saveChart,
	deleteChart,
	createSong,
	createMeasure,
	resizeMeasure,
	insertBeatInSong,
	deleteBeatInSong,
	keyPcOf,
	keySpellOf,
	collectSameChordFigs,
	defaultFigOpts,
	normalizeFigOpts,
	repeatToggles,
	unfoldRepeat,
	foldRepeat,
} from "../utils/chordChartModel";
import { effectiveKeyAt, buildChartLayout } from "../utils/chartSheetLayout";
import { buildSongClip } from "../utils/chartFrames";
import { exportMusicXml, importMusicXml } from "../utils/musicxmlChart";
import { exportChartPng, exportChartPdf } from "../utils/exportChartFile";
import { packChart, unpackChartBundle, chartShareCode, isChartPack } from "../utils/chartPack";
import { createShareLink } from "../utils/shareModel";
import { saveClip } from "../utils/clipModel";

const QUALITY_KEYS = { m: "m", 7: "7", M: "maj7", 6: "6", 9: "9", s: "sus4", d: "dim", a: "aug" };

function downloadText(text, name, mime) {
	const blob = new Blob([text], { type: mime });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// 和弦谱页编排器：工具栏 + 统一谱面 ChartSheet + 键盘/复制/和弦弹层/指法图弹窗/持久化同步
export function ChordChartView({ songId, sharedSong, sharedClips }) {
	const { t } = useLanguage();
	const ts = t?.chords ?? zh.chords;
	const shared = !!sharedSong;
	const routedId = songId || null;

	const [charts, setCharts] = useState(() => loadCharts());
	const [currentId, setCurrentId] = useState(() => routedId ?? (loadCharts()[0] || {}).id ?? null);
	const [song, setSong] = useState(() => {
		if (sharedSong) return sharedSong;
		const list = loadCharts();
		return (routedId && list.find((c) => c.id === routedId)) || list[0] || createSong(ts.firstSong);
	});

	useEffect(() => {
		if (shared) return;
		if (routedId && !loadCharts().some((c) => c.id === routedId)) window.location.replace("#/chords");
	}, [routedId, shared]);

	const [toolTabRaw, setToolTab] = useState(shared ? "preview" : "chord");
	const toolTab = shared ? "preview" : toolTabRaw;
	const editing = toolTab !== "preview";

	const [previewDisplay, setPreviewDisplay] = useState(song.display === "name" ? "name" : "number");
	const [cursor, setCursor] = useState({ mi: 0, si: 0, half: null });
	const [cursorOn, setCursorOn] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [previewExportOpen, setPreviewExportOpen] = useState(false);
	const [exportingFormat, setExportingFormat] = useState(null);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [copyMode, setCopyMode] = useState(false);
	const [sel, setSel] = useState({ anchor: null, end: null });
	const [copiedCount, setCopiedCount] = useState(0);
	const [cpTab, setCpTab] = useState("chord");
	const [cellMenu, setCellMenu] = useState(null);
	const [popupOpen, setPopupOpen] = useState(false);
	const [popupPos, setPopupPos] = useState(null);
	const [typedHint, setTypedHint] = useState("");
	const [toast, setToast] = useState(null);
	const [dialog, setDialog] = useState(null);
	const [figTarget, setFigTarget] = useState(null);
	const [navOpen, setNavOpen] = useState(false);

	const [compactView, setCompactView] = useState(() => {
		try { return localStorage.getItem("fretboard-cc-compact") === "1"; } catch (e) { return false; }
	});
	useEffect(() => {
		try { localStorage.setItem("fretboard-cc-compact", compactView ? "1" : "0"); } catch (e) { /* 忽略 */ }
	}, [compactView]);

	const [lyricsOn, setLyricsOn] = useState(() => {
		try { return localStorage.getItem("fretboard-cc-lyrics") !== "0"; } catch (e) { return true; }
	});
	useEffect(() => {
		try { localStorage.setItem("fretboard-cc-lyrics", lyricsOn ? "1" : "0"); } catch (e) { /* 忽略 */ }
	}, [lyricsOn]);

	const figSeed = useMemo(() => {
		try {
			const v = JSON.parse(localStorage.getItem("fretboard-figopts") || "null");
			if (v && v.orientation) return normalizeFigOpts(v);
		} catch (e) { /* 忽略 */ }
		return defaultFigOpts();
	}, []);
	const figOpts = normalizeFigOpts(song.figOpts || figSeed);
	const setFigOpts = (updater) =>
		setSong((s) => {
			const base = s.figOpts || figSeed;
			return { ...s, figOpts: normalizeFigOpts(typeof updater === "function" ? updater(base) : updater) };
		});

	const scoreRef = useRef(null);
	const popupRef = useRef(null);
	const cellMenuRef = useRef(null);
	const dialogInputRef = useRef(null);
	const fileRef = useRef(null);
	const clipRef = useRef(null);
	const dragRef = useRef(false);
	const hoverBeatRef = useRef(null);
	const typeRef = useRef({ t: 0, mode: null, sub: null });
	const typeTimerRef = useRef(null);
	const navTimerRef = useRef(null);
	const figTargetRef = useRef(null);
	figTargetRef.current = figTarget;
	const cursorOnRef = useRef(false);
	cursorOnRef.current = cursorOn;

	const showToast = (msg) => setToast({ msg, key: Date.now() });

	const { songRef, dirtyRef, persistNow, flushSave, clearHistory, undo, redo } = useChartPersistence({
		song,
		setSong,
		setCharts,
		setCurrentId,
		shared,
		sharedSong,
		editing,
	});

	// 响应本机配额满广播
	useEffect(() => {
		const onFull = () => showToast(getT().chords.storageFull);
		window.addEventListener("fretboard:storage-full", onFull);
		return () => window.removeEventListener("fretboard:storage-full", onFull);
	}, []);

	// 点击外部关闭菜单与光标
	useEffect(() => {
		const onDocDown = (e) => {
			if (!e.target.closest(".cc-settings, .cc-settings-btn, .cc-menu, .cc-more-btn, .cc-export-btn, .cc-mmenu")) {
				setSettingsOpen(false);
				setMenuOpen(false);
				setPreviewExportOpen(false);
				setCellMenu(null);
			}
			if (
				!e.target.closest(
					".cc-beat, .cc-cell, .cc-cp-wrap, .cc-toolbar, .cc-settings, .cc-menu, .cc-mmenu, .cc-prefs, .cc-copybar, .cc-nav-menu, .cc-dialog, .cc-modal-mask, .cc-figview, .cc-figmodal, .figbe-mask, .cc-cell-menu, [class*=popup], [class*=dialog]"
				)
			) {
				setCursorOn(false);
				setPopupOpen(false);
				setCopyMode(false);
			}
		};
		document.addEventListener("mousedown", onDocDown);
		return () => document.removeEventListener("mousedown", onDocDown);
	}, []);

	useEffect(() => {
		if (!popupOpen) return;
		const close = (e) => {
			if (!e.target.closest(".cc-cp, .cc-beat, .cc-mmenu")) setPopupOpen(false);
		};
		document.addEventListener("mousedown", close);
		return () => document.removeEventListener("mousedown", close);
	}, [popupOpen]);

	// 钉顶工具栏高度 → --cc-toolbar-h（供复制模式条吸顶）
	useEffect(() => {
		const tb = document.querySelector(".cc-toolbar");
		const page = document.querySelector(".cc-page");
		if (!tb || !page || typeof ResizeObserver === "undefined") return;
		const set = () => page.style.setProperty("--cc-toolbar-h", tb.offsetHeight + "px");
		set();
		const ro = new ResizeObserver(set);
		ro.observe(tb);
		return () => ro.disconnect();
	}, []);

	// 菜单防视口溢出钳制
	useLayoutEffect(() => {
		const el = document.querySelector(".cc-menu, .cc-settings");
		if (!el) return;
		el.style.transform = "";
		const r = el.getBoundingClientRect();
		let dx = 0, dy = 0;
		if (r.right > innerWidth - 4) dx = innerWidth - 4 - r.right;
		if (r.left + dx < 4) dx = 4 - r.left;
		if (r.bottom > innerHeight - 4) dy = innerHeight - 4 - r.bottom;
		if (r.top + dy < 4) dy = 4 - r.top;
		if (dx || dy) el.style.transform = `translate(${dx}px, ${dy}px)`;
	}, [menuOpen, previewExportOpen, settingsOpen]);

	useLayoutEffect(() => {
		if (!cellMenu || !cellMenuRef.current) return;
		const el = cellMenuRef.current;
		const r = el.getBoundingClientRect();
		let x = cellMenu.x + 6, y = cellMenu.y + 6;
		if (x + r.width > window.innerWidth - 8) x = Math.max(8, window.innerWidth - r.width - 8);
		if (y + r.height > window.innerHeight - 8) y = Math.max(8, window.innerHeight - r.height - 8);
		el.style.left = x + "px";
		el.style.top = y + "px";
	}, [cellMenu]);

	// 就地和弦弹层定位（绝不遮盖当前拍）
	useEffect(() => {
		const place = () => {
			if (!popupOpen) { setPopupPos(null); return; }
			const score = scoreRef.current;
			const el = document.querySelector(".cc-beat.cur");
			if (!score || !el) { setPopupPos(null); return; }
			const sr = score.getBoundingClientRect();
			const r = el.getBoundingClientRect();
			const ph = popupRef.current ? popupRef.current.offsetHeight : 320;
			const pw = popupRef.current ? popupRef.current.offsetWidth : 404;
			const topInset = 60, gap = 8;
			const spaceBelow = window.innerHeight - gap - r.bottom;
			const spaceAbove = r.top - topInset - gap;
			const clampTop = (v) => Math.max(topInset + gap, Math.min(v, window.innerHeight - gap - ph));
			const beatLeft = r.left - sr.left;
			let left, vpTop;
			if (spaceBelow >= ph || spaceAbove >= ph) {
				left = Math.max(4, Math.min(beatLeft, sr.width - pw - 8));
				vpTop = clampTop(spaceBelow >= ph ? r.bottom + gap : r.top - gap - ph);
			} else {
				const inScoreX = (x) => x >= 4 && x + pw <= sr.width - 8;
				const rightX = beatLeft + r.width + gap;
				const leftX = beatLeft - pw - gap;
				if (inScoreX(rightX)) left = rightX;
				else if (inScoreX(leftX)) left = leftX;
				else left = Math.max(4, Math.min(beatLeft, sr.width - pw - 8));
				vpTop = clampTop(r.top + r.height / 2 - ph / 2);
			}
			const top = Math.round(vpTop - sr.top);
			setPopupPos((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
		};
		place();
		const id = requestAnimationFrame(place);
		return () => cancelAnimationFrame(id);
	}, [popupOpen, cursor]);

	useEffect(() => {
		if (!copyMode) return;
		const up = () => { dragRef.current = false; };
		window.addEventListener("mouseup", up);
		return () => window.removeEventListener("mouseup", up);
	}, [copyMode]);

	// 自适应每行小节数（严格匹配可用宽度，避免宽屏空旷或窄屏裁断）
	const [autoPer, setAutoPer] = useState(song.rowsPerLine || 4);
	useEffect(() => {
		const el = scoreRef.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const box = el.parentElement || el;
		const calc = () => {
			const avail = Math.max(240, box.clientWidth - 96);
			const minMeasure = compactView ? 175 : Math.max(255, (songRef.current.timeSig || 4) * 66);
			const per = Math.max(1, Math.min(compactView ? 8 : 4, Math.floor(avail / minMeasure)));
			setAutoPer((p) => (p === per ? p : per));
		};
		calc();
		const ro = new ResizeObserver(calc);
		ro.observe(box);
		window.addEventListener("resize", calc);
		const onVis = () => { if (!document.hidden) calc(); };
		document.addEventListener("visibilitychange", onVis);
		return () => {
			ro.disconnect();
			window.removeEventListener("resize", calc);
			document.removeEventListener("visibilitychange", onVis);
		};
	}, [song.timeSig, compactView, songRef]);

	const viewKey = { root: song.key?.root ?? 0, minor: !!song.key?.minor };
	const keyAt = (mi) => effectiveKeyAt(song, mi);
	const keyAtFn = (mi) => keyAt(typeof mi === "number" ? mi : cursor.mi);

	// ============ 结构与拍格编辑 ============
	const patchMeasure = (mi, fn) =>
		setSong((s) => ({ ...s, measures: s.measures.map((m, i) => (i === mi ? fn(m) : m)) }));

	const unitAt = (mi, si, half) => {
		const slot = song.measures[mi]?.slots[si];
		if (!slot) return null;
		return slot.split ? slot.split[half || 0] || null : slot;
	};

	const patchUnit = (mi, si, half, patch) => {
		patchMeasure(mi, (m) => {
			if (si < 0 || si >= m.slots.length) return m;
			const slots = m.slots.slice();
			const slot = { ...slots[si] };
			if (slot.split) {
				const split = slot.split.slice();
				split[half || 0] = { ...split[half || 0], ...patch };
				slot.split = split;
			} else {
				Object.assign(slot, patch);
			}
			slots[si] = slot;
			return { ...m, slots };
		});
	};

	const currentUnit = unitAt(cursor.mi, cursor.si, cursor.half);
	const patchCurrentUnit = (patch) => patchUnit(cursor.mi, cursor.si, cursor.half, patch);

	const defaultQualityFor = (degree, mi) =>
		song.qualityMemory?.[String(degree)] ?? diatonicSeventh(degree, 0, keyAt(mi ?? cursor.mi));

	const rememberQuality = (chord, mi) => {
		if (!chord) return;
		const q = chord.quality || resolvedQuality(chord, keyAt(mi ?? cursor.mi));
		setSong((s) =>
			s.qualityMemory?.[String(chord.degree)] === q
				? s
				: { ...s, qualityMemory: { ...(s.qualityMemory || {}), [String(chord.degree)]: q } }
		);
	};

	const patchUnitFromPanel = (patch) => {
		if (patch && patch.kind === "chord" && patch.chord) {
			typeRef.current = { t: Date.now(), mode: "degree", sub: null, lastKind: "mod" };
			rememberQuality(patch.chord);
		}
		patchCurrentUnit(patch);
	};

	const keyStepper = (mi) => {
		const target = mi != null ? mi : cursor.mi;
		const m = song.measures[target] || {};
		let spell = {
			letter: song.key?.letter ?? keySpellOf(song.key?.root ?? 0).letter,
			acc: song.key?.acc ?? 0,
		};
		let effMinor = !!song.key?.minor;
		for (let i = 0; i <= target; i++) {
			const mm = song.measures[i];
			if (mm && mm.keyRoot != null) {
				spell = { letter: mm.keyLetter ?? keySpellOf(mm.keyRoot).letter, acc: mm.keyAcc ?? 0 };
				effMinor = !!mm.keyMinor;
			}
		}
		return (
			<KeyPicker
				letter={spell.letter}
				acc={spell.acc}
				minor={effMinor}
				marked={m.keyRoot != null}
				onChange={(letter, acc, minor) =>
					patchMeasure(target, (x) => ({
						...x,
						keyRoot: keyPcOf(letter, acc),
						keyLetter: letter,
						keyAcc: acc,
						keyMinor: minor,
					}))
				}
				onClear={() =>
					patchMeasure(target, (x) => ({
						...x,
						keyRoot: null,
						keyLetter: undefined,
						keyAcc: undefined,
						keyMinor: undefined,
					}))
				}
			/>
		);
	};

	const promptSection = (mi) =>
		setDialog({
			type: "prompt",
			title: ts.sectionBtn,
			label: ts.sectionPrompt,
			value: song.measures[mi]?.section || "",
			onOk: (v) => patchMeasure(mi, (x) => ({ ...x, section: String(v ?? "").trim() || null })),
			onDelete: song.measures[mi]?.section ? () => patchMeasure(mi, (x) => ({ ...x, section: null })) : null,
		});

	// ============ Q 复制模式 ============
	const selRange = (() => {
		if (!copyMode || sel.anchor == null) return null;
		const last = song.measures.length - 1;
		const a = Math.min(sel.anchor, sel.end ?? sel.anchor);
		const b = Math.max(sel.anchor, sel.end ?? sel.anchor);
		return a > last ? null : [a, Math.min(b, last)];
	})();
	const enterCopyMode = () => {
		setPopupOpen(false);
		setCellMenu(null);
		setCopyMode(true);
		setCopiedCount(0);
		dragRef.current = false;
		setSel({ anchor: null, end: null });
	};
	const exitCopyMode = () => {
		setCopyMode(false);
		dragRef.current = false;
		setSel({ anchor: null, end: null });
	};
	const beginSelDrag = (mi) => { dragRef.current = true; setSel({ anchor: mi, end: null }); };
	const extendSelDrag = (mi) => {
		if (dragRef.current) setSel((s) => (s.anchor == null || s.end === mi ? s : { ...s, end: mi }));
	};
	const deleteSelection = () => {
		if (selRange == null) return;
		const [a, b] = selRange;
		const n = b - a + 1;
		setSong((s) =>
			n >= s.measures.length
				? { ...s, measures: [createMeasure(s.timeSig)] }
				: { ...s, measures: s.measures.filter((_, i) => i < a || i > b) }
		);
		setSel({ anchor: null, end: null });
		setCopiedCount(0);
		setCursor((c) => ({ mi: Math.max(0, Math.min(c.mi, song.measures.length - 1 - n)), si: c.si, half: null }));
		showToast(fmt(ts.deletedToast, { n }));
	};
	const copySelection = () => {
		if (sel.anchor == null) return;
		const a = Math.min(sel.anchor, sel.end ?? sel.anchor);
		const b = Math.max(sel.anchor, sel.end ?? sel.anchor);
		clipRef.current = { type: "measures", measures: JSON.parse(JSON.stringify(song.measures.slice(a, b + 1))) };
		setCopiedCount(b - a + 1);
		showToast(fmt(ts.copiedToast, { n: b - a + 1 }));
	};
	const pasteClip = () => {
		const clip = clipRef.current;
		if (!clip) return;
		if (clip.type === "chord") {
			patchCurrentUnit({ kind: "chord", chord: JSON.parse(JSON.stringify(clip.chord)) });
			return;
		}
		const src = clip.type === "measures" ? clip.measures : [{ ...createMeasure(song.timeSig), slots: clip.slots || [] }];
		const fresh = JSON.parse(JSON.stringify(src)).map((m) => {
			const { unfold, ...rest } = m;
			return { ...rest, id: createMeasure(song.timeSig).id };
		});
		setSong((s) => {
			const ms = s.measures.slice();
			ms.splice(Math.max(0, cursor.mi) + 1, 0, ...fresh);
			return { ...s, measures: ms };
		});
		if (copyMode) setSel({ anchor: null, end: null });
	};

	// ============ 键盘跟打 ============
	const applyTyped = (chord) => {
		if (!chord) return;
		patchCurrentUnit({ kind: "chord", chord });
		rememberQuality(chord);
	};
	const commitTyped = () => {
		const st = typeRef.current;
		clearTimeout(typeTimerRef.current);
		if (st.mode === "name" && st.buf) {
			const chord = chordFromNameToken(st.buf, viewKey);
			if (chord) applyTyped(chord);
			else setTypedHint("");
		}
		typeRef.current = { t: 0, mode: null, sub: null };
		setTypedHint("");
	};
	const onChordKey = (e) => {
		const now = Date.now();
		const st = typeRef.current;
		const inWindow = now - st.t < 900;
		const k = e.key;
		const touch = (extra = {}) => { typeRef.current = { ...typeRef.current, t: now, ...extra }; };

		if (st.mode === "name") {
			if (/^[a-gA-GmM0-9#b/]$/.test(k) && k.length === 1) {
				e.preventDefault();
				st.buf = (st.buf || "") + k;
				st.t = now;
				setTypedHint(st.buf);
				clearTimeout(typeTimerRef.current);
				typeTimerRef.current = setTimeout(() => commitTyped(), 900);
				return true;
			}
			commitTyped();
		}
		if (/^[A-G]$/.test(k)) {
			e.preventDefault();
			typeRef.current = { t: now, mode: "name", buf: k };
			setTypedHint(k);
			clearTimeout(typeTimerRef.current);
			typeTimerRef.current = setTimeout(() => commitTyped(), 900);
			return true;
		}
		const unit = unitAt(cursor.mi, cursor.si, cursor.half);
		const activeChord = inWindow && unit && unit.kind === "chord" ? unit.chord : null;

		if (activeChord && st.sub === "bass" && /^[1-7]$/.test(k)) {
			e.preventDefault();
			touch({ sub: null, lastKind: "mod" });
			setTypedHint("");
			applyTyped({ ...activeChord, bass: { degree: parseInt(k, 10), acc: 0 } });
			return true;
		}
		if (activeChord && st.lastKind === "mod" && ["7", "6", "9"].includes(k)) {
			e.preventDefault();
			const q = activeChord.quality || "";
			const digitQ = k === "7" ? (q === "m" ? "m7" : "7") : k === "6" ? (q === "m" ? "m6" : "6") : "9";
			touch({ lastKind: "mod" });
			setTypedHint("");
			applyTyped({ ...activeChord, quality: digitQ });
			return true;
		}
		if (/^[1-7]$/.test(k)) {
			e.preventDefault();
			touch({ mode: "degree", sub: null, lastKind: "start" });
			const degree = parseInt(k, 10);
			applyTyped({ degree, acc: 0, quality: defaultQualityFor(degree), bass: null });
			return true;
		}
		if (activeChord) {
			let next = null;
			if (QUALITY_KEYS[k]) {
				const q = QUALITY_KEYS[k];
				const nextQ = q === "sus4" ? sus4Quality(activeChord.quality || "") : q;
				next = { ...activeChord, quality: activeChord.quality === q && q === "m" ? "" : nextQ };
			} else if (k === "b") next = { ...activeChord, acc: -1 };
			else if (k === "#") next = { ...activeChord, acc: 1 };
			else if (k === "/") {
				touch({ sub: "bass", lastKind: "mod" });
				setTypedHint(activeChord.degree + (activeChord.quality || "") + "/");
				return true;
			}
			if (next) {
				e.preventDefault();
				touch({ lastKind: "mod" });
				setTypedHint("");
				applyTyped(next);
				return true;
			}
		}
		return false;
	};

	// ============ 小节/拍操作 ============
	const addMeasure = (after = song.measures.length - 1) =>
		setSong((s) => {
			const measures = s.measures.slice();
			measures.splice(after + 1, 0, createMeasure(s.timeSig));
			return { ...s, measures };
		});

	const addRow = () =>
		setSong((s) => {
			const measures = s.measures.slice();
			const pad = (autoPer - (measures.length % autoPer)) % autoPer;
			for (let i = 0; i < pad + autoPer; i++) measures.push(createMeasure(s.timeSig));
			return { ...s, measures };
		});

	const insertBeat = (mi = cursor.mi, si = cursor.si) => {
		const m = song.measures[mi];
		if (!m) return;
		const append = si >= m.slots.length;
		const at = Math.max(0, Math.min(m.slots.length, si));
		commitTyped();
		if (append) {
			const ns = insertBeatInSong(song, mi, at);
			setSong(ns);
			setCursor({ mi: ns.measures.length - 1, si: ns.measures[ns.measures.length - 1].slots.length - 1, half: null });
		} else {
			setSong((s) => insertBeatInSong(s, mi, at));
			setCursor({ mi, si: at, half: null });
		}
		showToast(ts.insertBeatToast);
	};

	const removeBeat = (mi = cursor.mi, si = cursor.si) => {
		const m = song.measures[mi];
		if (!m) return;
		const at = Math.max(0, Math.min(m.slots.length - 1, si));
		commitTyped();
		const next = deleteBeatInSong(songRef.current, mi, at);
		setSong(next);
		setCursor({ mi: Math.min(mi, next.measures.length - 1), si: at, half: null });
		showToast(ts.delBeatToast);
	};

	const removeMeasure = (mi) => {
		if (song.measures.length <= 1) return;
		setSong((s) => ({ ...s, measures: s.measures.filter((_, i) => i !== mi) }));
		setCursor((c) => {
			const mi2 = Math.max(0, Math.min(c.mi, song.measures.length - 2));
			const m = song.measures[mi2];
			return { mi: mi2, si: Math.min(c.si, (m?.slots.length || 1) - 1), half: null };
		});
	};

	const duplicateMeasure = (mi) =>
		setSong((s) => {
			const measures = s.measures.slice();
			const copy = JSON.parse(JSON.stringify(measures[mi]));
			copy.id = createMeasure(s.timeSig).id;
			measures.splice(mi + 1, 0, copy);
			return { ...s, measures };
		});

	const repToggle = useMemo(() => (editing ? repeatToggles(song) : null), [editing, song]);

	const toggleRepeat = (mi) => {
		const tog = repToggle?.get(mi);
		if (!tog) return;
		if (tog.kind === "unfold") {
			const next = unfoldRepeat(song, mi);
			if (!next) return;
			const delta = next.measures.length - song.measures.length;
			setSong(next);
			if (delta && cursor.mi > tog.end) setCursor((c) => ({ ...c, mi: c.mi + delta }));
		} else {
			const res = foldRepeat(song, mi);
			if (!res) return;
			if (res.fail) {
				showToast(ts.foldFailTimes ?? "3 遍及以上的反复各遍内容不同，无法收起");
				return;
			}
			const n = res.song.measures.length;
			setSong(res.song);
			setCursor((c) => {
				const m = Math.max(tog.head, Math.min(c.mi - (c.mi > tog.tail ? song.measures.length - n : 0), n - 1));
				return { mi: m, si: Math.min(c.si, (res.song.measures[m]?.slots.length || 1) - 1), half: null };
			});
		}
	};

	const toggleSplit = () => {
		const willSplit = !song.measures[cursor.mi]?.slots[cursor.si]?.split;
		patchMeasure(cursor.mi, (m) => {
			const slots = m.slots.slice();
			const slot = { ...slots[cursor.si] };
			if (slot.split) {
				const merged = { ...slot.split[0], rhythm: slot.rhythm };
				delete merged.split;
				slots[cursor.si] = merged;
			} else {
				slot.split = [{ ...slot }, { kind: "empty" }];
				slots[cursor.si] = slot;
			}
			return { ...m, slots };
		});
		setCursor((c) => ({ ...c, half: willSplit ? 1 : null }));
	};

	const setTimeSig = (n, unit = song.timeSigUnit === 8 ? 8 : 4) => {
		if (n < song.timeSig) {
			let dropped = 0;
			song.measures.forEach((m) =>
				m.slots.slice(n).forEach((sl) => {
					if (sl.kind === "chord" || (sl.split && sl.split.some((u) => u.kind === "chord"))) dropped++;
				})
			);
			if (dropped > 0) showToast(fmt(ts.resizeDrop, { n: dropped }));
		}
		setSong((s) => ({ ...s, timeSig: n, timeSigUnit: unit, measures: s.measures.map((m) => resizeMeasure(m, n)) }));
		setCursor((c) => {
			const mi = Math.max(0, Math.min(c.mi, song.measures.length - 1));
			const si = Math.max(0, Math.min(c.si, n - 1));
			return { mi, si, half: song.measures[mi]?.slots[si]?.split ? c.half : null };
		});
	};

	const moveCursor = (dmi, dsi) =>
		setCursor((c) => {
			let mi = Math.max(0, Math.min(song.measures.length - 1, c.mi + dmi));
			let si = c.si + dsi;
			if (si < 0) {
				if (mi > 0) { mi -= 1; si = song.measures[mi].slots.length - 1; }
				else si = 0;
			} else if (si > song.measures[mi].slots.length - 1) {
				if (mi < song.measures.length - 1) { mi += 1; si = 0; }
				else si = song.measures[mi].slots.length - 1;
			}
			return { mi, si, half: null };
		});

	// ============ 键盘事件监听 ============
	useEffect(() => {
		const onKey = (e) => {
			if (figTargetRef.current != null) return;
			if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) || e.target.isContentEditable) return;
			if (dialog) {
				if (e.key === "Escape") { e.preventDefault(); setDialog(null); }
				return;
			}
			if (!editing) return;
			if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) {
				e.preventDefault();
				if (e.shiftKey) redo(); else undo();
				return;
			}
			if (e.key === "Escape" && !copyMode) {
				e.preventDefault();
				if (popupOpen || cellMenu || previewExportOpen) {
					setPopupOpen(false);
					setCellMenu(null);
					setPreviewExportOpen(false);
					setCursorOn(false);
				}
				return;
			}
			if ((e.key === "q" || e.key === "Q") && !e.ctrlKey && !e.metaKey && !e.altKey) {
				e.preventDefault();
				if (copyMode) exitCopyMode(); else enterCopyMode();
				return;
			}
			if (!cursorOnRef.current && !copyMode) return;
			if (copyMode) {
				if (e.key === "Escape") { e.preventDefault(); exitCopyMode(); return; }
				if ((e.ctrlKey || e.metaKey) && (e.key === "c" || e.key === "C")) { e.preventDefault(); copySelection(); return; }
				if ((e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V")) { e.preventDefault(); pasteClip(); return; }
				if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); deleteSelection(); return; }
				if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
					e.preventDefault();
					setSel((st) =>
						st.anchor == null
							? { anchor: cursor.mi, end: cursor.mi }
							: { ...st, end: Math.max(0, Math.min(song.measures.length - 1, (st.end ?? st.anchor) + (e.key === "ArrowRight" ? 1 : -1))) }
					);
					return;
				}
				if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "Tab" || e.key === " " || e.key === "Enter" || /^[1-7]$/.test(e.key))) {
					e.preventDefault();
				}
				return;
			}
			if (popupOpen && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
				const k2 = e.key.toLowerCase();
				const st1 = typeRef.current;
				const typingChord = Date.now() - st1.t < 900 && currentUnit?.kind === "chord" && !!currentUnit.chord;
				if (["c", "b", "r"].includes(k2) && !(k2 === "b" && typingChord)) {
					e.preventDefault();
					setCpTab({ c: "chord", b: "bass", r: "rhythm" }[k2]);
					return;
				}
			}
			if (onChordKey(e)) return;
			if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
				e.preventDefault();
				commitTyped();
				setCursor((c) => ({ mi: Math.max(0, Math.min(song.measures.length - 1, c.mi + (e.shiftKey ? -1 : 1))), si: 0, half: null }));
				return;
			}
			if ((e.ctrlKey || e.metaKey) && e.key === "ArrowLeft") { e.preventDefault(); setCursor((c) => ({ mi: Math.max(0, c.mi - 1), si: c.si, half: null })); return; }
			if ((e.ctrlKey || e.metaKey) && e.key === "ArrowRight") { e.preventDefault(); setCursor((c) => ({ mi: Math.min(song.measures.length - 1, c.mi + 1), si: c.si, half: null })); return; }
			if ((e.ctrlKey || e.metaKey) && (e.key === "c" || e.key === "C")) {
				e.preventDefault();
				const u = unitAt(cursor.mi, cursor.si, cursor.half);
				if (u && u.kind === "chord" && u.chord) clipRef.current = { type: "chord", chord: u.chord };
				else if (song.measures[cursor.mi]) {
					clipRef.current = { type: "measures", measures: [JSON.parse(JSON.stringify(song.measures[cursor.mi]))] };
					showToast(fmt(ts.copiedToast, { n: 1 }));
				}
				return;
			}
			if ((e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V")) { e.preventDefault(); pasteClip(); return; }
			if (e.altKey && (e.key === "a" || e.key === "A")) { e.preventDefault(); promptSection(cursor.mi); return; }
			if (e.key === "Insert" || (e.key === "Enter" && e.shiftKey)) { e.preventDefault(); insertBeat(cursor.mi, cursor.si); return; }
			if (e.key === "Enter") { e.preventDefault(); commitTyped(); toggleSplit(); return; }
			switch (e.key) {
				case "ArrowLeft":
					e.preventDefault();
					if (cursor.half === 1) setCursor({ ...cursor, half: 0 });
					else moveCursor(0, -1);
					break;
				case "ArrowRight": {
					e.preventDefault();
					const slot = song.measures[cursor.mi]?.slots[cursor.si];
					if (cursor.half === null && slot?.split) setCursor({ ...cursor, half: 0 });
					else if (cursor.half === 0) setCursor({ ...cursor, half: 1 });
					else moveCursor(0, 1);
					break;
				}
				case "ArrowUp": e.preventDefault(); moveCursor(-1, 0); break;
				case "ArrowDown": e.preventDefault(); moveCursor(1, 0); break;
				case "b": e.preventDefault(); if (currentUnit?.kind === "chord" && currentUnit.chord) patchCurrentUnit({ chord: { ...currentUnit.chord, acc: -1 } }); break;
				case "#": e.preventDefault(); if (currentUnit?.kind === "chord" && currentUnit.chord) patchCurrentUnit({ chord: { ...currentUnit.chord, acc: 1 } }); break;
				case "Backspace": {
					e.preventDefault();
					const h = hoverBeatRef.current;
					if (h && !(h.mi === cursor.mi && h.si === cursor.si && h.half == null)) {
						patchMeasure(h.mi, (m) => {
							if (h.si < 0 || h.si >= m.slots.length) return m;
							const slots = m.slots.slice();
							slots[h.si] = { kind: "empty" };
							return { ...m, slots };
						});
						break;
					}
					patchCurrentUnit({ kind: "empty", chord: undefined, split: undefined });
					break;
				}
				default: break;
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	// ============ 导入导出 / 分享 / 动图 / 曲目管理 ============
	const scoreDisplay = editing ? "degree" : previewDisplay;

	const doExportChart = () => {
		downloadText(packChart(song), `${song.name || "chord-chart"}.fbchart`, "text/plain;charset=utf-8");
		showToast(ts.exportedPack);
	};

	const doExportPng = async () => {
		if (exportingFormat) return;
		setExportingFormat("png");
		try {
			await exportChartPng(song, {
				display: scoreDisplay,
				figOpts,
				per: autoPer,
				showLyrics: lyricsOn,
				compactView,
			});
			showToast(ts.exportedImage ?? "已导出图片");
		} catch (e) {
			showToast(fmt(ts.exportFail ?? "导出失败：{msg}", { msg: e?.message || String(e) }));
		} finally {
			setExportingFormat(null);
			setPreviewExportOpen(false);
		}
	};

	const doExportPdf = async () => {
		if (exportingFormat) return;
		setExportingFormat("pdf");
		try {
			const r = await exportChartPdf(song, {
				display: scoreDisplay,
				figOpts,
				per: autoPer,
				showLyrics: lyricsOn,
				compactView,
			});
			showToast(fmt(ts.exportedPdf ?? "已导出 PDF（共 {n} 页）", { n: r?.pageCount || 1 }));
		} catch (e) {
			showToast(fmt(ts.exportFail ?? "导出失败：{msg}", { msg: e?.message || String(e) }));
		} finally {
			setExportingFormat(null);
			setPreviewExportOpen(false);
		}
	};

	const doExportXml = () => {
		downloadText(exportMusicXml(song, keyAtFn), `${song.name || "chord-chart"}.musicxml`, "application/xml;charset=utf-8");
		showToast(ts.xmlLossy);
	};

	const shareChart = async () => {
		try {
			await navigator.clipboard.writeText(chartShareCode(song));
			showToast(ts.sharedCode);
		} catch (e) {
			showToast(ts.shareFail);
		}
	};

	const shareLink = async () => {
		try {
			const { url, kind, live } = await createShareLink(song);
			let copied = false;
			try { await navigator.clipboard.writeText(url); copied = true; } catch (e) { /* 非安全上下文 */ }
			setDialog({
				type: "share",
				title: ts.shareLinkTitle,
				url,
				short: kind === "short",
				live,
				onToggleLive: async (on) => {
					try {
						const r = await createShareLink(song, { live: on });
						if (r.kind !== "short") { showToast(ts.shareLiveNeedLogin); return; }
						setDialog((cur) => (cur && cur.type === "share" ? { ...cur, live: on } : cur));
						showToast(on ? ts.shareLiveOn : ts.shareLiveOff);
					} catch (e) {
						showToast(ts.shareLinkFail + (e.message || e));
					}
				},
			});
			showToast(copied ? ts.shareLinkCopied : ts.shareLinkManual);
		} catch (e) {
			showToast(ts.shareLinkFail + (e.message || e));
		}
	};

	const adoptShared = () => {
		(sharedClips || []).forEach((c) => { try { saveClip(c); } catch (e) { /* 忽略 */ } });
		const saved = saveChart(song);
		showToast(fmt(ts.sharedSaved, { n: saved.name || "" }));
		window.location.hash = "#/chords?id=" + saved.id;
	};

	const adoptImported = (imported) => {
		clearHistory();
		setSong(imported);
		setCursor({ mi: 0, si: 0, half: null });
		const saved = saveChart(imported);
		setCharts(loadCharts());
		setCurrentId(saved.id);
		if (window.location.hash !== "#/chords?id=" + saved.id) window.location.hash = "#/chords?id=" + saved.id;
	};

	const handlePackImport = (imported, clips) => {
		const restoreClips = () => (clips || []).forEach((c) => saveClip(c));
		const clash = charts.find((c) => c.id === imported.id);
		if (!clash) { restoreClips(); adoptImported(imported); showToast(ts.importedPack); return; }
		setDialog({
			type: "choose",
			title: ts.importConflict,
			text: fmt(ts.importConflictText, { n: clash.name || imported.name }),
			options: [
				{
					label: ts.overwrite,
					danger: true,
					onPick: () => {
						restoreClips();
						saveChart({ ...imported, id: clash.id });
						adoptImported({ ...imported, id: clash.id });
						showToast(ts.overwrote);
					},
				},
				{ label: ts.importAsNew, onPick: () => { restoreClips(); adoptImported(imported); showToast(ts.importedPack); } },
			],
		});
	};

	const doImportFile = (e) => {
		const file = e.target.files && e.target.files[0];
		e.target.value = "";
		if (!file) return;
		const reader = new FileReader();
		reader.onload = () => {
			const text = String(reader.result);
			try {
				if (isChartPack(text)) {
					const { song: packed, clips } = unpackChartBundle(text);
					handlePackImport(packed, clips);
					return;
				}
				const imported = importMusicXml(text, file.name.replace(/\.musicxml$|\.xml$/i, ""));
				if (!imported) { setDialog({ type: "alert", title: ts.importTitle, text: ts.importFail }); return; }
				adoptImported(imported);
				setDialog({ type: "alert", title: ts.importTitle, text: ts.importXmlWarn });
			} catch (err) {
				setDialog({ type: "alert", title: ts.importTitle, text: ts.importFailShort + "：" + err.message });
			}
		};
		reader.readAsText(file);
	};

	const promptImportCode = () =>
		setDialog({
			type: "prompt",
			multiline: true,
			title: ts.importCode,
			label: ts.importCodePh,
			value: "",
			onOk: (v) => {
				const code = String(v || "").trim();
				if (!code) return;
				try {
					const { song: packed, clips } = unpackChartBundle(code);
					handlePackImport(packed, clips);
				} catch (err) {
					setDialog({ type: "alert", title: ts.importCode, text: err.message });
				}
			},
		});

	const goSongList = () => {
		flushSave();
		window.location.hash = "#/chords";
	};

	const newSong = () => {
		const base = ts.newSong;
		const used = charts.filter((c) => (c.name || "").startsWith(base)).length;
		const sn = createSong(used ? `${base} ${used + 1}` : base);
		saveChart(sn);
		window.location.hash = "#/chords?id=" + sn.id;
	};

	const removeChartById = (id) => {
		const target = charts.find((c) => c.id === id);
		if (!target) return;
		setDialog({
			type: "confirm",
			title: ts.delSong,
			text: fmt(ts.delConfirmOne, { n: target.name || "" }),
			onOk: () => {
				clearHistory();
				deleteChart(id);
				setCharts(loadCharts());
				if (id === currentId) { window.location.hash = "#/chords"; return; }
				showToast(fmt(ts.deleted, { n: target.name || "" }));
			},
		});
	};

	const makeClip = () => {
		const built = buildSongClip(song, keyAtFn);
		if (!built) { setDialog({ type: "alert", title: ts.makeClip, text: ts.noChords }); return; }
		saveClip(built.clip);
		window.location.hash = `#/dynamic?c=${built.clip.id}`;
	};

	const sections = song.measures.map((m, mi) => ({ mi, name: m.section })).filter((s) => s.name);
	const jumpToSection = (mi) => {
		const el = document.querySelectorAll(".cc-cell")[mi];
		if (!el) return;
		setCursor((c) => ({ ...c, mi, half: null }));
		window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 70) });
	};
	const navOpenNow = () => { clearTimeout(navTimerRef.current); setNavOpen(true); };
	const navCloseSoon = () => { clearTimeout(navTimerRef.current); navTimerRef.current = setTimeout(() => setNavOpen(false), 280); };

	// 空指法图自动带入前同和弦指法
	const prevSameChordFig = (mi, si, half, chord) => {
		const rootPc = chord && chord.degree != null ? degreePc(chord.degree, chord.acc || 0, keyAt(mi)) : null;
		const q = chord?.quality || "";
		const curPos = si * 2 + (half ?? 0);
		let found = null, nearest = null;
		for (let m = 0; m <= mi; m++) {
			const slots = song.measures[m]?.slots || [];
			for (let s = 0; s < slots.length; s++) {
				if (m === mi && s * 2 >= curPos) break;
				const units = slots[s].split ? slots[s].split : [slots[s]];
				for (let h = 0; h < units.length; h++) {
					const u = units[h];
					if (!u.fig || !Object.keys(u.fig).length) continue;
					nearest = u.fig;
					if (rootPc != null && u.kind === "chord" && u.chord) {
						const uRoot = degreePc(u.chord.degree, u.chord.acc || 0, keyAt(m));
						if (uRoot === rootPc && (u.chord.quality || "") === q) found = u.fig;
					}
				}
			}
		}
		return found || nearest;
	};

	const editFig = (mi, si, half) => {
		setPopupOpen(false);
		setFigTarget({ mi, si, half });
	};

	const layout = useMemo(() => buildChartLayout(song, autoPer, { repToggle }), [song, autoPer, repToggle]);

	const sheetHandlers = {
		onRename: (name) => setSong((s) => ({ ...s, name })),
		onRenameBlur: () => { if (dirtyRef.current) persistNow(); },
		onEditFig: editFig,
		onHoverBeat: (pos) => { hoverBeatRef.current = pos; },
		onLeaveBeat: (mi, si) => {
			const h = hoverBeatRef.current;
			if (h && h.mi === mi && h.si === si) hoverBeatRef.current = null;
		},
		onTapChord: (mi, si, half) => (e) => {
			if (!editing || copyMode) return;
			e.stopPropagation();
			setCursor({ mi, si, half });
			setCursorOn(true);
			setPopupOpen(true);
		},
		onDblFig: (mi, si, half) => (e) => {
			if (!editing || copyMode) return;
			e.stopPropagation();
			editFig(mi, si, half);
		},
		onToggleSplit: toggleSplit,
		onBeginSelDrag: beginSelDrag,
		onExtendSelDrag: extendSelDrag,
		onCellContextMenu: (e, m, mi) => {
			if (!editing || copyMode || e.target.closest(".cc-mmenu") || !e.target.closest(".cc-beat")) return;
			e.preventDefault();
			const firstEmpty = m.slots.findIndex((sl) => (sl.split ? sl.split.every((u) => u.kind !== "chord") : sl.kind !== "chord"));
			setCursor({ mi, si: cursor.mi === mi ? Math.min(cursor.si, m.slots.length - 1) : (firstEmpty === -1 ? 0 : firstEmpty), half: null });
			setPopupOpen(false);
			setCellMenu((cm) => (cm && cm.mi === mi ? null : { mi, x: e.clientX, y: e.clientY }));
		},
		onCellClick: (e, m, mi) => {
			if (copyMode || !editing) return;
			if (e.target.closest(".cc-beat, .cc-cell-lyrics, .cc-mmenu, .cc-cell-figs, .cc-cell-meta")) return;
			const firstEmpty = m.slots.findIndex((sl) => (sl.split ? sl.split.every((u) => u.kind !== "chord") : sl.kind !== "chord"));
			setCursor({ mi, si: firstEmpty === -1 ? 0 : firstEmpty, half: null });
			setCursorOn(true);
			setPopupOpen(true);
		},
		onToggleRepeat: toggleRepeat,
		onPromptSection: promptSection,
		onInsertBeat: insertBeat,
		onPatchMeasure: patchMeasure,
	};

	const copyBarNode = copyMode ? (
		<div className="cc-copybar">
			<b>⧉ {ts.copyTitle}</b>
			<span className="cc-copybar-state">
				{selRange == null
					? ts.copyHint
					: copiedCount > 0
						? fmt(ts.copyDone, { n: copiedCount })
						: fmt(ts.copySel, { a: selRange[0] + 1, b: selRange[1] + 1, n: selRange[1] - selRange[0] + 1 })}
			</span>
			<span className="cc-flex" />
			<button className="button sm accent" onClick={copySelection}>
				⧉ {ts.copyBtn} <kbd>Ctrl+C</kbd>
			</button>
			<button className="button sm" onClick={exitCopyMode}>
				{ts.copyExit} <kbd>Q</kbd>
			</button>
		</div>
	) : null;

	const popupNode = popupOpen ? (
		<div
			className="cc-cp-wrap"
			ref={popupRef}
			style={popupPos ? { left: popupPos.left, top: popupPos.top } : { visibility: "hidden" }}
		>
			<ChordPopup
				song={song}
				viewKey={keyAt(cursor.mi)}
				unit={currentUnit}
				typedHint={typedHint}
				defaultQuality={(d) => defaultQualityFor(d)}
				hasAttach={!!(currentUnit?.kind === "chord" && currentUnit.fig)}
				onAttach={() => editFig(cursor.mi, cursor.si, cursor.half)}
				canSplit={!!song.measures[cursor.mi]?.slots[cursor.si]}
				onPatchUnit={patchUnitFromPanel}
				onSetKind={(kind) => patchCurrentUnit({ kind, chord: undefined, split: undefined })}
				onToggleSplit={toggleSplit}
				onClose={() => { setPopupOpen(false); setCursorOn(false); }}
				t={t}
				keyHere={editing ? keyStepper(cursor.mi) : null}
				tab={cpTab}
				onTab={setCpTab}
			/>
		</div>
	) : null;

	return (
		<div className={`cc-page${copyMode ? " cc-copying" : ""}${figOpts.mode === "hover" ? " figmode-hover" : ""}`}>
			<ChartToolbar
				song={song}
				shared={shared}
				editing={editing}
				toolTab={toolTab}
				setToolTab={setToolTab}
				settingsOpen={settingsOpen}
				setSettingsOpen={setSettingsOpen}
				compactView={compactView}
				setCompactView={setCompactView}
				lyricsOn={lyricsOn}
				setLyricsOn={setLyricsOn}
				figOpts={figOpts}
				setFigOpts={setFigOpts}
				menuOpen={menuOpen}
				setMenuOpen={setMenuOpen}
				previewExportOpen={previewExportOpen}
				setPreviewExportOpen={setPreviewExportOpen}
				previewDisplay={previewDisplay}
				setPreviewDisplay={setPreviewDisplay}
				exportingFormat={exportingFormat}
				effectiveKey={keyAt(cursor.mi)}
				sections={sections}
				navOpen={navOpen}
				setNavOpen={setNavOpen}
				navOpenNow={navOpenNow}
				navCloseSoon={navCloseSoon}
				fileRef={fileRef}
				onGoSongList={goSongList}
				onUpdateSongKey={(key) => setSong((s0) => ({ ...s0, key }))}
				onSetTimeSig={setTimeSig}
				onAddRow={addRow}
				onAdoptShared={adoptShared}
				onMakeClip={makeClip}
				onNewSong={newSong}
				onRemoveSong={() => removeChartById(song.id)}
				onExportChart={doExportChart}
				onExportPng={doExportPng}
				onExportPdf={doExportPdf}
				onImportFile={doImportFile}
				onPromptImportCode={promptImportCode}
				onShareLink={shareLink}
				onShareChart={shareChart}
				onExportXml={doExportXml}
				onJumpToSection={jumpToSection}
				onToggleEnharmonic={() =>
					setSong((s) => ({
						...s,
						enharmonic: effectiveEnharmonic({ root: s.key?.root ?? 0, minor: !!s.key?.minor, enharmonic: s.enharmonic }) === 1 ? 0 : 1,
					}))
				}
				ts={ts}
			/>

			<div className="cc-body">
				<ChartSheet
					song={song}
					layout={layout}
					mode={editing ? "edit" : "preview"}
					display={scoreDisplay}
					figOpts={figOpts}
					compactView={compactView}
					lyricsOn={lyricsOn}
					copyMode={copyMode}
					selRange={selRange}
					cursor={cursor}
					cursorOn={cursorOn}
					repToggle={repToggle}
					ts={ts}
					scoreRef={scoreRef}
					copyBarNode={copyBarNode}
					popupNode={popupNode}
					handlers={sheetHandlers}
					renderCellMenu={(m, mi) => (
						<CellContextMenu
							menuRef={cellMenuRef}
							cellMenu={cellMenu}
							measure={m}
							mi={mi}
							cursor={cursor}
							onClose={() => setCellMenu(null)}
							onAddMeasure={addMeasure}
							onDuplicateMeasure={duplicateMeasure}
							onRemoveMeasure={removeMeasure}
							onInsertBeat={insertBeat}
							onRemoveBeat={removeBeat}
							onPromptSection={promptSection}
							onPatchMeasure={patchMeasure}
							keyStepperNode={keyStepper(mi)}
							ts={ts}
						/>
					)}
				/>
			</div>

			{figTarget != null
				? (() => {
						const u = unitAt(figTarget.mi, figTarget.si, figTarget.half);
						const preFig =
							!u?.fig || !Object.keys(u.fig).length
								? prevSameChordFig(figTarget.mi, figTarget.si, figTarget.half, u?.chord)
								: null;
						const sameFigs =
							u?.chord && u.chord.degree != null
								? collectSameChordFigs(
										song.measures,
										degreePc(u.chord.degree, u.chord.acc || 0, keyAt(figTarget.mi)),
										u.chord.quality === "M" ? "" : u.chord.quality || "",
										keyAt,
										figTarget
								  )
								: [];
						return createPortal(
							<div
								className="figbe-mask"
								onMouseDown={(e) => {
									if (e.target === e.currentTarget) setFigTarget(null);
								}}
							>
								<div className="figbe-box">
									<FigBoardEditor
										initialData={u?.fig && Object.keys(u.fig).length ? u.fig : preFig || undefined}
										chord={u?.chord}
										viewKey={keyAt(figTarget.mi)}
										figOpts={figOpts}
										recentFigs={sameFigs}
										showToast={showToast}
										onAutoSave={(figData) => patchUnit(figTarget.mi, figTarget.si, figTarget.half, { fig: figData || undefined })}
										onClose={() => setFigTarget(null)}
									/>
								</div>
							</div>,
							document.body
						);
				  })()
				: null}

			<div className="cc-build-ver" title={ts.buildVerTip}>v267</div>

			<ChartDialog dialog={dialog} setDialog={setDialog} inputRef={dialogInputRef} ts={ts} />
			{toast ? <Toast key={toast.key} message={toast.msg} onClose={() => setToast(null)} /> : null}
		</div>
	);
}
