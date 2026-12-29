import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLanguage, getT, fmt, zh } from "../i18n";
import { SECTION_TINTS } from "../colorConfig";
import { ChordPopup } from "./ChordPopup";
import { FigView } from "./ChordFig.jsx";
import { FigBoardEditor } from "./FigBoardEditor.jsx";
import { UiSelect } from "./UiSelect";
import { Toast } from "./Toast";

// 指法小图尺寸档位移到 chordChartModel（与每谱一份的展示设置同住）

// 该拍单元真的画得出指法图（和弦/延音拍 + 至少一个可见音；与 FigView 的判定同口径）——
// 空 fig 对象画不出东西，它的槽位算"没图"，左邻的图可以跨过来拉宽
const figVisible = (u) => !!(u && u.fig
	&& Object.keys(u.fig).some(k => !k.startsWith("conn") && k !== "connections" && (u.fig[k] || {}).visibility === "visible"));

// 歌词加粗区间 → 富文本 span（.cc-lyrics-rich 覆盖层用）；区间先裁到当前文本长度
function richLyric(text, ranges) {
	const t = text || "";
	const segs = normalizeBoldRanges(ranges, t.length);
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

import { formatInline, formatDegree, resolvedQuality, diatonicSeventh, chordFromNameToken, degreePc, effectiveEnharmonic, sus4Quality } from "../utils/chordLib";
import { createPortal } from "react-dom";
import { ChordSign } from "./ChordSign";
import { KeyPicker } from "./KeyPicker";
import {
	loadCharts, saveChart, deleteChart, createSong, createMeasure, resizeMeasure, insertBeatInSong, deleteBeatInSong,
	KEY_LETTERS, keyPcOf, keySpellOf, keyLabelText, normalizeBoldRanges, toggleBoldRange, collectSameChordFigs,
	FIG_SIZES, defaultFigOpts, normalizeFigOpts, repeatToggles, unfoldRepeat, foldRepeat, unfoldPasses
} from "../utils/chordChartModel";
import { expandSong, effectiveHouses } from "../utils/chartPlayback";
import { remoteIsNewer } from "../utils/syncEngine";
import { buildSongClip } from "../utils/chartFrames";
import { exportMusicXml, importMusicXml } from "../utils/musicxmlChart";
import { exportChartPng, exportChartPdf } from "../utils/exportChartFile";
import { packChart, unpackChartBundle, chartShareCode, isChartPack } from "../utils/chartPack";
import { createShareLink } from "../utils/shareModel";
import { saveClip } from "../utils/clipModel";

const PC_KEY = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
// 小节标色（着色页签）：段落视觉标记
const TINTS = {
	red: SECTION_TINTS.red,
	blue: SECTION_TINTS.blue,
	green: SECTION_TINTS.green,
	gold: SECTION_TINTS.gold
};

const END_BARS = [
	{ v: "single", label: "|" },
	{ v: "double", label: "‖" },
	{ v: "final", label: "⏨" },
	{ v: "repeatEnd", label: ":‖" }
];

// 和弦谱页：格子谱面 + 键盘编辑 + 播放 + 移调 + MusicXML + 动图生成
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
		return (routedId && list.find(c => c.id === routedId)) || list[0] || createSong(ts.firstSong);
	});
	// 路由 id 不存在（被删/链错）：退回曲目列表页（分享查看态不走库）
	useEffect(() => {
		if (shared) return;
		if (routedId && !loadCharts().some(c => c.id === routedId)) window.location.replace('#/chords');
	}, [routedId]);
	const [cursor, setCursor] = useState({ mi: 0, si: 0, half: null });
	const [cursorOn, setCursorOn] = useState(false); // 光标选中态：点拍点亮，点谱面外熄灭（v229 前常亮）
	const [menuOpen, setMenuOpen] = useState(false); // 工具行「更多」菜单
	const [previewExportOpen, setPreviewExportOpen] = useState(false); // 预览栏「导出」下拉（工程文件 / 图片 / PDF）
	const [exportingFormat, setExportingFormat] = useState(null); // 'png' | 'pdf' | null（渲染期间防连点）
	const [settingsOpen, setSettingsOpen] = useState(false); // 谱头「设置」面板
	// 菜单（⚙设置 / ⋯更多 / 小节右键）：点击任何菜单外区域即关闭
	useEffect(() => {
		const onDocDown = (e) => {
			if (e.target.closest(".cc-settings, .cc-settings-btn")) return;
			if (e.target.closest(".cc-menu, .cc-more-btn, .cc-export-btn")) return;
			if (e.target.closest(".cc-mmenu")) return;
			setSettingsOpen(false); setMenuOpen(false); setPreviewExportOpen(false); setCellMenu(null);
		};
		document.addEventListener("mousedown", onDocDown);
		return () => document.removeEventListener("mousedown", onDocDown);
	}, []);
	// 光标熄灭：点击拍格/弹层/菜单/工具行之外的任意区域 = 撤销选中（v229 前光标常亮）
	// .cc-cell 必须在白名单：复制模式拖选小节从小节格按下起手（空谱拍格元素不占位，按下落在格上）——
	// 格不在白名单时 q 进复制模式后一按下就退出（实测踩雷）
	useEffect(() => {
		const onDocDown = (e) => {
			if (e.target.closest(".cc-beat, .cc-cell, .cc-cp-wrap, .cc-toolbar, .cc-settings, .cc-menu, .cc-mmenu, .cc-prefs, .cc-copybar, .cc-nav-menu, .cc-dialog, .cc-modal-mask, .cc-figview, .cc-figmodal, .figbe-mask, .cc-cell-menu")) return;
			if (e.target.closest("[class*=popup], [class*=dialog]")) return;
			setCursorOn(false);
			setPopupOpen(false);
			setCopyMode(false);
		};
		document.addEventListener("mousedown", onDocDown);
		return () => document.removeEventListener("mousedown", onDocDown);
	}, []);

	// 钉顶工具行的实测高度 → CSS 变量：复制模式操作条 sticky 时垫在它下面（行高随页签/工具行变化）
	useEffect(() => {
		const tb = document.querySelector(".cc-toolbar");
		if (!tb || typeof ResizeObserver === "undefined") return;
		const page = document.querySelector(".cc-page");
		const set = () => page && page.style.setProperty("--cc-toolbar-h", tb.offsetHeight + "px");
		set();
		const ro = new ResizeObserver(set);
		ro.observe(tb);
		return () => ro.disconnect();
	}, []);
	// 工具栏页签：和弦 | 小节 | 预览；分享查看态钉死在预览（任何 setToolTab 都不生效）
	const [toolTabRaw, setToolTab] = useState(shared ? "preview" : "chord");
	const toolTab = shared ? "preview" : toolTabRaw;
	// 预览记谱形式（编辑态恒为数字功能谱）：number=1-7 | roman=I/vi | name=Am/Dmaj7
	const [previewDisplay, setPreviewDisplay] = useState(song.display === "name" ? "name" : "number");
	// Q 复制模式：选相邻小节段 → Ctrl+C 复制 → Ctrl+V 整段插入到光标小节之后
	const [copyMode, setCopyMode] = useState(false);
	const [sel, setSel] = useState({ anchor: null, end: null }); // 选区（小节索引；end=null 表示还没成段）
	const [copiedCount, setCopiedCount] = useState(0);
	const [cpTab, setCpTab] = useState("chord"); // 弹层页签（C/B/R 切换）
	const [cellMenu, setCellMenu] = useState(null);
	// 菜单防截屏：任何下拉（⚙/⋯/小节菜单）打开后钳回视口内——
	// 移动端工具栏可能横向溢出，菜单 right:0 对齐的是溢出祖先的右缘而非屏幕
	useLayoutEffect(() => {
		const el = document.querySelector(".cc-menu, .cc-mmenu, .cc-settings");
		if (!el) { return; }
		el.style.transform = "";
		const r = el.getBoundingClientRect();
		let dx = 0, dy = 0;
		if (r.right > innerWidth - 4) dx = innerWidth - 4 - r.right;
		if (r.left + dx < 4) dx = 4 - r.left;
		if (r.bottom > innerHeight - 4) dy = innerHeight - 4 - r.bottom;
		if (r.top + dy < 4) dy = 4 - r.top;
		if (dx || dy) el.style.transform = `translate(${dx}px, ${dy}px)`;
	}, [menuOpen, previewExportOpen, cellMenu, settingsOpen]);

 // 打开的小节菜单 mi
	const [popupOpen, setPopupOpen] = useState(false); // 就地和弦面板
	const [popupPos, setPopupPos] = useState(null);
	const [typedHint, setTypedHint] = useState(""); // 键盘输入中的和弦串（面板头显示）
	const [toast, setToast] = useState(null); // { msg, key } 应用内轻提示（替代 alert）
	// 应用内对话框（替代原生 prompt/confirm/alert）：{ type:'prompt'|'confirm'|'alert', title, label?, value?, text?, onOk }
	const [dialog, setDialog] = useState(null);

	const dialogInputRef = useRef(null);
	const showToast = (msg) => setToast({ msg, key: Date.now() });
	// 本机存储写满（persistCharts 广播）：编辑页的防抖保存撞配额也要让人知道"没存上"
	useEffect(() => {
		const onFull = () => showToast(getT().chords.storageFull);
		window.addEventListener("fretboard:storage-full", onFull);
		return () => window.removeEventListener("fretboard:storage-full", onFull);
	}, []);
	const clipRef = useRef(null); // Ctrl+C/V 剪贴板：{type:'chord',chord} | {type:'measure',slots}
	const dragRef = useRef(false); // 复制模式拖选中
	const hoverBeatRef = useRef(null); // 鼠标悬停的拍子：hover + Backspace 直接清那个拍，不必先点选它
	const typeRef = useRef({ t: 0, mode: null, sub: null }); // 键入状态：mode='degree'|'name'，sub='bass'

	useEffect(() => {
		if (!popupOpen) return;
		const close = (e) => { if (!e.target.closest(".cc-cp, .cc-beat, .cc-mmenu")) setPopupOpen(false); };
		document.addEventListener("mousedown", close);
		return () => document.removeEventListener("mousedown", close);
	}, [popupOpen]);

	// 就地面板定位：以视口为准先算弹层顶边，再换算回谱面坐标（弹层 absolute 于谱面，随内容滚动）。
	// 下方放得下朝下，上方放得下才朝上；两边都放不下选空间大的一边并贴边钳制——绝不开出屏幕。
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
			const topInset = 60; // 应用顶栏高度：弹层不许钻到它底下
			const gap = 8;
			const spaceBelow = window.innerHeight - gap - r.bottom;
			const spaceAbove = r.top - topInset - gap;
			const clampTop = (t) => Math.max(topInset + gap, Math.min(t, window.innerHeight - gap - ph));
			const beatLeft = r.left - sr.left;
			let left, vpTop;
			if (spaceBelow >= ph || spaceAbove >= ph) {
				// 上下放得下：紧贴拍下/上沿，与拍不相交
				left = Math.max(4, Math.min(beatLeft, sr.width - pw - 8));
				vpTop = clampTop(spaceBelow >= ph ? r.bottom + gap : r.top - gap - ph);
			} else {
				// 上下都放不下（弹层比可视余量高）：挪到拍侧边，纵向对齐拍心——绝不盖住当前和弦。
				// 先右后左；谱面两侧都容不下时才钳回谱内兜底
				const inScoreX = (x) => x >= 4 && x + pw <= sr.width - 8;
				const rightX = beatLeft + r.width + gap;
				const leftX = beatLeft - pw - gap;
				if (inScoreX(rightX)) left = rightX;
				else if (inScoreX(leftX)) left = leftX;
				else left = Math.max(4, Math.min(beatLeft, sr.width - pw - 8));
				vpTop = clampTop(r.top + r.height / 2 - ph / 2);
			}
			const top = Math.round(vpTop - sr.top);
			setPopupPos(prev => (prev && prev.left === left && prev.top === top) ? prev : { left, top });
		};
		place();
		const id = requestAnimationFrame(place);
		return () => cancelAnimationFrame(id);
	}, [popupOpen, cursor]); // 故意不依赖 song：编辑内容时菜单位置冻结，点了什么都不要动

	// 复制模式：松手结束拖选
	useEffect(() => {
		if (!copyMode) return;
		const up = () => { dragRef.current = false; };
		window.addEventListener("mouseup", up);
		return () => window.removeEventListener("mouseup", up);
	}, [copyMode]);

	useEffect(() => {
		if (!cellMenu) return;
		const close = (e) => { if (!e.target.closest(".cc-mmenu")) setCellMenu(null); };
		document.addEventListener("mousedown", close);
		return () => document.removeEventListener("mousedown", close);
	}, [cellMenu]);
	// 右键菜单防遮挡：打开在鼠标右下 +6px（首项不被光标压住），超视口边缘则往回拉
	const cellMenuRef = useRef(null);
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
	const undoStackRef = useRef([]);
	const redoStackRef = useRef([]);
	const prevSongRef = useRef(null);
	const suppressHistoryRef = useRef(false); // undo/redo 恢复不算新编辑
	const lastPushAtRef = useRef(0); // 上次压栈时刻：短时间连击合并为一步撤销
	// 会话级切换（切歌/新建/删除/导入）：撤销栈整体作废——不能让 Ctrl+Z 翻回另一首歌
	const clearHistory = () => {
		undoStackRef.current = [];
		redoStackRef.current = [];
		suppressHistoryRef.current = true;
		lastPushAtRef.current = 0;
	};
	const fileRef = useRef(null);

	// 和弦图展示设置(方向/度数/尺寸/展示模式):每谱一份,存 song.figOpts——随谱走账号同步/工程文件/分享码,
	// 两台设备打开同一首谱子渲染一致;不再是全局一份 localStorage。
	// 老谱没有该字段时回退旧全局种子(各设备沿用自己最后一次的全局选择),第一次改动即写进谱子开始随谱同步。
	// 尺寸只在悬浮模式生效(内嵌图随拍宽自适应);figV=3 默认 内嵌+横向+和弦内
	const figSeed = useMemo(() => {
		try {
			const v = JSON.parse(localStorage.getItem("fretboard-figopts") || "null");
			if (v && v.orientation) return normalizeFigOpts(v);
		} catch (e) { /* 忽略 */ }
		return defaultFigOpts();
	}, []);
	const figOpts = normalizeFigOpts(song.figOpts || figSeed);
	const setFigOpts = (updater) => setSong(s => {
		const base = s.figOpts || figSeed;
		return { ...s, figOpts: normalizeFigOpts(typeof updater === "function" ? updater(base) : updater) };
	});

	// 简略模式：每两拍并成一格展示（双和弦并成反拍对；本身是反拍的只留前半）——谱面更紧凑，纯显示层不动数据
	const [compactView, setCompactView] = useState(() => {
		try { return localStorage.getItem("fretboard-cc-compact") === "1"; } catch (e) { return false; }
	});
	useEffect(() => {
		try { localStorage.setItem("fretboard-cc-compact", compactView ? "1" : "0"); } catch (e) { /* 忽略 */ }
	}, [compactView]);

	// 歌词显隐：关掉后整行歌词不渲染，谱面高度随之变矮（纯显示层，数据不动）
	const [lyricsOn, setLyricsOn] = useState(() => {
		try { return localStorage.getItem("fretboard-cc-lyrics") !== "0"; } catch (e) { return true; }
	});
	useEffect(() => {
		try { localStorage.setItem("fretboard-cc-lyrics", lyricsOn ? "1" : "0"); } catch (e) { /* 忽略 */ }
	}, [lyricsOn]);

	const typeTimerRef = useRef(null);
	const scoreRef = useRef(null);

	// 每行小节数自适应谱面宽度：按拍数估小节最小宽，宽屏多放几节、窄屏少放——而不是把固定 4 节拉到失真
	const [autoPer, setAutoPer] = useState(song.rowsPerLine || 4);
	useEffect(() => {
		const el = scoreRef.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		// 量"可用宽度"必须用父容器：谱面自身的 clientWidth 受网格最小内容宽影响——
		// 每行小节数一多，网格撑出的最小宽度就把自身宽度钉住，观察器永远收不到变窄信号
		// （简略模式窄屏曾因此卡在宽屏的行数、横向溢出）
		const box = el.parentElement || el;
		const calc = () => {
			const slotsPer = (songRef.current.timeSig || 4) * 2; // 每小节拍格数（半拍制）
			// 简略模式每格装两拍、小节只占一半宽 → 每行多放一倍小节，谱面整体更紧凑
			const minMeasure = (slotsPer * 40 + 40) / (compactView ? 2 : 1);
			const per = Math.max(2, Math.min(8, Math.floor(box.clientWidth / minMeasure)));
			setAutoPer(p => (p === per ? p : per));
		};
		calc();
		const ro = new ResizeObserver(calc);
		ro.observe(box);
		ro.observe(el);
		// 后台标签页的渲染管线被挂起，ResizeObserver 不回调（切回前台才会补）；
		// window resize 与 visibilitychange 是普通 DOM 事件，可兜住后台改窗口大小/切回的场景
		window.addEventListener("resize", calc);
		const onVis = () => { if (!document.hidden) calc(); };
		document.addEventListener("visibilitychange", onVis);
		return () => {
			ro.disconnect();
			window.removeEventListener("resize", calc);
			document.removeEventListener("visibilitychange", onVis);
		};
	}, [song.timeSig, compactView]);

	// 内嵌图行跨拍拉宽用的实测几何：各拍数下的拍格宽(byN[拍数])、拍距(gap)、图高(--cc-fig-h，窄屏断点会降到 72)。
	// 图 svg 要按"跨过的那段槽位"的真实像素宽重算几何，只能量 DOM。
	// ⚠测量绝不能挂在"每次渲染"上： setState → 重渲染 → 再测量 若赶上布局在两个状态间振荡(自动每行小节数/滚动条
	// 出现消失正好卡在阈值)，比较器永不收敛 → Maximum update depth 白屏。所以只在"会改变拍宽的结构变化"后同步量
	// (模式/简略/每行小节数/拍号/各小节拍数——插拍删拍改 slots.length)，宽度类变化(窗口缩放/字体)走 ResizeObserver 与 resize。
	const [figMetrics, setFigMetrics] = useState(null);
	const measureFigMetrics = useCallback(() => {
		const el = scoreRef.current;
		if (!el) return;
		const slotsEl = el.querySelector(".cc-cell-slots");
		const gap = slotsEl ? parseFloat(getComputedStyle(slotsEl).columnGap) || 0 : 0;
		const figH = parseFloat(getComputedStyle(el).getPropertyValue("--cc-fig-h")) || 88;
		const byN = {};
		const cells = el.querySelectorAll(".cc-cell");
		// 下一小节是否真的与本级同行(DOM 实测 top)——首行反复开始格加宽等会让实际分行偏离
		// floor(mi/autoPer) 的均匀假设(m0 rep-start 行只有 4 格、其余 5 格实测踩雷),
		// 跨小节拉宽若按索引推算同行,行尾格的图会冲出行的右缘悬空
		const sameLineNext = [];
		cells.forEach((cell, i) => {
			const beats = cell.querySelectorAll(".cc-beat");
			if (beats.length && byN[beats.length] == null) byN[beats.length] = Math.round(beats[0].getBoundingClientRect().width * 100) / 100;
			const next = cells[i + 1];
			sameLineNext[i] = !!next && Math.round(next.getBoundingClientRect().top) === Math.round(cell.getBoundingClientRect().top) ? "1" : "0";
		});
		const sameLineSig = sameLineNext.join("");
		// 相邻小节格的水平实距(.cc-line 是 flex,间距来自盒模型,量出来最可靠)——简略模式跨小节拉宽要用
		const mgap = cells.length >= 2 ? Math.round((cells[1].getBoundingClientRect().left - cells[0].getBoundingClientRect().right) * 100) / 100 : 0;
		setFigMetrics(prev => (prev && prev.gap === gap && prev.figH === figH && prev.mgap === mgap && prev.sameLineSig === sameLineSig && JSON.stringify(prev.byN) === JSON.stringify(byN) ? prev : { gap, figH, mgap, byN, sameLineSig }));
	}, []);
	// 结构变化后 layout 阶段同步量：拉宽在首帧绘制前就位，无闪跳
	const slotSig = song.measures.map(m => m.slots.length).join(",");
	useLayoutEffect(() => {
		if (figOpts.mode === "inline") measureFigMetrics();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [figOpts.mode, compactView, autoPer, song.timeSig, slotSig]);
	useEffect(() => {
		// 窗口缩放/字体加载等宽度类变化不经 React 重渲染，靠观察器补量
		const el = scoreRef.current;
		if (!el || figOpts.mode !== "inline" || typeof ResizeObserver === "undefined") return;
		const ro = new ResizeObserver(measureFigMetrics);
		ro.observe(el);
		window.addEventListener("resize", measureFigMetrics);
		return () => { ro.disconnect(); window.removeEventListener("resize", measureFigMetrics); };
	}, [figOpts.mode, measureFigMetrics]);

	const popupRef = useRef(null);
	const saveTimerRef = useRef(null);

	const editing = toolTab !== "preview"; // 预览页签 = 查看态；其余页签 = 编辑（tab 栏永远不变）
	const viewKey = { root: song.key?.root ?? 0, minor: !!song.key?.minor };
	// 生效调：小节级转调标记（keyRoot）覆盖到该小节起；全局移调叠加 —— 播放/按法/音名显示都用它
	// enharmonic（0=♯/1=♭）随行携带：音名模式的拼写切换直接生效（nameOfPc 读 key.enharmonic）
	const keyAt = (mi) => {
		let key = { root: song.key?.root ?? 0, minor: !!song.key?.minor, enharmonic: song.enharmonic };
		for (let i = 0; i <= mi && song.measures.length; i++) {
			const m = song.measures[i];
			if (m && m.keyRoot != null) key = { root: m.keyRoot, minor: !!m.keyMinor, enharmonic: song.enharmonic };
		}
		return key;
	};
	const keyAtFn = (mi) => keyAt(typeof mi === "number" ? mi : cursor.mi);
	const songRef = useRef(song);
	songRef.current = song;
	// 落盘基线：savedAtRef = 本地最后一次落盘/采纳的版本号（updatedAt）；dirtyRef = 内存里有未落盘的编辑。
	// song 里的 updatedAt 只在 loadCharts 时来自磁盘，本地保存不会回写它——拿它当"谁更新"的判据会误判：
	// 保存过一次之后磁盘版本号永远比内存新，卸载冲刷会以为"远端更新过"而丢掉最后 800ms 的编辑。
	const savedAtRef = useRef(song.updatedAt || 0);
	const dirtyRef = useRef(false);
	// 立即落盘（并同步落盘基线）：改名等"就该瞬间生效"的改动走这里；分享查看态永不落盘
	const persistNow = () => {
		if (shared) return songRef.current;
		const saved = saveChart(songRef.current);
		dirtyRef.current = false;
		savedAtRef.current = saved.updatedAt || Date.now();
		return saved;
	};

	const openChart = (id) => {
		const c = charts.find(x => x.id === id);
		if (!c) return;
		clearHistory();
		setSong(c);
		setCurrentId(id);
		setTransposeRoot(null);
		setCursor({ mi: 0, si: 0, half: null });
	};

	// 分享查看态热更新：实时链接推送了新版本 → 采纳进内存（song 初始化是惰性 useState，
	// prop 变化本不会进状态）。不重挂载，滚动位置/工具页签都不动；同引用时 React 自己会跳过。
	useEffect(() => {
		if (sharedSong) setSong(sharedSong);
	}, [sharedSong]);

	// 多标签页同步：其他标签页保存了更新的谱子 → 采纳，避免本页用旧内存覆盖丢数据（分享查看态不走库，全部旁路）
	useEffect(() => {
		if (shared) return;
		const onSynced = () => {
			setCharts(loadCharts());
			// 实时跟进：存储里的版本比内存新（别的浏览器改了这首）且本页没有未落盘编辑 → 采纳远端
			if (dirtyRef.current) return;
			const latest = loadCharts().find(c => c.id === songRef.current.id);
			if (remoteIsNewer(latest, songRef.current)) {
				suppressHistoryRef.current = true; // 采纳远端不算一步撤销
				adoptedRef.current = latest; // 这版是云端来的，别原样回存
				dirtyRef.current = false;
				setSong(latest);
				clearHistory(); // 远端结构与本地撤销栈不再对应
			}
		};
		window.addEventListener("fretboard:charts-synced", onSynced);
		return () => window.removeEventListener("fretboard:charts-synced", onSynced);
	}, []);

	// 正在编辑的曲被远端删除：退出到列表，并禁止卸载冲刷把它存回来（否则删除被本地复活）
	const deletedByRemoteRef = useRef(false);
	useEffect(() => {
		if (shared) return;
		const onDeleted = (e) => {
			const d = e.detail || {};
			if (d.id && d.id === songRef.current.id) {
				deletedByRemoteRef.current = true;
				clearTimeout(saveTimerRef.current);
				saveTimerRef.current = null;
				dirtyRef.current = false; // 远端已删：内存里的版本不再算"待保存"
				window.location.hash = "#/chords";
			}
		};
		window.addEventListener("fretboard:charts-deleted", onDeleted);
		return () => window.removeEventListener("fretboard:charts-deleted", onDeleted);
	}, []);

	useEffect(() => {
		if (shared) return;
		const onStorage = (e) => {
			if (e.key !== "fretboard-chordcharts") return;
			if (dirtyRef.current) return; // 本页还有未落盘的编辑：先让本地保存赢，下次再对齐远端
			try {
				const latest = loadCharts().find(c => c.id === songRef.current.id);
				if (remoteIsNewer(latest, songRef.current)) {
					adoptedRef.current = latest; // 采纳来的版本别再原样回存
					clearHistory(); // 采纳远端后旧撤销栈失效
					setSong(latest);
				}
			} catch (err) { /* 忽略 */ }
		};
		window.addEventListener("storage", onStorage);
		return () => window.removeEventListener("storage", onStorage);
	}, []);

	// 下发确认（cloud-ack）后把新版本号领回内存 song。不领的话内存 rev 停在旧值，
	// 下一次保存带过期 baseRev —— 服务端判"基于旧版本修改"给 409，同页连续编辑
	// 全部自己跟自己冲突，炸出一串"冲突副本"（内容其实只有自己一个人在改）。
	useEffect(() => {
		if (shared) return;
		const onAck = (e) => {
			const d = e.detail || {};
			if (d.table !== "charts" || !d.item || d.item.id !== songRef.current.id) return;
			const nr = Number(d.item.rev) || 0;
			if (nr <= (Number(songRef.current.rev) || 0)) return;
			const next = { ...songRef.current, rev: nr };
			adoptedRef.current = next;      // 只是版本号前进，不算编辑：不触发自动保存
			suppressHistoryRef.current = true; // 也不进撤销栈
			setSong(next);
		};
		window.addEventListener("fretboard:cloud-ack", onAck);
		return () => window.removeEventListener("fretboard:cloud-ack", onAck);
	}, []);

	// 谱尾自动留空位：最后一小节里有和弦图就自动补一个空小节——输入到谱尾永远有地方继续。
	// 刚发生过"小节数变少"的这一次变化不补（用户删掉谱尾空小节/删除一拍缩掉末节的意图要尊重，
	// 不能转眼又长回来）；之后任何新编辑落进末小节，空位照常补出。
	const prevMCountRef = useRef(song.measures.length);
	useEffect(() => {
		const n = song.measures.length;
		const shrank = n < prevMCountRef.current;
		prevMCountRef.current = n;
		if (shrank || !editing) return;
		const last = song.measures[n - 1];
		if (!last) return;
		const hasFig = last.slots.some(sl => sl.split ? sl.split.some(u => u && u.kind === "chord") : sl.kind === "chord");
		if (!hasFig) return;
		// 更新器里再判一次：同一批更新可能被多次调用（React StrictMode 双跑 effect），
		// 幂等才能保证只补一节
		setSong(s => {
			const lastNow = s.measures[s.measures.length - 1];
			const hasChordNow = lastNow && lastNow.slots.some(sl => sl.split ? sl.split.some(u => u && u.kind === "chord") : sl.kind === "chord");
			if (!hasChordNow) return s;
			return { ...s, measures: [...s.measures, createMeasure(s.timeSig || lastNow.slots.length || 4)] };
		});
	}, [song, editing]);

	// 编辑历史（撤销/重做）：song 变化自动记录前值；800ms 内的连击（跟打修饰/歌词连输）合并为一步
	useEffect(() => {
		if (prevSongRef.current && prevSongRef.current !== song) {
			if (suppressHistoryRef.current) {
				suppressHistoryRef.current = false;
			} else {
				const now = Date.now();
				if (now - lastPushAtRef.current > 800) {
					undoStackRef.current.push(prevSongRef.current);
					if (undoStackRef.current.length > 60) undoStackRef.current.shift();
					redoStackRef.current = [];
				}
				lastPushAtRef.current = now;
			}
		}
		prevSongRef.current = song;
	}, [song]);

	const undo = useCallback(() => {
		const prev = undoStackRef.current.pop();
		if (!prev) return;
		redoStackRef.current.push(songRef.current);
		suppressHistoryRef.current = true;
		lastPushAtRef.current = 0;
		setSong(prev);
		setCurrentId(prev.id); // 跨歌撤销时歌单高亮同步
	}, []);

	const redo = useCallback(() => {
		const next = redoStackRef.current.pop();
		if (!next) return;
		undoStackRef.current.push(songRef.current);
		suppressHistoryRef.current = true;
		lastPushAtRef.current = 0;
		setSong(next);
		setCurrentId(next.id);
	}, []);

	// 采纳远端版本时跳过保存：比对对象（StrictMode 双跑 effect 时一次性标志会被吃掉，
	// 第二跑照常保存→广播→采纳→保存…形成无限 PUT 回环；对象比对两次都命中）
	const adoptedRef = useRef(null);
	// 自动保存（防抖）；卸载时冲刷最后 800ms 内的编辑（分享查看态不保存）
	useEffect(() => {
		if (shared) return;
		if (song === adoptedRef.current) return;
		dirtyRef.current = true; // 有未落盘的编辑
		clearTimeout(saveTimerRef.current);
		saveTimerRef.current = setTimeout(() => {
			saveTimerRef.current = null;
			const saved = persistNow();
			setCharts(loadCharts());
			setCurrentId(saved.id);
		}, 800);
		return () => clearTimeout(saveTimerRef.current);
	}, [song]);

	// 防抖窗口防丢：刷新 / 切后台 / 关页前立刻落盘（否则最后 0.8s 的编辑在重开后"被改回"）
	useEffect(() => {
		if (shared) return;
		const flush = () => {
			if (!dirtyRef.current || deletedByRemoteRef.current) return;
			clearTimeout(saveTimerRef.current);
			saveTimerRef.current = null;
			try { persistNow(); } catch (e) { /* 尽力而为 */ }
		};
		const onVis = () => { if (document.visibilityState === "hidden") flush(); };
		// 换路由（浏览器返回 / 顶栏切换 / 一键动图）时立刻落盘：hash 事件是同步的，
		// 赶在 React 重渲染、目标页读取 localStorage 之前把改动写下去（否则列表读到的是旧值）
		const onHash = () => flush();
		window.addEventListener("beforeunload", flush);
		window.addEventListener("pagehide", flush);
		window.addEventListener("hashchange", onHash);
		document.addEventListener("visibilitychange", onVis);
		return () => {
			window.removeEventListener("beforeunload", flush);
			window.removeEventListener("pagehide", flush);
			window.removeEventListener("hashchange", onHash);
			document.removeEventListener("visibilitychange", onVis);
		};
	}, []);

	useEffect(() => () => {
		if (shared) return; // 分享查看态：卸载不落盘
		try {
			if (deletedByRemoteRef.current) return; // 远端已删：卸载冲刷不得复活它
			// 有未落盘的编辑 → 必须存（哪怕磁盘版本号更大：那可能是本页自己上次保存留下的，
			// 内存里的 updatedAt 不会跟着刷新，拿它当"远端更新过"的判据会把这批编辑丢掉）
			if (dirtyRef.current) { persistNow(); return; }
			const stored = loadCharts().find(c => c.id === songRef.current.id);
			if (!stored) return; // 磁盘上已被删（别的标签页删的）：不复活
			if (stored.updatedAt >= (savedAtRef.current || 0)) return; // 磁盘已是最新/更新：不用再写一遍
			saveChart(songRef.current);
		} catch (e) { /* 存不了就算了 */ }
	}, []);

	// ============ 结构编辑 ============

	const patchMeasure = (mi, fn) => setSong(s => ({ ...s, measures: s.measures.map((m, i) => (i === mi ? fn(m) : m)) }));

	const unitOf = (mi, si, half) => {
		const slot = song.measures[mi]?.slots[si];
		if (!slot) return null;
		if (slot.split) return slot.split[half || 0] || null;
		return slot;
	};

	const patchUnit = (mi, si, half, patch) => {
		// 和弦修改不动拍上已画的指法图（用户拍板：图是画的人的，改和弦不重带不摘除；
		// 「最近同和弦」历史面板仍按当前和弦实时取，见 collectSameChordFigs 的 skip/调用点）
		patchMeasure(mi, m => {
			if (si < 0 || si >= m.slots.length) return m; // 光标越界（如刚缩拍号）不产生幽灵槽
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

	const currentUnit = unitOf(cursor.mi, cursor.si, cursor.half);
	const patchCurrentUnit = (patch) => patchUnit(cursor.mi, cursor.si, cursor.half, patch);

	// 弹层选完和弦即进入跟打态：后续 m/7/M、b/#、/低音 等键盘修饰能接上
	const patchUnitFromPanel = (patch) => {
		if (patch && patch.kind === "chord" && patch.chord) {
			typeRef.current = { t: Date.now(), mode: "degree", sub: null, lastKind: "mod" };
			rememberQuality(patch.chord);
		}
		patchCurrentUnit(patch);
	};

	// 转调选择器：UI 全部在 KeyPicker 组件里（全应用唯一实现，⚙设置的全局调也用它）。mi 为空用光标小节。
	// 转回原调 = 写入一个"等于原调的标记"来结束转调段（旧实现遇到同调就清标记，
	// 导致歌中途没法转回原调——"清除"和"标记原调"两个语义打架）；× 才是清除（跟随前段/回原调）。
	const keyStepper = (mi) => {
		const target = mi != null ? mi : cursor.mi;
		const m = song.measures[target] || {};
		// 生效调拼写：从全局调出发，前面所有转调标记一路带到本小节——
		// 选择器必须显示"此刻实际生效的调"。旧实现显示全局调：B 大调的歌转到 E 后，
		// 后面小节的选择器仍显示 1=B，用户点 B 被 UiSelect 判"值没变"直接忽略，永远转不回来。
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
			<KeyPicker letter={spell.letter} acc={spell.acc} minor={effMinor} marked={m.keyRoot != null}
				onChange={(letter, acc, minor) => patchMeasure(target, x => ({
					...x, keyRoot: keyPcOf(letter, acc), keyLetter: letter, keyAcc: acc, keyMinor: minor
				}))}
				onClear={() => patchMeasure(target, x => ({ ...x, keyRoot: null, keyLetter: undefined, keyAcc: undefined, keyMinor: undefined }))} />
		);
	};

	// 段落标记（应用内对话框，替代原生 prompt）
	const promptSection = (mi) => setDialog({
		type: "prompt",
		title: ts.sectionBtn,
		label: ts.sectionPrompt,
		value: song.measures[mi]?.section || "",
		onOk: (v) => patchMeasure(mi, x => ({ ...x, section: String(v ?? "").trim() || null })),
		onDelete: song.measures[mi]?.section ? () => patchMeasure(mi, x => ({ ...x, section: null })) : null,
	});

	// ============ Q 复制模式（拖选小节段：复制 / 插入 / 删除） ============
	// 选区：按下锚定 → 滑过扩展 → 松手定段；undo 缩短小节后按剩余长度钳制
	const selRange = (() => {
		if (!copyMode || sel.anchor == null) return null;
		const last = song.measures.length - 1;
		const a = Math.min(sel.anchor, sel.end ?? sel.anchor);
		const b = Math.max(sel.anchor, sel.end ?? sel.anchor);
		if (a > last) return null;
		return [a, Math.min(b, last)];
	})();
	const enterCopyMode = () => { setPopupOpen(false); setCellMenu(null); setCopyMode(true); setCopiedCount(0); dragRef.current = false; setSel({ anchor: null, end: null }); };
	const exitCopyMode = () => { setCopyMode(false); dragRef.current = false; setSel({ anchor: null, end: null }); };
	const beginSelDrag = (mi) => { dragRef.current = true; setSel({ anchor: mi, end: null }); };
	const extendSelDrag = (mi) => { if (dragRef.current) setSel(s => (s.anchor == null || s.end === mi) ? s : { ...s, end: mi }); };
	// 删除选区（全删时留一个空小节保底；Ctrl+Z 一步撤销）
	const deleteSelection = () => {
		if (selRange == null) return;
		const [a, b] = selRange;
		const n = b - a + 1;
		setSong(s => (n >= s.measures.length
			? { ...s, measures: [createMeasure(s.timeSig)] }
			: { ...s, measures: s.measures.filter((_, i) => i < a || i > b) }));
		setSel({ anchor: null, end: null });
		setCopiedCount(0);
		setCursor(c => ({ mi: Math.max(0, Math.min(c.mi, song.measures.length - 1 - n)), si: c.si, half: null }));
		showToast(fmt(ts.deletedToast, { n }));
	};
	const copySelection = () => {
		if (sel.anchor == null) return;
		const a = Math.min(sel.anchor, sel.end ?? sel.anchor), b = Math.max(sel.anchor, sel.end ?? sel.anchor);
		clipRef.current = { type: "measures", measures: JSON.parse(JSON.stringify(song.measures.slice(a, b + 1))) };
		setCopiedCount(b - a + 1);
		showToast(fmt(ts.copiedToast, { n: b - a + 1 }));
	};
	// 整段插入：复制的小节 splice 到光标小节之后（新 id；和弦剪贴板仍写入当前槽）
	const pasteClip = () => {
		const clip = clipRef.current;
		if (!clip) return;
		if (clip.type === "chord") { patchCurrentUnit({ kind: "chord", chord: JSON.parse(JSON.stringify(clip.chord)) }); return; }
		const src = clip.type === "measures" ? clip.measures : [{ ...createMeasure(song.timeSig), slots: clip.slots || [] }];
		const fresh = JSON.parse(JSON.stringify(src)).map(m => {
			const { unfold, ...rest } = m; // 粘贴件不带走展开态反复块的成员标记：冒充块成员会让「收起」认错范围
			return { ...rest, id: createMeasure(song.timeSig).id };
		});
		setSong(s => { const ms = s.measures.slice(); ms.splice(Math.max(0, cursor.mi) + 1, 0, ...fresh); return { ...s, measures: ms }; });
		if (copyMode) setSel({ anchor: null, end: null }); // 不退出模式：可连续粘贴；清选区防索引漂移
	};

	// ============ 键盘直接键入 ============
	// 度数模式：1-7 起手立即成和弦；900ms 内跟打 m/7/M/6/9/s/d/a 质量、b/# 变音、/低音
	// 音名模式：Shift+A-G 起手，跟打小写/数字补全（如 Am、G7、Bb），超时或落键提交
	const QUALITY_KEYS = { m: "m", 7: "7", M: "maj7", 6: "6", "9": "9", s: "sus4", d: "dim", a: "aug" };

	// 级数默认质量：同度数上次用的质量优先（qualityMemory），否则调内七和弦（默认 7 和弦而非 3 和弦）
	const defaultQualityFor = (degree, mi) => song.qualityMemory?.[String(degree)] ?? diatonicSeventh(degree, 0, keyAt(mi ?? cursor.mi));
	const rememberQuality = (chord, mi) => {
		if (!chord) return;
		const q = chord.quality || resolvedQuality(chord, keyAt(mi ?? cursor.mi));
		setSong(s => (s.qualityMemory?.[String(chord.degree)] === q ? s : { ...s, qualityMemory: { ...(s.qualityMemory || {}), [String(chord.degree)]: q } }));
	};
	const applyTyped = (chord) => {
		if (!chord) return;
		patchCurrentUnit({ kind: "chord", chord });
		rememberQuality(chord);
	};

	const onChordKey = (e) => {
		const now = Date.now();
		const st = typeRef.current;
		const inWindow = now - st.t < 900;
		const k = e.key;
		const touch = (extra = {}) => { typeRef.current = { ...typeRef.current, t: now, ...extra }; };

		// 音名缓冲进行中：吃掉字母/数字/升降/斜杠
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
			commitTyped(); // 其他键：先提交再走原逻辑
		}

		// Shift+大写字母起手：音名模式
		if (/^[A-G]$/.test(k)) {
			e.preventDefault();
			typeRef.current = { t: now, mode: "name", buf: k };
			setTypedHint(k);
			clearTimeout(typeTimerRef.current);
			typeTimerRef.current = setTimeout(() => commitTyped(), 900);
			return true;
		}

		const unit = unitOf(cursor.mi, cursor.si, cursor.half);
		const activeChord = inWindow && unit && unit.kind === "chord" ? unit.chord : null;

		// 低音模式：/ 后的数字
		if (activeChord && st.sub === "bass" && /^[1-7]$/.test(k)) {
			e.preventDefault();
			touch({ sub: null, lastKind: "mod" });
			setTypedHint("");
			applyTyped({ ...activeChord, bass: { degree: parseInt(k, 10), acc: 0 } });
			return true;
		}

		// 数字跟在质量字母后 → 质量数字（1 m 7 = 1m7）；否则为新度数起手
		if (activeChord && st.lastKind === "mod" && ["7", "6", "9"].includes(k)) {
			e.preventDefault();
			const q = activeChord.quality || "";
			const digitQ = k === "7" ? (q === "m" ? "m7" : "7")
				: k === "6" ? (q === "m" ? "m6" : "6")
					: "9";
			touch({ lastKind: "mod" });
			setTypedHint("");
			applyTyped({ ...activeChord, quality: digitQ });
			return true;
		}

		// 度数起手（立即成和弦，可继续跟打修饰）——默认带调内七和弦/上次记忆的质量
		if (/^[1-7]$/.test(k)) {
			e.preventDefault();
			touch({ mode: "degree", sub: null, lastKind: "start" });
			const degree = parseInt(k, 10);
			applyTyped({ degree, acc: 0, quality: defaultQualityFor(degree), bass: null });
			return true;
		}

		if (activeChord) {
			// 质量/变音/低音 跟打
			let next = null;
			if (QUALITY_KEYS[k]) {
				const q = QUALITY_KEYS[k];
				const nextQ = q === "sus4" ? sus4Quality(activeChord.quality || "") : q;
				next = { ...activeChord, quality: (activeChord.quality === q && q === "m") ? "" : nextQ };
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

	const setSlotChord = (degree) => {
		const existing = currentUnit && currentUnit.kind === "chord" ? currentUnit.chord : null;
		const chord = {
			degree,
			acc: existing && existing.degree === degree ? (existing.acc || 0) : 0,
			quality: existing && existing.degree === degree ? (existing.quality || "") : "",
			bass: null
		};
		patchCurrentUnit({ kind: "chord", chord });
		// 光标停留：面板随即展开该和弦，便于加质量/低音（前进用 →/Tab）
	};

	const addMeasure = (after = song.measures.length - 1) => setSong(s => {
		const measures = s.measures.slice();
		measures.splice(after + 1, 0, createMeasure(s.timeSig));
		return { ...s, measures };
	});

	// 新增一行：末行残缺时先补满，再整加一行完整空小节（8pu 的行概念）
	const addRow = () => setSong(s => {
		const measures = s.measures.slice();
		const per = autoPer;
		const pad = (per - (measures.length % per)) % per;
		for (let i = 0; i < pad + per; i++) measures.push(createMeasure(s.timeSig));
		return { ...s, measures };
	});

	// 插入一拍：光标处插入空拍并停在那里；从该拍起全曲的拍整体后移（跨小节流动），内容一个不丢。
	// si == 拍数 = 末尾追加（末小节加拍钮）：新拍落进自动新开的小节，终止线/反复线跟着真正的曲尾走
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
			setSong(s => insertBeatInSong(s, mi, at));
			setCursor({ mi, si: at, half: null });
		}
		showToast(ts.insertBeatToast);
	};

	// 删除一拍：插入一拍的逆操作——光标处的拍移除，后面的拍整体前移（跨小节流动），末尾补空拍
	const removeBeat = (mi = cursor.mi, si = cursor.si) => {
		const m = song.measures[mi];
		if (!m) return;
		const at = Math.max(0, Math.min(m.slots.length - 1, si));
		commitTyped();
		const next = deleteBeatInSong(songRef.current, mi, at);
		setSong(next);
		// 末小节可能被自动缩掉：光标钳回仍存在的小节
		setCursor({ mi: Math.min(mi, next.measures.length - 1), si: at, half: null });
		showToast(ts.delBeatToast);
	};

	const removeMeasure = (mi) => {
		if (song.measures.length <= 1) return;
		setSong(s => ({ ...s, measures: s.measures.filter((_, i) => i !== mi) }));
		// 删除后光标钳回仍存在的小节
		setCursor(c => {
			const mi2 = Math.max(0, Math.min(c.mi, song.measures.length - 2));
			const m = song.measures[mi2];
			return { mi: mi2, si: Math.min(c.si, (m?.slots.length || 1) - 1), half: null };
		});
	};

	const duplicateMeasure = (mi) => setSong(s => {
		const measures = s.measures.slice();
		const copy = JSON.parse(JSON.stringify(measures[mi]));
		copy.id = createMeasure(s.timeSig).id;
		measures.splice(mi + 1, 0, copy);
		return { ...s, measures };
	});

	// 反复段展开 / 收起（反复开始处的图标）：展开 = 按演奏顺序落成线性小节；收起 = 无损还原成反复记号
	const toggleRepeat = (mi) => {
		const tog = repToggle?.get(mi);
		if (!tog) return;
		if (tog.kind === "unfold") {
			const next = unfoldRepeat(song, mi);
			if (!next) return;
			const delta = next.measures.length - song.measures.length;
			setSong(next);
			if (delta && cursor.mi > tog.end) setCursor(c => ({ ...c, mi: c.mi + delta })); // 块后的小节整体后移
		} else {
			const res = foldRepeat(song, mi);
			if (!res) return;
			if (res.fail) { showToast(ts.foldFailTimes ?? "3 遍及以上的反复各遍内容不同，无法收起"); return; }
			const n = res.song.measures.length;
			setSong(res.song);
			// 块后的小节整体前移，再钳回新长度
			setCursor(c => {
				const m = Math.max(tog.head, Math.min(c.mi - (c.mi > tog.tail ? song.measures.length - n : 0), n - 1));
				return { mi: m, si: Math.min(c.si, (res.song.measures[m]?.slots.length || 1) - 1), half: null };
			});
		}
	};

	const toggleSplit = () => {
		const willSplit = !song.measures[cursor.mi]?.slots[cursor.si]?.split;
		patchMeasure(cursor.mi, m => {
			const slots = m.slots.slice();
			const slot = { ...slots[cursor.si] };
			if (slot.split) {
				// 合并：保留前半
				const first = slot.split[0];
				const rhythm = slot.rhythm;
				const merged = { ...first, rhythm };
				delete merged.split;
				slots[cursor.si] = merged;
			} else {
				slot.split = [{ ...slot }, { kind: "empty" }];
				slots[cursor.si] = slot;
			}
			return { ...m, slots };
		});
		// 拆分完光标直达新的空半拍；合并则回整拍
		setCursor(c => ({ ...c, half: willSplit ? 1 : null }));
	};

	const setTimeSig = (n, unit = song.timeSigUnit === 8 ? 8 : 4) => {
		// 缩拍会裁掉尾部槽——含和弦的先提示再丢（只看拍数；6/4↔6/8 只换单位不裁槽）
		if (n < song.timeSig) {
			let dropped = 0;
			song.measures.forEach(m => m.slots.slice(n).forEach(sl => {
				if (sl.kind === "chord" || (sl.split && sl.split.some(u => u.kind === "chord"))) dropped++;
			}));
			if (dropped > 0) showToast(fmt(ts.resizeDrop, { n: dropped }));
		}
		setSong(s => ({ ...s, timeSig: n, timeSigUnit: unit, measures: s.measures.map(m => resizeMeasure(m, n)) }));
		// 光标钳回合法槽位（防幽灵拍）
		setCursor(c => {
			const mi = Math.max(0, Math.min(c.mi, song.measures.length - 1));
			const si = Math.max(0, Math.min(c.si, n - 1));
			return { mi, si, half: song.measures[mi]?.slots[si]?.split ? c.half : null };
		});
	};

	// ============ 光标 ============

	const moveCursor = (dmi, dsi) => setCursor(c => {
		let mi = c.mi + dmi, si = c.si + dsi;
		if (mi < 0) mi = 0;
		if (mi > song.measures.length - 1) mi = song.measures.length - 1;
		if (si < 0) { if (mi > 0) { mi -= 1; si = song.measures[mi].slots.length - 1; } else si = 0; }
		if (si > song.measures[mi].slots.length - 1) {
			if (mi < song.measures.length - 1) { mi += 1; si = 0; }
			else si = song.measures[mi].slots.length - 1;
		}
		return { mi, si, half: null };
	});

	// ============ 键盘 ============

	useEffect(() => {
		const onKey = (e) => {
			// 指法图编辑弹窗打开时全部键位归它（Backspace/Ctrl+D 在那里有专属语义，
			// 走到这里会误删弹窗底下的拍/小节——表现为"按键被外部覆盖"）
			if (figTargetRef.current != null) return;
			if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT" || e.target.isContentEditable) return;
			if (dialog) { if (e.key === "Escape") { e.preventDefault(); setDialog(null); } return; }
			if (!editing) {
				return;
			}
			if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) {
				e.preventDefault();
				if (e.shiftKey) redo(); else undo();
				return;
			}
			// ESC：关拍子弹层/小节右键菜单并立刻熄灭拍子+小节高亮（须在光标门控之前——右键菜单可开在无光标态）
			if (e.key === "Escape" && !copyMode) {
				e.preventDefault();
				if (popupOpen || cellMenu || previewExportOpen) { setPopupOpen(false); setCellMenu(null); setPreviewExportOpen(false); setCursorOn(false); }
				return;
			}
			// Q = 复制模式开关，不受光标门控（点谱面空白熄灭光标后 q 失效的实测反馈）：
			// 进/出都是模式切换而非编辑键，无选中也应可用；复制模式内 q=退出
			if ((e.key === "q" || e.key === "Q") && !e.ctrlKey && !e.metaKey && !e.altKey) {
				e.preventDefault();
				if (copyMode) exitCopyMode(); else enterCopyMode();
				return;
			}
			// 无选中（光标熄灭）时编辑键位全部让路；复制模式键位自成体系（q/Esc/Ctrl+C/V/方向键）不需要光标；
			// Ctrl+Z 撤销/重做保持全局可用
			if (!cursorOnRef.current && !copyMode) return;
			if (copyMode) {
				// 模式内只认：Q/Esc 退出、拖选后的 ←/→ 微调、Ctrl+C 复制、Ctrl+V 插入、Backspace 删除、Ctrl+Z 撤销
				if (e.key === "q" || e.key === "Q" || e.key === "Escape") { e.preventDefault(); exitCopyMode(); return; }
				if ((e.ctrlKey || e.metaKey) && (e.key === "c" || e.key === "C")) { e.preventDefault(); copySelection(); return; }
				if ((e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V")) { e.preventDefault(); pasteClip(); return; }
				if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
				if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); deleteSelection(); return; }
				if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
					e.preventDefault();
					setSel(st => st.anchor == null
						? { anchor: cursor.mi, end: cursor.mi }
						: { ...st, end: Math.max(0, Math.min(song.measures.length - 1, (st.end ?? st.anchor) + (e.key === "ArrowRight" ? 1 : -1))) });
					return;
				}
				if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "Tab" || e.key === " " || e.key === "Enter" || /^[1-7]$/.test(e.key))) { e.preventDefault(); }
				return;
			}
			if ((e.key === "q" || e.key === "Q") && !e.ctrlKey && !e.metaKey && !e.altKey) {
				e.preventDefault();
				enterCopyMode();
				return;
			}
			if (e.key === "Escape") { e.preventDefault(); return; }
			if (popupOpen && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
				const k2 = e.key.toLowerCase();
				// 跟打进行中 b 优先当降号修饰（如 1 b = b1 / b7）；不跟打时才切弹层页签（8pu 的 C/B/R）
				const st1 = typeRef.current;
				const typingChord = Date.now() - st1.t < 900 && currentUnit?.kind === "chord" && !!currentUnit.chord;
				if (["c", "b", "r"].includes(k2) && !(k2 === "b" && typingChord)) {
					e.preventDefault();
					setCpTab({ c: "chord", b: "bass", r: "rhythm" }[k2]);
					return;
				}
			}
			if (onChordKey(e)) return;
			// ===== 8pu 官方键位（和弦谱）：Tab=下一个小节；Ctrl+←/→=上/下小节；Ctrl+Space=从头播放；Ctrl+C/V=复制/粘贴和弦或小节；Alt+A=段落标记 =====
			if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
				e.preventDefault(); commitTyped();
				setCursor(c => {
					const jump = e.shiftKey ? -1 : 1;
					const mi = Math.max(0, Math.min(song.measures.length - 1, c.mi + jump));
					return { mi, si: 0, half: null };
				});
				return;
			}
			if ((e.ctrlKey || e.metaKey) && e.key === "ArrowLeft") { e.preventDefault(); setCursor(c => ({ mi: Math.max(0, c.mi - 1), si: c.si, half: null })); return; }
			if ((e.ctrlKey || e.metaKey) && e.key === "ArrowRight") { e.preventDefault(); setCursor(c => ({ mi: Math.min(song.measures.length - 1, c.mi + 1), si: c.si, half: null })); return; }
			if ((e.ctrlKey || e.metaKey) && (e.key === "c" || e.key === "C")) {
				e.preventDefault();
				// 模式外：光标在和弦上 → 复制该和弦；否则复制光标所在小节（整节，含歌词/标色/小节线）
				const u = unitOf(cursor.mi, cursor.si, cursor.half);
				if (u && u.kind === "chord" && u.chord) clipRef.current = { type: "chord", chord: u.chord };
				else if (song.measures[cursor.mi]) {
					clipRef.current = { type: "measures", measures: [JSON.parse(JSON.stringify(song.measures[cursor.mi]))] };
					showToast(fmt(ts.copiedToast, { n: 1 }));
				}
				return;
			}
			if ((e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V")) {
				e.preventDefault();
				pasteClip();
				return;
			}
			if (e.altKey && (e.key === "a" || e.key === "A")) {
				e.preventDefault();
				promptSection(cursor.mi);
				return;
			}
			if (e.key === "Insert" || (e.key === "Enter" && e.shiftKey)) {
				// 插入一拍：与 Enter（拆分当前拍）成对；Shift+Enter 是给没有 Insert 键的笔记本用的
				e.preventDefault();
				insertBeat(cursor.mi, cursor.si);
				return;
			}
			if (e.key === "Enter") { e.preventDefault(); commitTyped(); toggleSplit(); return; }
			switch (e.key) {
				case "ArrowLeft": e.preventDefault();
					if (cursor.half === 1) setCursor({ ...cursor, half: 0 });
					else moveCursor(0, -1);
					break;
				case "ArrowRight": e.preventDefault(); {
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
					if (h && h !== null && !(h.mi === cursor.mi && h.si === cursor.si && h.half == null)) {
						// 悬停清除：光标原地不动，直接清悬停的那个拍（整拍，含拆分）
						const target = h;
						patchMeasure(target.mi, m => {
							if (target.si < 0 || target.si >= m.slots.length) return m;
							const slots = m.slots.slice();
							slots[target.si] = { kind: "empty" };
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

	// ============ 导入导出 / 动图 ============

	// 落盘：直接走浏览器下载（进系统下载目录），不弹目录选择
	const downloadText = async (text, name, mime) => {
		const blob = new Blob([text], { type: mime });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = name;
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 5000);
	};

	// 工程文件（.fbchart）：无损、体积约 MusicXML 的 1/18 —— 主导出通道
	const doExportChart = async () => {
		await downloadText(packChart(song), `${song.name || "chord-chart"}.fbchart`, "text/plain;charset=utf-8");
		showToast(ts.exportedPack);
	};

	// 导出图片（高清 PNG 长图）/ PDF（A4 横向多页，整行分页不裁行）——白底谱面专用排版，含和弦图/反复/结尾/歌词/标色
	// 每行小节数取曲谱自身 rowsPerLine（不随当前浏览器窗口宽窄漂移），手动换行仍生效
	const exportRowsPerLine = () => Math.max(2, Math.min(6, song.rowsPerLine || 4));
	const doExportPng = async () => {
		if (exportingFormat) return;
		setExportingFormat("png");
		try {
			await exportChartPng(song, { display: editing ? "degree" : previewDisplay, figOpts, per: exportRowsPerLine(), showLyrics: lyricsOn });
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
			const r = await exportChartPdf(song, { display: editing ? "degree" : previewDisplay, figOpts, per: exportRowsPerLine(), showLyrics: lyricsOn });
			showToast(fmt(ts.exportedPdf ?? "已导出 PDF（共 {n} 页）", { n: r?.pageCount || 1 }));
		} catch (e) {
			showToast(fmt(ts.exportFail ?? "导出失败：{msg}", { msg: e?.message || String(e) }));
		} finally {
			setExportingFormat(null);
			setPreviewExportOpen(false);
		}
	};

	// MusicXML：给 MuseScore 这类通用记谱软件用的交换格式，
	// 记谱形式/等音/每行小节数/动图色系/标色/休止延音/节奏型/配图 它装不下，会丢——导出后提示用户
	const doExportXml = async () => {
		await downloadText(exportMusicXml(song, keyAtFn), `${song.name || "chord-chart"}.musicxml`, "application/xml;charset=utf-8");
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

	// 分享链接：生成后尽量复制到剪贴板，同时弹框展示（局域网 http 下剪贴板 API 常不可用，留手动复制的路）。
	// 短链弹框带「实时跟进」开关：开启后链接内容跟随云端最新版本，对方打开就在看直播；
	// 同一谱子复用同一条链接，开关只是改这条链接的模式，URL 永远不变。
	const shareLink = async () => {
		try {
			const { url, kind, live } = await createShareLink(song);
			let copied = false;
			try { await navigator.clipboard.writeText(url); copied = true; } catch (e) { /* 非安全上下文 */ }
			setDialog({
				type: "share",
				title: ts.shareLinkTitle,
				url, short: kind === "short", live,
				onToggleLive: async (on) => {
					try {
						const r = await createShareLink(song, { live: on }); // 同谱同 id：服务端只切模式
						if (r.kind !== "short") { showToast(ts.shareLiveNeedLogin); return; }
						setDialog(cur => (cur && cur.type === "share" ? { ...cur, live: on } : cur));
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

	// 分享查看态 →「保存到我的曲库」：随包的动图先落回本机，谱子入库后跳到自己的编辑页
	const adoptShared = () => {
		(sharedClips || []).forEach(c => { try { saveClip(c); } catch (e) { /* 忽略 */ } });
		const saved = saveChart(song);
		showToast(fmt(ts.sharedSaved, { n: saved.name || "" }));
		window.location.hash = '#/chords?id=' + saved.id;
	};

	// 换上一首导入的谱子
	const adoptImported = (imported) => {
		clearHistory();
		setSong(imported);
		setTransposeRoot(null);
		setCursor({ mi: 0, si: 0, half: null });
		const saved = saveChart(imported);
		setCharts(loadCharts());
		setCurrentId(saved.id);
		if (window.location.hash !== '#/chords?id=' + saved.id) {
			window.location.hash = '#/chords?id=' + saved.id; // 深链直达这首
		}
	};

	// 工程文件载入：谱里带的 id 若已存在，让用户决定覆盖还是另存（不静默改掉现有曲目）
	// clips = 文件里内嵌的动图（含帧数据）：先落回本机，谱里的 clip 引用才能解析
	const handlePackImport = (imported, clips) => {
		const restoreClips = () => (clips || []).forEach(c => saveClip(c));
		const clash = charts.find(c => c.id === imported.id);
		if (!clash) { restoreClips(); adoptImported(imported); showToast(ts.importedPack); return; }
		setDialog({
			type: "choose",
			title: ts.importConflict,
			text: fmt(ts.importConflictText, { n: clash.name || imported.name }),
			options: [
				{ label: ts.overwrite, danger: true, onPick: () => { restoreClips(); saveChart({ ...imported, id: clash.id }); adoptImported({ ...imported, id: clash.id }); showToast(ts.overwrote); } },
				{ label: ts.importAsNew, onPick: () => { restoreClips(); adoptImported(imported); showToast(ts.importedPack); } }
			]
		});
	};

	// 一个入口吃两种格式：本应用工程文件 / MusicXML（按内容自动分流）
	const doImportFile = (e) => {
		const file = e.target.files && e.target.files[0];
		e.target.value = "";
		if (!file) return;
		const reader = new FileReader();
		reader.onload = () => {
			const text = String(reader.result);
			try {
				if (isChartPack(text)) { const { song: packed, clips } = unpackChartBundle(text); handlePackImport(packed, clips); return; }
				const imported = importMusicXml(text, file.name.replace(/\.musicxml$|\.xml$/i, ""));
				if (!imported) {
					setDialog({ type: "alert", title: ts.importTitle, text: ts.importFail });
					return;
				}
				adoptImported(imported);
				setDialog({ type: "alert", title: ts.importTitle, text: ts.importXmlWarn });
			} catch (err) {
				console.error(err);
				setDialog({ type: "alert", title: ts.importTitle, text: ts.importFailShort + "：" + err.message });
			}
		};
		reader.readAsText(file);
	};

	// 从分享码导入
	const promptImportCode = () => setDialog({
		type: "prompt", multiline: true,
		title: ts.importCode,
		label: ts.importCodePh,
		value: "",
		onOk: (v) => {
			const code = String(v || "").trim();
			if (!code) return;
			try { const { song: packed, clips } = unpackChartBundle(code); handlePackImport(packed, clips); }
			catch (err) { setDialog({ type: "alert", title: ts.importCode, text: err.message }); }
		}
	});

	// ============ 曲目管理（曲目面板 + 菜单共用） ============

	const switchTo = (next) => {
		clearHistory();
		setSong(next);
		setCurrentId(next.id);
		setTransposeRoot(null);
		setCursor({ mi: 0, si: 0, half: null });
	};

	// 回曲目列表页：先冲刷防抖中的保存，列表那边看到的就是最新内容
	const goSongList = () => {
		clearTimeout(saveTimerRef.current);
		saveTimerRef.current = null;
		persistNow();
		window.location.hash = '#/chords';
	};

	// 段落跳转（右上角悬浮钮）：全曲段落标记一览，点击滚到对应行
	const sections = song.measures.map((m, mi) => ({ mi, name: m.section })).filter(s => s.name);
	const jumpToSection = (mi) => {
		const el = document.querySelectorAll(".cc-cell")[mi];
		if (!el) return;
		setCursor(c => ({ ...c, mi, half: null }));
		const y = el.getBoundingClientRect().top + window.scrollY - 70; // 让过钉顶的工具行
		window.scrollTo({ top: Math.max(0, y) });
	};
	// 悬浮钮开合：移入即开、移出 280ms 后才关——光标穿过按钮与菜单之间的空隙不会闪没
	const [navOpen, setNavOpen] = useState(false);
	const navTimerRef = useRef(null);
	const navOpenNow = () => { clearTimeout(navTimerRef.current); setNavOpen(true); };
	const navCloseSoon = () => { clearTimeout(navTimerRef.current); navTimerRef.current = setTimeout(() => setNavOpen(false), 280); };

	const newSong = () => {
		const base = ts.newSong;
		const used = charts.filter(c => (c.name || "").startsWith(base)).length;
		const sn = createSong(used ? `${base} ${used + 1}` : base);
		saveChart(sn);
		window.location.hash = '#/chords?id=' + sn.id; // 进新歌的编辑页
	};

	const duplicateChart = (id) => {
		const src = charts.find(c => c.id === id);
		if (!src) return;
		const copy = { ...JSON.parse(JSON.stringify(src)), id: undefined };
		const sn = createSong(`${src.name || ts.untitled} ${ts.copySuffix}`);
		const saved = saveChart({ ...copy, id: sn.id, createdAt: Date.now() });
		setCharts(loadCharts());
		showToast(fmt(ts.duplicated, { n: saved.name }));
	};

	const renameChart = (id, name) => {
		const src = charts.find(c => c.id === id);
		if (!src) return;
		const saved = saveChart({ ...src, name });
		setCharts(loadCharts());
		if (saved.id === currentId) setSong(s => ({ ...s, name }));
	};

	// 删除任意曲目（当前正在编辑的那首删掉后，落到剩下的第一首）
	const removeChartById = (id, skipConfirm) => {
		const target = charts.find(c => c.id === id);
		if (!target) return;
		const doDelete = () => {
			clearHistory();
			deleteChart(id);
			const rest = loadCharts();
			setCharts(rest);
			if (id === currentId) { window.location.hash = '#/chords'; return; } // 删的就是这首 → 回列表
			setCharts(loadCharts());
			showToast(fmt(ts.deleted, { n: target.name || "" }));
		};
		if (skipConfirm) { doDelete(); return; }
		setDialog({
			type: "confirm",
			title: ts.delSong,
			text: fmt(ts.delConfirmOne, { n: target.name || "" }),
			onOk: doDelete
		});
	};

	// 导出指定曲目（不切歌也能导出）
	const exportChartById = async (id) => {
		const target = charts.find(c => c.id === id);
		if (!target) return;
		await downloadText(packChart(target), `${target.name || "chord-chart"}.fbchart`, "text/plain;charset=utf-8");
		showToast(fmt(ts.exportedOne, { n: target.name || "" }));
	};

	const makeClip = () => {
		const built = buildSongClip(song, keyAtFn);
		if (!built) {
			setDialog({ type: "alert", title: ts.makeClip, text: ts.noChords });
			return;
		}
		saveClip(built.clip);
		window.location.hash = `#/dynamic?c=${built.clip.id}`;
	};

	// 面板动作路由（作用于当前槽/半拍）
	const canSplitCurrent = !!song.measures[cursor.mi]?.slots[cursor.si];
	const onPanelSetKind = (kind) => patchCurrentUnit({ kind, chord: undefined, split: undefined });

	// 常用和弦（8pu 式）：按本谱出现频率 top6；空歌给调内默认进行
	// 配图体系：一个和弦（拍格实例）一张指法图——unit.image；复制/复制小节随槽位一起带走
	// 空指法图自动带入：在当前小节之前找"实际音高 + 质量"都相同的和弦（按 resolved pc 匹配，
	// 转调段自动隔离——B 段的 4maj7 不会带入 D 段的 4maj7），取最近的一个指法图。
	// 相同和弦的按法往往相似，画过一次后面直接改，提效。
	const prevSameChordFig = (mi, si, half, chord) => {
		// 取当前位置之前最近的指法图：优先同和弦（同和弦按法往往相似，画过一次直接改）；
		// 没有同和弦（或拍上根本没和弦）就取最近的一张——拍上无和弦也允许建图，默认带入上一张再改。
		// 同和弦优先受转调段隔离（B 段不带入 D 段）；"最近"兜底不受限。
		const rootPc = chord && chord.degree != null ? degreePc(chord.degree, chord.acc || 0, keyAt(mi)) : null;
		const q = chord?.quality || "";
		const curPos = si * 2 + (half ?? 0);
		let found = null, nearest = null;
		for (let m = 0; m <= mi; m++) {
			const mm = song.measures[m];
			if (!mm) continue;
			const slots = mm.slots || [];
			for (let s = 0; s < slots.length; s++) {
				if (m === mi && s * 2 >= curPos) break; // 到达当前位置：后面的不算"前面"
				const sl = slots[s];
				const units = sl.split ? sl.split : [sl];
				for (let h = 0; h < units.length; h++) {
					const u = units[h];
					if (!u.fig || !Object.keys(u.fig).length) continue;
					nearest = u.fig; // 一直取到当前位置前最后一张
					if (rootPc != null && u.kind === "chord" && u.chord) {
						const uRoot = degreePc(u.chord.degree, u.chord.acc || 0, keyAt(m));
						if (uRoot === rootPc && (u.chord.quality || "") === q) found = u.fig;
					}
				}
			}
		}
		return found || nearest;
	};

	const unitAt = (mi, si, half) => {
		const slot = song.measures[mi]?.slots[si];
		if (!slot) return null;
		return slot.split ? (slot.split[half || 0] || null) : slot;
	};
	// 弹窗编辑该拍的指法小图(裁剪版普通编辑器:点音亮灭/连线/品数滑块,无色板钢琴)
	const [figTarget, setFigTarget] = useState(null); // { mi, si, half }
	const figTargetRef = useRef(null);
	figTargetRef.current = figTarget; // 键盘守卫在 effect 里读（声明位置靠后，回调执行时已初始化）
	const cursorOnRef = useRef(false);
	cursorOnRef.current = cursorOn; // 键盘 effect 里读，避免重绑
	const editFig = (mi, si, half) => {
		setPopupOpen(false);
		setFigTarget({ mi, si, half });
	};
	// 单击拍格（既有交互）：编辑态就地弹和弦面板；预览/分享/复制模式一律让路（预览保持只读，阅读不打扰）
	const tapChord = (mi, si, half) => (e) => {
		if (!editing || copyMode) return;
		e.stopPropagation();
		setCursor({ mi, si, half });
		setCursorOn(true);
		setPopupOpen(true);
	};
	// 双击拍格/和弦名 = 直开指法图编辑弹窗（与弹层里点「指法图」按钮同理，空图自动带入最近同和弦）；
	// 面板定位永不遮当前拍（见 place 侧边策略），第二击落点始终可见可点；预览/分享只读、复制模式让位拖选
	const dblFigEditor = (mi, si, half) => (e) => {
		if (!editing || copyMode) return;
		e.stopPropagation();
		editFig(mi, si, half);
	};


	// ============ 渲染（8pu 式格子谱） ============

	// 拍上无和弦时的度数基准：最近的前一个和弦——空拍/休止/延音上的指法图默认来自上一张，
	// 它的"和弦内度数"也按那张图的和弦算，数字才不会凭空消失
	const nearestPrevChord = (mi, si, half) => {
		for (let m = mi; m >= 0; m--) {
			const slots = song.measures[m]?.slots || [];
			const sStart = Math.min(slots.length - 1, m === mi ? si : slots.length - 1);
			for (let s = sStart; s >= 0; s--) {
				const sl = slots[s];
				const units = sl.split ? sl.split : [sl];
				const hStart = Math.min(units.length - 1, m === mi && s === si ? (half ?? 0) : units.length - 1);
				for (let h = hStart; h >= 0; h--) {
					const u = units[h];
					if (u && u.kind === "chord" && u.chord) return u.chord;
				}
			}
		}
		return null;
	};
	const figChordOf = (u, mi, si, half) => u.chord || nearestPrevChord(mi, si, half);

	// 拍格内容（和弦竖排记号 / 休止 / 延音 / 空）——编辑恒数字级数，预览按三态选择
	const scoreDisplay = editing ? "degree" : previewDisplay;
	const beatContent = (u, compact, mi, si, half) => {
		if (u.kind === "chord" && u.chord) {
			// 8pu 式单行内联：1M / 6m / 4M7 / 57 / 5M/7;手画指法小图(黑点格)放在记号上方
			return (
				<>
					{/* hover 模式：图挂在拍上（CSS 默认隐藏，悬停浮动显示）；内嵌模式：图在独立图行 */}
					{u.fig && figOpts.mode === "hover" ? <FigView data={u.fig} chord={figChordOf(u, mi, si, half)} viewKey={keyAt(mi)} opts={{ ...figOpts, compact, size: compact ? 56 : figOpts.size }}
						onClick={e => { e.stopPropagation(); if (editing) editFig(mi, si, half); }} /> : null}
					<ChordSign chord={u.chord} display={scoreDisplay} viewKey={keyAt(mi)} compact={compact} />
				</>
			);
		}
		if (u.kind === "rest") return (
			<>
				{/* 休止拍也可配指法图（同延音拍） */}
				{u.fig && figOpts.mode === "hover" ? <FigView data={u.fig} chord={figChordOf(u, mi, si, half)} viewKey={keyAt(mi)} opts={{ ...figOpts, compact, size: compact ? 56 : figOpts.size }}
					onDoubleClick={e => { e.stopPropagation(); if (editing) editFig(mi, si, half); }} /> : null}
				<span className="cc-glyph rest">0</span>
			</>
		);
		if (u.kind === "hold") return (
			<>
				{/* 延音拍也可配指法图（同 chord 拍：图上记号下） */}
				{u.fig && figOpts.mode === "hover" ? <FigView data={u.fig} chord={figChordOf(u, mi, si, half)} viewKey={keyAt(mi)} opts={{ ...figOpts, compact, size: compact ? 56 : figOpts.size }}
					onDoubleClick={e => { e.stopPropagation(); if (editing) editFig(mi, si, half); }} /> : null}
				<span className="cc-glyph hold">—</span>
			</>
		);
		// 空拍（无和弦）：也允许挂指法图（默认带入上一张，见 prevSameChordFig），挂了就显示图；
		// 纯空拍仍留白（8pu 同款）：任何占位符都会破坏拍格对齐
		if (u.fig && figOpts.mode === "hover") return (
			<FigView data={u.fig} chord={figChordOf(u, mi, si, half)} viewKey={keyAt(mi)} opts={{ ...figOpts, compact, size: compact ? 56 : figOpts.size }}
				onDoubleClick={e => { e.stopPropagation(); if (editing) editFig(mi, si, half); }} />
		);
		return null;
	};

	const slotView = (mi, si) => {
		const slot = song.measures[mi].slots[si];
		const units = slot.split ? slot.split : [slot];
		// 光标高亮只在编辑态出现：预览是拿出来给人看的，不该带编辑光标
		const isCur = editing && cursorOn && cursor.mi === mi && cursor.si === si;
		return (
			<div
				key={si}
				className={`cc-beat ${isCur ? "cur" : ""}`}
				data-mi={mi}
				data-si={si}
				onMouseEnter={() => { hoverBeatRef.current = { mi, si, half: null }; }}
				onMouseLeave={() => { const h = hoverBeatRef.current; if (h && h.mi === mi && h.si === si) hoverBeatRef.current = null; }}
				onClick={tapChord(mi, si, null)}
				onDoubleClick={dblFigEditor(mi, si, null)}
			>
				{slot.split ? <span className="cc-beat-splitmark" title={ts.splitTip}>╱</span> : null}
				{editing && isCur && !slot.split && slot.kind === "chord" ? (
					<button className="cc-add-beat-btn" title={ts.splitHint} onClick={e => { e.stopPropagation(); toggleSplit(); }}>＋</button>
				) : null}
				<div className={`cc-beat-units ${slot.split ? "halved" : ""}`}>
					{units.map((u, h) => {
						const active = isCur && slot.split && cursor.half === h;
						return (
							<div key={h}
								className={`cc-beat-unit ${active ? "cur" : ""}`}
								onClick={tapChord(mi, si, slot.split ? h : null)}
								onDoubleClick={dblFigEditor(mi, si, slot.split ? h : null)}
							>
								{beatContent(u, !!slot.split, mi, si, slot.split ? h : null)}
								{u.rhythm ? <span className="cc-rhythm-mark">{u.rhythm === "ballad" ? "∼" : u.rhythm === "block" ? "▮" : u.rhythm === "waltz" ? "③" : ""}</span> : null}
							</div>
						);
					})}
				</div>
			</div>
		);
	};

	// ===== 简略模式：两拍并一格的配对逻辑 =====
	// 每拍取"该显示的那一个单元"：本身就是反拍(split)的只留前半；空的不要。
	// 两拍都有和弦 → 并成一对反拍（左右两半）；否则只展示第一个有内容的。
	// withFigs=图行口径：空拍也可能配了指法图（图在图行渲染，拍格本身无内容）——
	//   这时空拍必须保留，否则该图在简略模式下整个消失、跨小节拉宽还会把下一小节
	//   有图的组误判成无图而越界压过去（257dd45 后实测踩雷）；且不裁 slice(0,1)，
	//   成对两拍各带图时两只图都要（拍格行不受影响，仍按原口径取"该显示的那一个"）。
	const compactPairUnits = (mi, siA, siB, withFigs = false) => {
		const slots = song.measures[mi].slots;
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
	};

	const compactPairView = (mi, siA, siB) => {
		const units = compactPairUnits(mi, siA, siB);
		const pair = siB != null ? [siA, siB] : [siA];
		const isCur = editing && cursorOn && cursor.mi === mi && pair.includes(cursor.si);
		const first = units[0] || { si: siA, half: null };
		return (
			<div
				key={siA}
				className={`cc-beat cc-beat-pair ${units.length > 1 ? "paired" : ""} ${isCur ? "cur" : ""}`}
				data-mi={mi}
				data-si={siA}
				onMouseEnter={() => { hoverBeatRef.current = { mi, si: siA, half: null }; }}
				onMouseLeave={() => { const h = hoverBeatRef.current; if (h && h.mi === mi && h.si === siA) hoverBeatRef.current = null; }}
				onClick={tapChord(mi, first.si, first.half)}
				onDoubleClick={dblFigEditor(mi, first.si, first.half)}
			>
				{units.length > 1 ? <span className="cc-beat-splitmark" title={ts.splitTip}>╱</span> : null}
				<div className={`cc-beat-units ${units.length > 1 ? "halved" : ""}`}>
					{units.map(({ u, si, half }, i) => (
						<div key={i} className={`cc-beat-unit ${isCur && cursor.si === si && (half == null || cursor.half === half) ? "cur" : ""}`}
							onClick={tapChord(mi, si, half)}
							onDoubleClick={dblFigEditor(mi, si, half)}>
							{beatContent(u, units.length > 1, mi, si, half)}
							{u.rhythm ? <span className="cc-rhythm-mark">{u.rhythm === "ballad" ? "∼" : u.rhythm === "block" ? "▮" : u.rhythm === "waltz" ? "③" : ""}</span> : null}
						</div>
					))}
				</div>
			</div>
		);
	};

	const cellView = (m, mi, rowHasFig, figsTags) => {
		const inSel = selRange != null && mi >= selRange[0] && mi <= selRange[1];
		// 展开态反复块：每一遍的第一小节标遍号（1. / 2. …）——收起时编号挂在结尾括线上，展开后挪到各遍开头
		const prevU = song.measures[mi - 1]?.unfold;
		const passNo = m.unfold && (!prevU || prevU.id !== m.unfold.id || uPasses[mi - 1] !== uPasses[mi]) ? uPasses[mi] : 0;
		// 反复结束紧跟反复开始（同一条小节线，且两格同在一行）：并成标准 :||:，而不是两套符号并排
		// 同在一行 = mi+1 不是行首（行首集合含每行小节数的整倍点 + 手动换行标记的小节）
		const repeatJoint = m.endBar === "repeatEnd" && !!song.measures[mi + 1]?.repeatStart && !rowStartSet.has(mi + 1);
		return (
			<div key={m.id} className={`cc-cell end-${m.endBar} ${m.repeatStart ? "rep-start" : ""} ${repeatJoint ? "repeat-joint" : ""} ${editing && cursorOn && cursor.mi === mi ? "cur" : ""} ${inSel ? "sel" : ""} ${selRange != null && mi === selRange[0] ? "sel-first" : ""} ${selRange != null && mi === selRange[1] ? "sel-last" : ""}`}
				style={!copyMode && m.tint && TINTS[m.tint] ? { background: TINTS[m.tint] } : undefined}
				onMouseDown={e => { if (copyMode) { e.preventDefault(); beginSelDrag(mi); } }}
				onMouseOver={() => { if (copyMode) extendSelDrag(mi); }}
				onContextMenu={e => {
					// 右键小节 = 打开小节设置（替代原来那个悬浮 ⋯ 小按钮）；菜单内右键不劫持
					if (!editing || copyMode) return;
					if (e.target.closest(".cc-mmenu")) return;
					// 右键与左键同规矩：菜单触发只认拍框——图行/角标带/歌词/小节空白右键不弹本菜单
					//（含小节颜色等整格操作）；也不拦浏览器原生菜单
					if (!e.target.closest(".cc-beat")) return;
					e.preventDefault();
					const firstEmpty = m.slots.findIndex(sl => (sl.split ? sl.split.every(u => u.kind !== "chord") : sl.kind !== "chord"));
					setCursor({ mi, si: cursor.mi === mi ? Math.min(cursor.si, m.slots.length - 1) : (firstEmpty === -1 ? 0 : firstEmpty), half: null });
					setPopupOpen(false);
					setCellMenu(cm => (cm && cm.mi === mi ? null : { mi, x: e.clientX, y: e.clientY }));
				}}
				onClick={e => {
				if (copyMode || !editing) return;
				// 图行(含占位带)/角标带不算小节空白：内嵌模式下它们是拍框上方一大片，点到不该当"点了这小节"开菜单——菜单只认拍框
				if (e.target.closest(".cc-beat, .cc-cell-lyrics, .cc-mmenu, .cc-cell-figs, .cc-cell-tags")) return;
					const firstEmpty = m.slots.findIndex(sl => (sl.split ? sl.split.every(u => u.kind !== "chord") : sl.kind !== "chord"));
					const si = firstEmpty === -1 ? 0 : firstEmpty;
					setCursor({ mi, si, half: null });
					setPopupOpen(true);
				}}>
				{m.repeatStart ? <span className="cc-bardots start" /> : null}
				{m.endBar === "repeatEnd" ? <span className="cc-bardots end" /> : null}
				{m.endBar === "repeatEnd" && m.repeatTimes > 1 ? (
					<span className="cc-repeat-times" title={fmt(ts.repeatTimesBadge, { n: m.repeatTimes })}>×{m.repeatTimes}</span>
				) : null}
				{/* 内嵌模式的独立图行：小节各拍的指法小图横排（拍格上方，拍格自身不受图影响，记号永远同线） */}
				{figOpts.mode === "inline" ? (() => {
					// 图行是与拍格同轨的 grid（列数=槽位数、列距=拍距），每个图显式落在自己拍的列上。
					// 跨拍拉宽：图右边相邻的槽位没图（空拍/休止/无图延音）时，图 span 跨过去撑满"自己+右侧空槽"整段宽——
					// 只加宽不加高（svg 按实测段宽重算几何，弦/品格距拉开、点径字号不变，更清晰）；被跨的空槽不渲染。
					// 简略模式下还可跨到下一小节开头连续无图的组（见下方 extra）；双图档（简略模式两拍并一格各有图）两图挤一格，不参与拉宽
					const groups = compactView
						? Array.from({ length: Math.ceil(m.slots.length / 2) }, (_, k) => ({ key: k * 2, units: compactPairUnits(mi, k * 2, k * 2 + 1 < m.slots.length ? k * 2 + 1 : null, true) }))
						: m.slots.map((sl, si) => ({ key: si, units: (sl.split || [sl]).map((u, h) => ({ u, si, half: sl.split ? h : null })) }));
					const flags = groups.map(g => g.units.some(({ u }) => figVisible(u)));
					const figIdxs = flags.map((f, i) => (f ? i : -1)).filter(i => i >= 0);
					const beatW = figMetrics ? figMetrics.byN[groups.length] : null;
					return (
						<div className={`cc-cell-figs${rowHasFig ? " pad" : ""}`} style={{ "--cc-fig-n": groups.length }}>
							{figIdxs.map((gi, fi) => {
								const { key, units } = groups[gi];
								const paired = units.length > 1;
								// 占位 = 与左右相邻有图组的等分中点之间的段（空拍就近并入最近的有图组）——
								// 中点分配保证相邻两图的占位永不重叠；图在合并占位居中，空隙即给图放大用
								const prev = fi > 0 ? figIdxs[fi - 1] : null;
								const next = fi < figIdxs.length - 1 ? figIdxs[fi + 1] : null;
								// 空拍均分给相邻两图（平局给左图）：与左图之间的空拍各取一半作自己的左边界，
								// 与右图之间的空拍同理作右边界——两图占位零重叠且宽度均衡
								const L = prev == null ? 0 : prev + 1 + Math.ceil((gi - prev - 1) / 2);
								let R = next == null ? groups.length : gi + 1 + Math.ceil((next - gi - 1) / 2);
								// 跨小节(向右)：图已占至本小节末尾、下一小节(同行)开头连续几组没图 → 溢出本格继续占——
								// 被跨区域是下一小节的空图行；双图档不拉；行尾不跨(下一小节在下一行)。
								// 同行判定用 figMetrics 实测的 DOM 分行(sameLineSig),不用 floor(mi/autoPer) 索引推算
								// ⚠必须下一小节整行无图才跨：下一小节只要有图，首图槽位恒从第 1 列起画
								// （独图整行居中，多图首图也占至组间中点），跨进任何有图小节都会压上它的图
								let extra = 0, nextBeatW = null;
								if (!paired && beatW && figMetrics
									&& R >= groups.length
									&& figMetrics.sameLineSig?.[mi] === "1") {
									const nm = song.measures[mi + 1];
									const nN = Math.ceil(nm.slots.length / 2);
									const nFlags = Array.from({ length: nN }, (_, k) => {
										const us = compactPairUnits(mi + 1, k * 2, k * 2 + 1 < nm.slots.length ? k * 2 + 1 : null, true);
										return us.some(({ u }) => figVisible(u));
									});
									if (!nFlags.some(Boolean)) while (extra < nN && !nFlags[extra]) extra++;
									nextBeatW = extra ? figMetrics.byN[nN] : null;
								}
								const crossW = extra > 0 && nextBeatW ? figMetrics.mgap + extra * nextBeatW + (extra - 1) * figMetrics.gap : 0;
								// 几何恒为原始设计尺寸（占位段宽 × 144 高），纵横比与原版完全一致；
								// 整体缩小由 --cc-fig-h 统一缩放（104 = 原 144 的 72%），比例严格不变
								const span = R - L + extra;
								const boxW = !paired && beatW && span > 1
									? (R - L) * beatW + (R - L - 1) * figMetrics.gap + crossW : undefined;
								return (
									<div className={`cc-cell-figslot${paired ? " paired" : ""}`} key={key}
										data-span={span > 1 ? span : undefined} data-cross={extra > 0 ? "" : undefined}
										style={{ gridColumn: `${L + 1} / span ${span}`, ...(extra > 0 ? { "--cc-cross-w": `${Math.round(boxW)}px` } : null) }}>
										{units.map(({ u, si, half }, i) => (figVisible(u) ? (
											<FigView key={i} data={u.fig} chord={figChordOf(u, mi, si, half)} viewKey={keyAt(mi)}
												opts={{ ...figOpts, compact: paired, size: paired ? 44 : 64, boxW, boxH: boxW ? figMetrics.figH : undefined }}
												onClick={e => { e.stopPropagation(); if (editing) editFig(mi, si, half); }} />
										) : null))}
									</div>
								);
							})}
						</div>
					);
				})() : null}
				{/* 小节级角标（8pu 式，一律在本小节开头）：结尾 / 段落标记 / 转调。
				    有图行时（figsTags）角标放文档流里、落在图行与拍格之间——不再是绝对定位悬在格顶
				    （与拍格/反复线重叠实测踩雷）；整行每格都渲染这条带（空也占位），拍格横向对齐不破 */}
				{(figsTags || m.house || m.section || m.keyRoot != null || repToggle?.has(mi)) ? (
					<div className={`cc-cell-tags${figsTags ? " in-flow" : ""}`}>
						{/* 反复段展开/收起开关：钉在块首小节的角标带最左（反复开始处），只有图标不带字。▸=收起态，点击展开成线性小节；▾=展开态，点击收回 */}
						{repToggle?.has(mi) ? (
							<button className="cc-rep-toggle" title={repToggle.get(mi).kind === "unfold" ? (ts.unfoldRepeat ?? "展开反复") : (ts.foldRepeat ?? "收起反复")}
								aria-label={repToggle.get(mi).kind === "unfold" ? (ts.unfoldRepeat ?? "展开反复") : (ts.foldRepeat ?? "收起反复")}
								onClick={e => { e.stopPropagation(); toggleRepeat(mi); }}>
								{repToggle.get(mi).kind === "unfold" ? "▸" : "▾"}
							</button>
						) : null}
						{m.section ? (
							<span className="cc-sectionmark"
								title={ts.sectionEditTip}
								onClick={e => { e.stopPropagation(); promptSection(mi); }}>
								{m.section}
							</span>
						) : null}
						{m.keyRoot != null ? <span className="cc-keymark">{keyLabelText(m.keyLetter ?? keySpellOf(m.keyRoot).letter, m.keyAcc ?? 0, !!m.keyMinor)}</span> : null}
					</div>
				) : null}
				{/* 结尾 volta 括线：按「有效结尾」渲染——段首标了结尾，括线一路延伸到「反复结束」线
				    （结束的标志就是反复结束本身；中间没标结尾的格也算段内，线连过去、播放同样跳过）。
				    段首竖钩+编号，段尾（下一格换结尾/无结尾）收尾竖钩 */}
				{voltaEff[mi] ? (() => {
					const h = voltaEff[mi];
					const voltaFirst = (voltaEff[mi - 1] || 0) !== h;
					const voltaLast = (voltaEff[mi + 1] || 0) !== h;
					return <span className={`cc-volta${voltaFirst ? " volta-start" : ""}${voltaLast ? " volta-end" : ""}`}>{voltaFirst ? `${h}.` : ""}</span>;
				})() : null}
				<div className="cc-cell-slots" style={{ "--cc-beats": song.timeSig ?? 4 }}>{passNo ? <span className="cc-passmark">{passNo}.</span> : null}{compactView
					? Array.from({ length: Math.ceil(m.slots.length / 2) }, (_, k) => compactPairView(mi, k * 2, k * 2 + 1 < m.slots.length ? k * 2 + 1 : null))
					: m.slots.map((_, si) => slotView(mi, si))}
					{/* 末小节尾部加拍钮：很窄一条＋，点了在曲尾追加一拍（拍满自动开新小节，终止线跟着走） */}
					{editing && mi === song.measures.length - 1 ? (
						<button className="cc-append-beat" title={ts.appendBeatTip}
							onClick={e => { e.stopPropagation(); insertBeat(mi, m.slots.length); }}>＋</button>
					) : null}</div>
				{lyricsOn ? (
					<span key={`clw-${m.id}-${m.lyrics}`} className={`cc-lyrics-wrap${m.lyrics ? " has" : ""}`}>
						<input className={`cc-cell-lyrics${m.lyrics ? " has" : ""}${m.lyricsBold?.length ? " has-b" : ""}`} defaultValue={m.lyrics || ""}
							readOnly={!editing} placeholder={editing ? "" : ts.lyricsFor}
							onKeyDown={e => {
								// Ctrl+B 加粗:有选中 → 切换选中段;无选中 → 整句切换。渲染走覆盖层(.cc-lyrics-rich),输入文字透明只留光标
								if (!((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === "b" || e.key === "B"))) return;
								e.preventDefault();
								const inp = e.target;
								const len = (m.lyrics || "").length;
								if (!len) return;
								const hasSel = inp.selectionEnd > inp.selectionStart;
								const s = hasSel ? inp.selectionStart : 0;
								const t = hasSel ? inp.selectionEnd : len;
								const next = toggleBoldRange(m.lyricsBold || [], s, t, len);
								patchMeasure(mi, x => ({ ...x, lyricsBold: next.length ? next : undefined }));
							}}
							onBlur={e => patchMeasure(mi, x => {
								const v = e.target.value;
								// 歌词被改后旧区间可能越界/悬空:裁剪;清空歌词则连加粗一起清
								const lb = v.trim() && x.lyricsBold?.length ? normalizeBoldRanges(x.lyricsBold, v.length) : undefined;
								return { ...x, lyrics: v, lyricsBold: lb };
							})} />
						{m.lyricsBold?.length ? (
							<span className="cc-lyrics-rich" aria-hidden="true">{richLyric(m.lyrics, m.lyricsBold)}</span>
						) : null}
					</span>
				) : null}
				{cellMenu && cellMenu.mi === mi ? createPortal(
					<div ref={cellMenuRef} className="cc-mmenu" style={{ left: cellMenu.x + 6, top: cellMenu.y + 6 }} onClick={e => e.stopPropagation()}>
						{/* 结构操作两两一行（插入/删除配对），比单列省一半高度 */}
						<div className="cc-mmenu-row">
							<button onClick={() => { addMeasure(mi); setCellMenu(null); }}>＋ {ts.addMeasure}</button>
							<button onClick={() => { duplicateMeasure(mi); setCellMenu(null); }}>⧉ {ts.dupMeasure}</button>
							<button className="danger" onClick={() => { removeMeasure(mi); setCellMenu(null); }}>✕ {ts.delMeasure}</button>
						</div>
						<div className="cc-mmenu-row">
							<button onClick={() => { insertBeat(mi, cursor.mi === mi ? cursor.si : 0); setCellMenu(null); }} title={ts.insertBeatTip}>⇥ {ts.insertBeat}</button>
							<button className="danger" onClick={() => { removeBeat(mi, cursor.mi === mi ? cursor.si : 0); setCellMenu(null); }} title={ts.delBeatTip}>⇤ {ts.delBeat}</button>
						</div>
						<div className="cc-mmenu-row">
							<button onClick={() => { setCellMenu(null); promptSection(mi); }}>¶ {ts.sectionBtn}</button>
							<button className={m.lineBreak ? "on" : ""} title={ts.newLineTip}
								onClick={() => patchMeasure(mi, x => ({ ...x, lineBreak: !x.lineBreak }))}>↵ {ts.newLine}</button>
						</div>
						<div className="cc-menu-sep" />
						<div className="cc-mmenu-label">{ts.barlineLabel}</div>
						<div className="cc-mmenu-row">
							{END_BARS.filter(b => b.v !== "repeatEnd").map(b => (
								<button key={b.v} className={m.endBar === b.v ? "on" : ""} title={ts.barNames[b.v]}
									onClick={() => patchMeasure(mi, x => ({ ...x, endBar: b.v }))}>
									{ts.barNames[b.v] ?? b.v}
								</button>
							))}
						</div>
						<div className="cc-mmenu-row">
							<button className={m.repeatStart ? "on" : ""} title={ts.repeatStart}
								onClick={() => patchMeasure(mi, x => ({ ...x, repeatStart: !x.repeatStart }))}>‖: {ts.repeatStart}</button>
							<button className={m.endBar === "repeatEnd" ? "on" : ""} title={ts.repeatEnd}
								onClick={() => patchMeasure(mi, x => ({ ...x, endBar: x.endBar === "repeatEnd" ? "single" : "repeatEnd" }))}>:‖ {ts.repeatEnd}</button>
						</div>
						<div className="cc-mmenu-label">{ts.repeatTimesLabel}</div>
						<div className="cc-mmenu-row">
							{[2, 3, 4, 5].map(n => (
								<button key={n} className={(m.repeatTimes || 2) === n ? "on" : ""}
									title={n === 2 ? ts.repeatDefaultTip : fmt(ts.repeatTimesTip, { n })}
									onClick={() => patchMeasure(mi, x => ({
										...x,
										repeatTimes: (x.repeatTimes || 2) === n ? undefined : n,
										endBar: (x.repeatTimes || 2) === n ? x.endBar : "repeatEnd",
									}))}>
									×{n}
								</button>
							))}
							<input type="number" min="2" step="1" className="cc-mmenu-custom"
								key={`${m.id}-${m.repeatTimes || 2}`}
								defaultValue={m.repeatTimes || 2}
								title={ts.repeatCustomTip}
								onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } }}
								onBlur={e => {
									const v = Math.floor(Number(e.target.value));
									const times = Number.isFinite(v) && v >= 2 ? v : 2;
									e.target.value = String(times);
									patchMeasure(mi, x => ({
										...x,
										repeatTimes: times === 2 ? undefined : times,
										endBar: times === 2 ? x.endBar : "repeatEnd",
									}));
								}} />
						</div>
						<div className="cc-mmenu-label" title={ts.houseLabelTip ?? "反复跳越记号"}>{ts.houseLabel ?? "结尾"}</div>
						<div className="cc-mmenu-row">
							{[0, 1, 2].map(h => (
								<button key={h} className={(m.house || 0) === h ? "on" : ""}
									onClick={() => patchMeasure(mi, x => ({ ...x, house: h === 0 ? null : h }))}>
									{h === 0 ? ts.none : h + "."}
								</button>
							))}
							{/* 结尾止：结尾段到此小节为止（最后一段结尾没有反复结束线收口时用） */}
							<button className={m.houseEnd ? "on" : ""} title={ts.houseEndTip ?? "结尾止：结尾段到此小节为止"}
								onClick={() => patchMeasure(mi, x => { const y = { ...x }; if (y.houseEnd) delete y.houseEnd; else y.houseEnd = true; return y; })}>
								{ts.houseEnd ?? "止"}
							</button>
						</div>
						<div className="cc-menu-sep" />
						<div className="cc-mmenu-label">{ts.keyChange}（{ts.keyChangeFrom}）</div>
						<div className="cc-mmenu-row">{keyStepper(mi)}</div>
						<div className="cc-mmenu-label">{ts.tintLabel}</div>
						<div className="cc-mmenu-row">
							{Object.keys(TINTS).map(k => (
								<button key={k} className={`cc-tint ${k} ${(m.tint || "") === k ? "on" : ""}`}
									title={ts.tintNames[k]} onClick={() => patchMeasure(mi, x => ({ ...x, tint: k }))} />
							))}
							<button onClick={() => patchMeasure(mi, x => ({ ...x, tint: null }))}>{ts.tintClear}</button>
						</div>
					</div>,
					document.body
				) : null}
			</div>
		);
	};

	// 行布局：每行小节数(autoPer)顺序铺排 + 手动换行标记(m.lineBreak)——
	// 换行小节另起一行，旧行剩余位置留空（行内 grid 仍按每行 per 列渲染，空格自然留白）
	const per = autoPer; // 响应式：视谱面宽度而定（rowsPerLine 仅作初值）
	const rows = [];
	const rowStarts = [];
	const rowStartSet = new Set();
	{
		let row = [], rowStart = 0;
		song.measures.forEach((m, mi) => {
			if (m.lineBreak && row.length) { rows.push(row); rowStarts.push(rowStart); rowStartSet.add(mi); row = []; }
			if (!row.length) rowStart = mi;
			row.push(m);
			if (row.length === per) { rows.push(row); rowStarts.push(rowStart); rowStartSet.add(mi + 1); row = []; }
		});
		if (row.length) { rows.push(row); rowStarts.push(rowStart); }
	}
	const playedFirst = new Map();
	try {
		expandSong(song).forEach((mi, i) => { if (!playedFirst.has(mi)) playedFirst.set(mi, i); });
	} catch (e) { /* 防御：展开失败退回原始序 */ }

	const voltaEff = effectiveHouses(song.measures); // 结尾括线按有效结尾渲染（延伸到反复结束）
	const uPasses = unfoldPasses(song.measures); // 展开态成员的规范遍次（旧数据自愈后的遍号）
	// 反复段展开/收起开关（仅编辑态）：收起态反复块的起点给「展开」，展开态反复块的首小节给「收起」
	const repToggle = editing ? repeatToggles(song) : null;
	return (
		<div className={`cc-page${copyMode ? " cc-copying" : ""}${figOpts.mode === "hover" ? " figmode-hover" : ""}`}>
			<header className="cc-toolbar">
				<div className="cc-tabs-row">
					{shared ? (
						<nav className="cc-tooltabs">
							<span className="cc-share-banner">🔗 {ts.sharedView}</span>
						</nav>
					) : (
						<nav className="cc-tooltabs">
							<button className="cc-songs-btn cc-songs-icon" onClick={goSongList} title={ts.songsTip}>←</button>
							<button className={toolTab === "preview" ? "on" : ""} onClick={() => setToolTab("preview")}>{ts.tabPreview}</button>
							<button className={toolTab === "chord" ? "on" : ""} onClick={() => setToolTab("chord")}>{ts.tabChord}</button>
						</nav>
					)}
					{/* 曲谱设置条 */}
					<div className="cc-score-meta">
						<button className={`cc-settings-btn${settingsOpen ? " on" : ""}`} title={ts.settingsTip}
							onClick={() => setSettingsOpen(v => !v)}>
							⚙ {keyLabelText(song.key?.letter ?? keySpellOf(song.key?.root ?? 0).letter, song.key?.acc ?? 0, !!song.key?.minor)} · {song.timeSig ?? 4}/{song.timeSigUnit === 8 ? 8 : 4} · ♩={song.bpm ?? 72}
						</button>
						<button className={`cc-compact-btn${compactView ? " on" : ""}`}
							title={ts.compactTip}
							onClick={() => setCompactView(v => !v)}>
							{ts.compactLabel}
						</button>
						<button className={`cc-compact-btn${lyricsOn ? " on" : ""}`}
							title={ts.lyricsToggleTip}
							onClick={() => setLyricsOn(v => !v)}>
							{ts.lyricsToggle}
						</button>
						{editing ? (
							<button className="cc-compact-btn" title={ts.addRowTip}
								onClick={() => addRow()}>
								＋ {ts.addRow}
							</button>
						) : null}
						{(() => {
							const ek = keyAt(cursor.mi);
							const deviates = ek.root !== (song.key?.root ?? 0) || !!ek.minor !== !!song.key?.minor;
							if (!deviates) return null;
							return <span className="cc-effective" title={ts.effectiveTip}>⇒ 1 = {PC_KEY[ek.root]}{ek.minor ? "m" : ""}</span>;
						})()}
					{settingsOpen ? (
						<div className="cc-settings" onClick={e => e.stopPropagation()}>
							<div className="cc-settings-group">
								<div className="cc-settings-label">{ts.gSong}</div>
								<div className="cc-settings-row"><span className="cc-settings-k">{ts.keyLabel}</span>
									<span className="cc-settings-v">
										<KeyPicker letter={song.key?.letter ?? keySpellOf(song.key?.root ?? 0).letter} acc={song.key?.acc ?? 0}
											minor={!!song.key?.minor} marked={false} disabled={!editing}
											onChange={(letter, acc, minor) => setSong(s0 => ({ ...s0, key: { root: keyPcOf(letter, acc), letter, acc, minor } }))} />
									</span>
								</div>
								<div className="cc-settings-row"><span className="cc-settings-k">{ts.timeSigLabel}</span>
									<span className="cc-settings-v">
										{/* menuAbsolute：紧凑行里原地展开会把整个设置面板撑高，菜单悬浮在触发器下 */}
										<UiSelect value={`${song.timeSig ?? 4}/${song.timeSigUnit === 8 ? 8 : 4}`} disabled={!editing} menuAbsolute
											onChange={v => { const [b, u] = String(v).split("/").map(Number); setTimeSig(b, u); }}
											options={[["2", 4], ["3", 4], ["4", 4], ["6", 4], ["6", 8]].map(([b, u]) => ({ value: `${b}/${u}`, label: `${b}/${u}` }))} />
									</span>
								</div>
							</div>
							<div className="cc-settings-group">
								<div className="cc-settings-label">{ts.gFigures}</div>
								<div className="cc-settings-row"><span className="cc-settings-k">{ts.figDir}</span>
									<span className="cc-settings-seg">
										<button className={figOpts.orientation === "v" ? "on" : ""} onClick={() => setFigOpts(o => ({ ...o, orientation: "v" }))}>{ts.dirVertical}</button>
										<button className={figOpts.orientation === "h" ? "on" : ""} onClick={() => setFigOpts(o => ({ ...o, orientation: "h" }))}>{ts.dirHorizontal}</button>
									</span>
								</div>
								<div className="cc-settings-row"><span className="cc-settings-k">{ts.figDeg}</span>
									<span className="cc-settings-seg">
										<button className={figOpts.degMode === "chord" ? "on" : ""} onClick={() => setFigOpts(o => ({ ...o, degMode: "chord" }))}>{ts.degChord}</button>
										<button className={figOpts.degMode === "scale" ? "on" : ""} onClick={() => setFigOpts(o => ({ ...o, degMode: "scale" }))}>{ts.degScale}</button>
										<button className={figOpts.degMode === "none" ? "on" : ""} onClick={() => setFigOpts(o => ({ ...o, degMode: "none" }))}>{ts.degNone}</button>
									</span>
								</div>
								{figOpts.mode === "hover" ? (
									<div className="cc-settings-row"><span className="cc-settings-k">{ts.figSize}</span>
										<span className="cc-settings-seg">
											{FIG_SIZES.map(s2 => <button key={s2} className={figOpts.size === s2 ? "on" : ""} onClick={() => setFigOpts(o => ({ ...o, size: s2 }))}>{s2}</button>)}
										</span>
									</div>
									) : null}
									<div className="cc-settings-row"><span className="cc-settings-k">{ts.figMode}</span>
							<span className="cc-settings-seg">
										<button className={figOpts.mode === "inline" ? "on" : ""} title={ts.inlineTip} onClick={() => setFigOpts(o => ({ ...o, mode: "inline" }))}>{ts.modeInline}</button>
										<button className={figOpts.mode === "hover" ? "on" : ""} title={ts.hoverTip} onClick={() => setFigOpts(o => ({ ...o, mode: "hover" }))}>{ts.modeHover}</button>
									</span>
								</div>
							</div>
						</div>
						) : null}
					</div>
					<span className="cc-flex" />
					{shared ? (
						<button className="button sm accent" onClick={adoptShared} title={ts.sharedSaveTip}>⬇ {ts.sharedSave}</button>
					) : null}
					{editing ? (
						<>
							<span className="cc-more-wrap">
								<button className="button sm cc-more-btn" onClick={() => setMenuOpen(v => !v)} title={ts.more}>⋯</button>
								{menuOpen ? (
									<div className="cc-menu" onClick={() => setMenuOpen(false)}>
										<button className="cc-menu-item" onClick={() => { setMenuOpen(false); makeClip(); }}>🎬 {ts.makeClip}</button>
										<button className="cc-menu-item" onClick={goSongList}>{ts.songsTitle}…</button>
										<button className="cc-menu-item" onClick={newSong}>＋ {ts.newSong}</button>
										<button className="cc-menu-item danger" onClick={() => { setMenuOpen(false); removeChartById(song.id); }}>✕ {ts.delSong}</button>
										<div className="cc-menu-sep" />
										<button className="cc-menu-item" onClick={doExportChart}>⇩ {ts.exportPack}<small>.fbchart</small></button>
										<button className="cc-menu-item" disabled={!!exportingFormat} onClick={doExportPng}>⇩ {ts.exportImage ?? "导出图片"}<small>.png</small></button>
										<button className="cc-menu-item" disabled={!!exportingFormat} onClick={doExportPdf}>⇩ {ts.exportPdf ?? "导出 PDF"}<small>.pdf</small></button>
										<button className="cc-menu-item" onClick={() => fileRef.current?.click()}>⇪ {ts.importBtn}<small>.fbchart / .musicxml</small></button>
										<button className="cc-menu-item" onClick={promptImportCode}>{ts.importCode}</button>
										<button className="cc-menu-item" onClick={() => { setMenuOpen(false); shareLink(); }}>🔗 {ts.shareLinkMenu}</button>
										<div className="cc-menu-sep" />
										<button className="cc-menu-item" onClick={shareChart}>{ts.copyCode}</button>
										<button className="cc-menu-item" onClick={doExportXml}>⇩ {ts.exportXml}<small className="cc-menu-warn">{ts.lossyWarn}</small></button>
								</div>
								) : null}
							</span>
							<input ref={fileRef} type="file" accept=".fbchart,.musicxml,.xml,.txt" style={{ display: "none" }} onChange={doImportFile} />
					</>
				) : null}
				{/* 段落跳转 ¶ 钮 */}
				{sections.length ? (
					<span className="cc-nav-wrap">
						<button className="cc-nav-btn" title={ts.sectionNavTip}
							onClick={() => setNavOpen(v => !v)}
							onMouseEnter={navOpenNow} onMouseLeave={navCloseSoon}>¶</button>
						<div className="cc-nav-menu" style={{ display: navOpen ? "block" : "none" }}
							onMouseEnter={navOpenNow} onMouseLeave={navCloseSoon}>
							{sections.map(s => (
								<button key={s.mi} onClick={() => { jumpToSection(s.mi); setNavOpen(false); }}>
									<span className="cc-nav-name">{s.name}</span>
									<span className="cc-nav-mi">{ts.measureShort(s.mi + 1)}</span>
								</button>
							))}
						</div>
					</span>
				) : null}
					</div>
			</header>

			{!editing ? (
				<div className="cc-preview-bar">
					<nav className="cc-preview-tabs cc-display-seg" title={ts.displayFormTip}>
						<button className={previewDisplay === "number" ? "on" : ""} onClick={() => setPreviewDisplay("number")}>{ts.dispNumberShort}</button>
						<button className={previewDisplay === "roman" ? "on" : ""} onClick={() => setPreviewDisplay("roman")}>{ts.dispRomanShort}</button>
						<button className={previewDisplay === "name" ? "on" : ""} onClick={() => setPreviewDisplay("name")}>{ts.dispNameShort}</button>
					</nav>
					{previewDisplay === "name" ? (
						<button className={`cc-compact-btn${(song.enharmonic ?? effectiveEnharmonic({ root: song.key?.root ?? 0, minor: !!song.key?.minor })) === 0 ? " on" : ""}`}
							title={ts.enharmTip}
							onClick={() => setSong(s => ({ ...s, enharmonic: effectiveEnharmonic({ root: s.key?.root ?? 0, minor: !!s.key?.minor, enharmonic: s.enharmonic }) === 1 ? 0 : 1 }))}>
							{(song.enharmonic ?? effectiveEnharmonic({ root: song.key?.root ?? 0, minor: !!song.key?.minor })) === 1 ? ts.enharmFlat : ts.enharmSharp}
						</button>
					) : null}
					<span className="cc-flex" />
					<button className="button sm" onClick={shareLink} title={ts.shareLinkTip}>🔗 {ts.shareLinkBtn}</button>
					<button className="button sm" onClick={shareChart} title={ts.shareCodeTip}>{ts.shareBtn}</button>
					<span className="cc-more-wrap">
						<button className="button sm accent cc-export-btn" onClick={() => setPreviewExportOpen(v => !v)} title={ts.exportPackTip}>⇩ {ts.exportBtn} ▾</button>
						{previewExportOpen ? (
							<div className="cc-menu" onClick={() => setPreviewExportOpen(false)}>
								<button className="cc-menu-item" onClick={doExportChart}>⇩ {ts.exportPack}<small>.fbchart</small></button>
								<button className="cc-menu-item" disabled={!!exportingFormat} onClick={doExportPng}>⇩ {ts.exportImage ?? "导出图片"}<small>.png</small></button>
								<button className="cc-menu-item" disabled={!!exportingFormat} onClick={doExportPdf}>⇩ {ts.exportPdf ?? "导出 PDF"}<small>.pdf</small></button>
							</div>
						) : null}
					</span>
				</div>
			) : null}

			<div className="cc-body">
				<div className="cc-score" ref={scoreRef}>
					<input className="cc-score-title" value={song.name} readOnly={!editing}
						onChange={e => setSong(s => ({ ...s, name: e.target.value }))}
						onBlur={() => { if (dirtyRef.current) persistNow(); }}
						onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); persistNow(); e.target.blur(); } }} />
					{song.localOnly ? <span className="cc-score-local" title={ts.localBadgeTip ?? "只存本机，未上传到云端"}>{ts.localBadge ?? "本地"}</span> : null}

					{copyMode ? (
						<div className="cc-copybar">
							<b>⧉ {ts.copyTitle}</b>
							<span className="cc-copybar-state">
								{selRange == null
									? ts.copyHint
									: (copiedCount > 0
										? fmt(ts.copyDone, { n: copiedCount })
										: fmt(ts.copySel, { a: selRange[0] + 1, b: selRange[1] + 1, n: selRange[1] - selRange[0] + 1 }))}
							</span>
							<span className="cc-flex" />
							<button className="button sm accent" onClick={copySelection}>⧉ {ts.copyBtn} <kbd>Ctrl+C</kbd></button>
							<button className="button sm" onClick={exitCopyMode}>{ts.copyExit} <kbd>Q</kbd></button>
						</div>
					) : null}

					<div className="cc-lines">
							{rows.map((row, ri) => {
								const first = rowStarts[ri];
								// 同行任一小节有图：全行图行占位（无图小节空占位带），保证全行记号同一条线
								const rowHasFig = row.some(mm => mm.slots.some(sl => (sl.split || [sl]).some(u => u && u.fig)));
								// 整行无歌词：歌词带压成细条省行高——输入框仍在（点击可补词，词落地离焦即恢复全高）
								const rowHasLyrics = row.some(mm => (mm.lyrics || "").trim());
								// 行内任一小节有段落/结尾/转调角标且有图行：角标整行统一放文档流（图行与拍格之间的标记带，空也占位对齐）
								// 行内任一小节带展开/收起开关时同样进文档流（开关就渲染在这条角标带里）
								const figsTags = figOpts.mode === "inline" && rowHasFig
									&& (row.some(mm => mm.house || mm.section || mm.keyRoot != null)
										|| [...(repToggle?.keys() || [])].some(i => i >= first && i < first + row.length));
								return (
									<div className={`cc-line${row[0]?.lineBreak ? " brk" : ""}${rowHasLyrics ? "" : " no-lyrics"}`} key={ri}>
									{/* 行号：叠在行首小节格左上角小字，不占独立列 */}
									<span className="cc-line-no cc-line-no-float">{(playedFirst.get(first) ?? first) + 1}</span>
									{/* 网格轨道按行内小节数固定：末行不满时列宽仍与他行像素级一致（加行入口在谱面底部按钮，不占格） */}
									<div className="cc-line-cells" style={{ gridTemplateColumns: `repeat(${per}, 1fr)` }}>
										{row.map((m, k) => cellView(m, first + k, rowHasFig, figsTags))}
									</div>
								</div>
							);
						})}
					</div>

					{popupOpen ? (
						<div className="cc-cp-wrap" ref={popupRef}
							style={popupPos ? { left: popupPos.left, top: popupPos.top } : { visibility: "hidden" }}>
							<ChordPopup song={song} viewKey={keyAt(cursor.mi)} unit={currentUnit} typedHint={typedHint}
								defaultQuality={(d) => defaultQualityFor(d)}
								hasAttach={!!(currentUnit?.kind === "chord" && currentUnit.fig)}
								onAttach={() => editFig(cursor.mi, cursor.si, cursor.half)}
								canSplit={canSplitCurrent} onPatchUnit={patchUnitFromPanel} onSetKind={onPanelSetKind}
								onToggleSplit={toggleSplit} onClose={() => { setPopupOpen(false); setCursorOn(false); }} t={t}
								keyHere={editing ? keyStepper(cursor.mi) : null}
								tab={cpTab} onTab={setCpTab} />
						</div>
					) : null}



				</div>

			</div>



		{figTarget != null ? (() => {
			const u = unitAt(figTarget.mi, figTarget.si, figTarget.half);
			// 指法图为空时自动带入前面最近的指法（同和弦优先，见 prevSameChordFig；拍上无和弦同样带入）
			const preFig = (!u?.fig || !Object.keys(u.fig).length)
				? prevSameChordFig(figTarget.mi, figTarget.si, figTarget.half, u?.chord)
				: null;
			// 全曲同和弦的既有指法（最近在前,内容去重）——编辑器默认面板"最近同和弦"展示；排除正在编辑的这张
			const sameFigs = u?.chord && u.chord.degree != null
				? collectSameChordFigs(song.measures, degreePc(u.chord.degree, u.chord.acc || 0, keyAt(figTarget.mi)), u.chord.quality === "M" ? "" : (u.chord.quality || ""), keyAt, figTarget)
				: [];
			return createPortal(
				<div className="figbe-mask" onMouseDown={e => { if (e.target === e.currentTarget) setFigTarget(null); }}>
					<div className="figbe-box">
						<FigBoardEditor
							initialData={(u?.fig && Object.keys(u.fig).length) ? u.fig : (preFig || undefined)}
							chord={u?.chord}
							viewKey={keyAt(figTarget.mi)}
							figOpts={figOpts}
							recentFigs={sameFigs}
							showToast={showToast}
							onAutoSave={figData => patchUnit(figTarget.mi, figTarget.si, figTarget.half, { fig: figData || undefined })}
							onClose={() => setFigTarget(null)} />
						</div>
					</div>,
					document.body
				);
			})() : null}

			<div className="cc-build-ver" title={ts.buildVerTip}>v266</div>


			{dialog ? (
				<div className="cc-modal-mask" onMouseDown={e => { if (e.target === e.currentTarget) setDialog(null); }}>
					<div className="cc-modal cc-dialog">
						<div className="cc-modal-head">
							<span className="cc-modal-title">{dialog.title}</span>
							<button className="cc-modal-x" onClick={() => setDialog(null)}>✕</button>
						</div>
						<div className="cc-modal-body">
							{dialog.type === "prompt" ? (
								dialog.multiline ? (
									<textarea ref={dialogInputRef} autoFocus className="cc-dialog-input cc-dialog-area" defaultValue={dialog.value || ""}
										rows={4} placeholder={dialog.label}
										onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setDialog(null); } }} />
								) : (
									<input ref={dialogInputRef} autoFocus className="cc-dialog-input" defaultValue={dialog.value || ""}
										placeholder={dialog.label}
										onKeyDown={e => {
											if (e.key === "Enter") {
												e.preventDefault(); e.stopPropagation();
												dialog.onOk?.(e.target.value);
												setDialog(null);
											}
											if (e.key === "Escape") { e.stopPropagation(); setDialog(null); }
										}} />
								)
							) : dialog.type === "choose" ? (
								<div className="cc-dialog-choices">
									{(dialog.options || []).map((o, i) => (
										<button key={i} className={`button ${o.danger ? "danger" : "accent"}`}
											onClick={() => { setDialog(null); o.onPick?.(); }}>{o.label}</button>
									))}
								</div>
							) : dialog.type === "share" ? (
								<div className="cc-dialog-share">
									<textarea autoFocus readOnly className="cc-dialog-input cc-dialog-area" value={dialog.url || ""}
										rows={3} onFocus={e => e.target.select()}
										onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setDialog(null); } }} />
									{dialog.short ? (
										<label className="cc-share-live-row">
											<input type="checkbox" checked={!!dialog.live}
												onChange={e => dialog.onToggleLive?.(e.target.checked)} />
											<span>
												<b>{ts.shareLive}</b>
												<small>{ts.shareLiveHint}</small>
											</span>
										</label>
									) : null}
								</div>
							) : <div className="cc-dialog-text">{dialog.text}</div>}
						</div>
						<div className="cc-modal-foot">
							{dialog.type === "prompt" && dialog.onDelete ? (
								<button className="button sm danger" style={{ marginRight: "auto" }}
									onClick={() => { const d = dialog; d.onDelete?.(); setDialog(cur => (cur === d ? null : cur)); }}>{ts.deleteMark}</button>
							) : null}
							{dialog.type !== "alert" ? <button className="button sm" onClick={() => setDialog(null)}>{dialog.type === "share" ? ts.closeBtn : ts.cancel}</button> : null}
							{dialog.type === "choose" || dialog.type === "share" ? null : (
								<button className={`button sm ${dialog.type === "confirm" ? "danger" : "accent"}`}
									onClick={() => {
										const d = dialog;
										d.onOk?.(d.type === "prompt" ? (dialogInputRef.current ? dialogInputRef.current.value : "") : undefined);
										// onOk 里可能开了新弹层（如导入冲突选择、错误提示），那种情况不能顺手关掉
										setDialog(cur => (cur === d ? null : cur));
									}}>
									{ts.ok}
								</button>
							)}
						</div>
					</div>
				</div>
			) : null}
			{/* 段落跳转悬浮钮（右上角常驻，hover 展开全曲段落标记一览）。
			    开合用 JS 状态 + 移出延迟关闭——纯 CSS :hover 有缝就断（按钮与菜单之间的空隙光标一过菜单即消失） */}
			{toast ? <Toast key={toast.key} message={toast.msg} onClose={() => setToast(null)} /> : null}
		</div>
	);
}
