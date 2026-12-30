// 和弦谱持久化、多端同步、撤销/重做历史与尾小节自动补空 hook（从 ChordChartView 拆出）
import { useCallback, useEffect, useRef } from "react";
import { loadCharts, saveChart, createMeasure } from "../utils/chordChartModel";
import { remoteIsNewer } from "../utils/syncEngine";

export function useChartPersistence({
	song,
	setSong,
	setCharts,
	setCurrentId,
	shared,
	sharedSong,
	editing,
}) {
	const songRef = useRef(song);
	songRef.current = song;

	const saveTimerRef = useRef(null);
	const savedAtRef = useRef(song.updatedAt || 0);
	const dirtyRef = useRef(false);
	const adoptedRef = useRef(null);
	const deletedByRemoteRef = useRef(false);

	const undoStackRef = useRef([]);
	const redoStackRef = useRef([]);
	const prevSongRef = useRef(null);
	const suppressHistoryRef = useRef(false);
	const lastPushAtRef = useRef(0);

	const clearHistory = useCallback(() => {
		undoStackRef.current = [];
		redoStackRef.current = [];
		suppressHistoryRef.current = true;
		lastPushAtRef.current = 0;
	}, []);

	const persistNow = useCallback(() => {
		if (shared) return songRef.current;
		const saved = saveChart(songRef.current);
		dirtyRef.current = false;
		savedAtRef.current = saved.updatedAt || Date.now();
		return saved;
	}, [shared]);

	const flushSave = useCallback(() => {
		clearTimeout(saveTimerRef.current);
		saveTimerRef.current = null;
		if (!shared && dirtyRef.current && !deletedByRemoteRef.current) {
			try {
				persistNow();
			} catch (e) {
				/* 尽力而为 */
			}
		}
	}, [shared, persistNow]);

	// 分享查看态热更新
	useEffect(() => {
		if (sharedSong) setSong(sharedSong);
	}, [sharedSong, setSong]);

	// 多标签页 / 云端同步采纳
	useEffect(() => {
		if (shared) return;
		const onSynced = () => {
			setCharts(loadCharts());
			if (dirtyRef.current) return;
			const latest = loadCharts().find((c) => c.id === songRef.current.id);
			if (remoteIsNewer(latest, songRef.current)) {
				suppressHistoryRef.current = true;
				adoptedRef.current = latest;
				dirtyRef.current = false;
				setSong(latest);
				clearHistory();
			}
		};
		window.addEventListener("fretboard:charts-synced", onSynced);
		return () => window.removeEventListener("fretboard:charts-synced", onSynced);
	}, [shared, setCharts, setSong, clearHistory]);

	// 远端删除监听
	useEffect(() => {
		if (shared) return;
		const onDeleted = (e) => {
			const d = e.detail || {};
			if (d.id && d.id === songRef.current.id) {
				deletedByRemoteRef.current = true;
				clearTimeout(saveTimerRef.current);
				saveTimerRef.current = null;
				dirtyRef.current = false;
				window.location.hash = "#/chords";
			}
		};
		window.addEventListener("fretboard:charts-deleted", onDeleted);
		return () => window.removeEventListener("fretboard:charts-deleted", onDeleted);
	}, [shared]);

	// 跨标签页 storage 同步
	useEffect(() => {
		if (shared) return;
		const onStorage = (e) => {
			if (e.key !== "fretboard-chordcharts") return;
			if (dirtyRef.current) return;
			try {
				const latest = loadCharts().find((c) => c.id === songRef.current.id);
				if (remoteIsNewer(latest, songRef.current)) {
					adoptedRef.current = latest;
					clearHistory();
					setSong(latest);
				}
			} catch (err) {
				/* 忽略 */
			}
		};
		window.addEventListener("storage", onStorage);
		return () => window.removeEventListener("storage", onStorage);
	}, [shared, setSong, clearHistory]);

	// 云端写入确认（同步 rev 防止自冲突）
	useEffect(() => {
		if (shared) return;
		const onAck = (e) => {
			const d = e.detail || {};
			if (d.table !== "charts" || !d.item || d.item.id !== songRef.current.id) return;
			const nr = Number(d.item.rev) || 0;
			if (nr <= (Number(songRef.current.rev) || 0)) return;
			const next = { ...songRef.current, rev: nr };
			adoptedRef.current = next;
			suppressHistoryRef.current = true;
			setSong(next);
		};
		window.addEventListener("fretboard:cloud-ack", onAck);
		return () => window.removeEventListener("fretboard:cloud-ack", onAck);
	}, [shared, setSong]);

	// 谱尾自动留空小节
	const prevMCountRef = useRef(song.measures.length);
	useEffect(() => {
		const n = song.measures.length;
		const shrank = n < prevMCountRef.current;
		prevMCountRef.current = n;
		if (shrank || !editing) return;
		const last = song.measures[n - 1];
		if (!last) return;
		const hasChord = last.slots.some((sl) =>
			sl.split ? sl.split.some((u) => u && u.kind === "chord") : sl.kind === "chord"
		);
		if (!hasChord) return;
		setSong((s) => {
			const lastNow = s.measures[s.measures.length - 1];
			const hasChordNow =
				lastNow &&
				lastNow.slots.some((sl) => (sl.split ? sl.split.some((u) => u && u.kind === "chord") : sl.kind === "chord"));
			if (!hasChordNow) return s;
			return { ...s, measures: [...s.measures, createMeasure(s.timeSig || lastNow.slots.length || 4)] };
		});
	}, [song, editing, setSong]);

	// 编辑历史记录（800ms 内连击合并）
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
		setCurrentId(prev.id);
	}, [setSong, setCurrentId]);

	const redo = useCallback(() => {
		const next = redoStackRef.current.pop();
		if (!next) return;
		undoStackRef.current.push(songRef.current);
		suppressHistoryRef.current = true;
		lastPushAtRef.current = 0;
		setSong(next);
		setCurrentId(next.id);
	}, [setSong, setCurrentId]);

	// 防抖自动保存
	useEffect(() => {
		if (shared) return;
		if (song === adoptedRef.current) return;
		dirtyRef.current = true;
		clearTimeout(saveTimerRef.current);
		saveTimerRef.current = setTimeout(() => {
			saveTimerRef.current = null;
			const saved = persistNow();
			setCharts(loadCharts());
			setCurrentId(saved.id);
		}, 800);
		return () => clearTimeout(saveTimerRef.current);
	}, [song, shared, persistNow, setCharts, setCurrentId]);

	// 离页/切后台/换路由立即落盘
	useEffect(() => {
		if (shared) return;
		const onVis = () => {
			if (document.visibilityState === "hidden") flushSave();
		};
		window.addEventListener("beforeunload", flushSave);
		window.addEventListener("pagehide", flushSave);
		window.addEventListener("hashchange", flushSave);
		document.addEventListener("visibilitychange", onVis);
		return () => {
			window.removeEventListener("beforeunload", flushSave);
			window.removeEventListener("pagehide", flushSave);
			window.removeEventListener("hashchange", flushSave);
			document.removeEventListener("visibilitychange", onVis);
		};
	}, [shared, flushSave]);

	// 卸载冲刷
	useEffect(
		() => () => {
			if (shared) return;
			try {
				if (deletedByRemoteRef.current) return;
				if (dirtyRef.current) {
					persistNow();
					return;
				}
				const stored = loadCharts().find((c) => c.id === songRef.current.id);
				if (!stored) return;
				if (stored.updatedAt >= (savedAtRef.current || 0)) return;
				saveChart(songRef.current);
			} catch (e) {
				/* 忽略 */
			}
		},
		[shared, persistNow]
	);

	return { songRef, dirtyRef, persistNow, flushSave, clearHistory, undo, redo };
}
