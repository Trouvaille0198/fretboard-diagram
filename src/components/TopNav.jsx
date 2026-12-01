import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage, fmt, zh } from "../i18n";
import { LoginModal } from "./LoginModal";
import { Toast } from "./Toast";
import { authUser, logout, onAuthChange, pullCloudCharts, mergeClipsToCloud, subscribeCloud } from "../utils/authModel";
import { loadCharts, persistCharts, saveCharts, diffCharts, toLocalCopy, LOCAL_SUFFIX } from "../utils/chordChartModel";
import { loadClips, persistClips } from "../utils/clipModel";
import { onSyncStatus, pullAll, flushOutbox, resetCursors, forgetQueued, outboxPending } from "../utils/syncEngine";
import { trashPut } from "../utils/trashModel.js";

// 顶部导航（8pu 式）：logo + 三模式文字 tab + 右侧主题/语言，常驻所有页面
// mode: 'normal' | 'dynamic' | 'chords'
export function TopNav({ mode }) {
	const { t, toggleLang } = useLanguage();
	const tr = t?.rail ?? zh.rail;
	const tf = t?.fretboard ?? zh.fretboard;
	const [theme, setTheme] = useState(() => localStorage.getItem("fretboard-theme") || "dark");
	const [user, setUser] = useState(() => authUser()?.user ?? null);
	const [loginOpen, setLoginOpen] = useState(false);
	const [cloudFail, setCloudFail] = useState(false);
	const [logoutAsk, setLogoutAsk] = useState(false);
	const [prefsOpen, setPrefsOpen] = useState(false);

	// ⚙ 偏好菜单点外关闭
	useEffect(() => {
		if (!prefsOpen) return;
		const close = e => { if (!e.target.closest(".cc-prefs, .cc-prefs-btn")) setPrefsOpen(false); };
		document.addEventListener("mousedown", close);
		return () => document.removeEventListener("mousedown", close);
	}, [prefsOpen]);

	// 云端同步失败提示（红点）：静默失败曾造成数据事故，必须可见
	useEffect(() => {
		const onErr = () => setCloudFail(true);
		const onOk = () => setCloudFail(false);
		window.addEventListener("fretboard:cloud-error", onErr);
		window.addEventListener("fretboard:cloud-ok", onOk);
		return () => { window.removeEventListener("fretboard:cloud-error", onErr); window.removeEventListener("fretboard:cloud-ok", onOk); };
	}, []);

	// 同步状态徽标（已同步 / 同步中 / 离线待同步 / 失败可重试）——同步是后台行为，用户得看得见
	const [sync, setSync] = useState({ state: "idle", pending: 0, error: null });
	useEffect(() => onSyncStatus(setSync), []);
	const syncBadge = !user ? null
		: sync.state === "syncing" ? { cls: "syncing", text: tr.syncing }
		: sync.state === "offline" ? { cls: "offline", text: sync.pending ? fmt(tr.offlinePending, { n: sync.pending }) : tr.offline }
		: sync.state === "error" ? { cls: "error", text: sync.error === "conflict" ? tr.syncConflict : tr.syncFailed }
		: sync.pending ? { cls: "syncing", text: fmt(tr.pendingCount, { n: sync.pending }) }
		: { cls: "ok", text: tr.synced };

	// 全局轻提示（冲突副本等由 syncEngine 派发）
	const [toast, setToast] = useState(null);
	useEffect(() => {
		const onToast = e => setToast({ msg: e.detail?.msg || "", key: Date.now() });
		window.addEventListener("fretboard:toast", onToast);
		return () => window.removeEventListener("fretboard:toast", onToast);
	}, []);

	// 登录态变化：刷新顶栏用户名；登录成功 → 对账（reconcileOnLogin）
	const [mergeAsk, setMergeAsk] = useState(null); // { user, cloud, items: [{ id, name, kind }] } 待询问：本地有云端没有的谱；null 无
	// 实时同步：登录期间订阅云端变更（其他浏览器/设备的写入）→ 增量拉取（?since=rev），不每次全量重拉
	useEffect(() => {
		if (!user) return;
		const unsub = subscribeCloud(() => {
			pullAll()
				.then(() => {
					window.dispatchEvent(new CustomEvent("fretboard:charts-synced"));
					window.dispatchEvent(new CustomEvent("fretboard:clips-synced"));
				})
				.catch(() => { /* 下次广播再试 */ });
		}, (d) => {
			// 远端删除：数据先进本地回收站（云端 trash 有权威副本，这里兜底"另一端删了也能还原"），再从本地剔除
			if (d.table === "charts") {
				const removed = loadCharts().find(c => c.id === d.id);
				if (removed) trashPut("charts", removed);
				persistCharts(loadCharts().filter(c => c.id !== d.id));
			}
			if (d.table === "clips") {
				const removed = loadClips().find(c => c.id === d.id);
				if (removed) trashPut("clips", removed);
				persistClips(loadClips().filter(c => c.id !== d.id));
			}
			window.dispatchEvent(new CustomEvent("fretboard:charts-deleted", { detail: d }));
		});
		return unsub;
	}, [user]);

	// 已登录（token 从 localStorage 恢复，不经过 login 动作）时：挂载即对账——
	// 只做增量拉取的话，本地遗留（别的设备早已没有的谱、从没上传出去的冲突副本）永远不会浮出来；
	// 先把待发队列冲掉再比对，否则这端刚离线改过的谱会被当成「内容不同」
	useEffect(() => {
		if (!authUser()) return;
		flushOutbox().finally(() => reconcileOnLogin(authUser()?.user));
	}, []);
	useEffect(() => onAuthChange(() => {
		const au = authUser();
		setUser(au?.user ?? null);
		if (au) reconcileOnLogin(au.user);
	}), []);
	// 对账：谱子 = 云端全量 + 本地与云端的差异（按 id + 内容哈希，见 diffCharts）。没有差异 → 直接以云端为准落地；
	// 有差异 → 弹窗让用户决定：保留为本地副本（另存新谱 + 名字加「（本地）」+ 照常上传）或以云端为准（本地版进回收站）。
	// 旧做法两头都粗：「并入」= 本机整体覆盖云端（旧设备会把新版本盖掉），「不并入」= 云端整体覆盖本地（本地独有的只剩隐藏备份）
	// 动图堆不询问：按版本号合并（同 id 新者胜）
	const reconcileOnLogin = (user) => {
		resetCursors(); // 新账号从零开始增量对齐
		mergeClipsToCloud(loadClips())
			.then(clips => { persistClips(clips); window.dispatchEvent(new CustomEvent("fretboard:clips-synced")); })
			.catch(() => { /* 服务端不可达：保持本地，下次登录再处理 */ });
		pullCloudCharts()
			.then(cloud => {
				const locals = loadCharts();
				const pendingIds = new Set(outboxPending("charts").map(e => e.id)); // 还在上传中的：以本地为准，不参与比对
				const pending = locals.filter(c => pendingIds.has(c.id));
				const localPinned = locals.filter(c => c.localOnly); // 已决定留在本机的本地谱：原样保留，不参与比对
				const d = diffCharts(locals.filter(c => !pendingIds.has(c.id)), cloud);
				const items = [
					...d.notInCloud.map(c => ({ id: c.id, name: c.name, kind: "localOnly" })),
					...d.differs.map(c => ({ id: c.id, name: c.name, kind: "diverged" })),
				];
				if (items.length) setMergeAsk({ user, cloud, items, pending, localPinned });
				else applyCloudCharts(withPending(cloud, pending, localPinned));
			})
			.catch(() => { /* 服务端不可达：保持本地，下次登录再处理 */ });
	};
	// 云端列表 + 本地待发条目（同 id 以本地为准）+ 留在本机的本地谱
	const withPending = (cloud, pending, localPinned) => [...new Map([...(cloud || []), ...(pending || []), ...(localPinned || [])].map(c => [c.id, c])).values()];
	const applyCloudCharts = (charts) => {
		persistCharts(charts);
		resetCursors();
		flushOutbox();
		window.dispatchEvent(new CustomEvent("fretboard:charts-synced"));
	};
	// 两个选择下原 id 都归云端版本：这端对待发队列里它们的改动一并撤掉
	const settleMergeAsk = () => {
		const { cloud, items, pending, localPinned } = mergeAsk;
		items.forEach(it => forgetQueued("charts", it.id));
		return { base: withPending(cloud, pending, localPinned), items, localById: new Map(loadCharts().map(c => [c.id, c])) };
	};
	// 保留为本地谱：新 id + 「（本地）」+ localOnly（不上传，列表里标「本地」，可手动上传）
	const doKeepLocal = () => {
		const { base, items, localById } = settleMergeAsk();
		const copies = items.map(it => toLocalCopy(localById.get(it.id))).filter(Boolean);
		saveCharts(copies);
		const keptIds = new Set(copies.map(c => c.id));
		applyCloudCharts([...base, ...loadCharts().filter(c => keptIds.has(c.id))]);
		window.dispatchEvent(new CustomEvent("fretboard:toast", { detail: { msg: fmt(tr.keptLocalCopies, { n: copies.length, suffix: LOCAL_SUFFIX }) } }));
		setMergeAsk(null);
	};
	const doNotKeepLocal = () => {
		const { base, items, localById } = settleMergeAsk();
		items.forEach(it => { const c = localById.get(it.id); if (c) trashPut("charts", c); }); // 本地版进回收站（10 天可还原）
		applyCloudCharts(base);
		window.dispatchEvent(new CustomEvent("fretboard:toast", { detail: { msg: fmt(tr.droppedLocal, { n: items.length }) } }));
		setMergeAsk(null);
	};
	// 会话失效被退回游客态：明确提示（否则用户以为还在登录，列表停在旧数据）
	useEffect(() => {
		const onExpired = () => setToast({ msg: tr.loginExpired, key: Date.now() });
		window.addEventListener("fretboard:auth-expired", onExpired);
		return () => window.removeEventListener("fretboard:auth-expired", onExpired);
	}, [tr.loginExpired]);

	useEffect(() => {
		document.documentElement.setAttribute("data-theme", theme);
		localStorage.setItem("fretboard-theme", theme);
	}, [theme]);

	const items = [
		{ id: "normal", label: tr.normal, route: "#/" },
		{ id: "dynamic", label: tr.dynamic, route: "#/dynamic" },
		{ id: "chords", label: tr.chords, route: "#/chords" }
	];

	const go = (item) => {
		if (item.id === mode) return;
		if (item.id === "dynamic" && mode === "normal") {
			// 普通页 → 动图：走 Fretboard 的既有交接（携带当前板面，等价于 Q）
			window.dispatchEvent(new CustomEvent("fretboard:goto-dynamic"));
			return;
		}
		window.location.hash = item.route;
	};

	return (
		<>
		<header className="top-nav">
			<nav className="top-nav-tabs" aria-label={tr.label}>
				{items.map(it => (
					<button
						key={it.id}
						className={`top-nav-tab ${mode === it.id ? "on" : ""}`}
						onClick={() => go(it)}
						aria-current={mode === it.id ? "page" : undefined}
					>
						{it.label}
					</button>
				))}
			</nav>
			<div className="top-nav-right">
				<span className="top-nav-ver" title={fmt(tr.versionTitle, { v: "v1.1.1" })}>v1.1.1</span>
				{syncBadge ? (
					<button className={`top-nav-sync ${syncBadge.cls}`}
						title={syncBadge.cls === "error" ? tr.syncErrorTip : tr.syncStatusTip}
						onClick={() => { flushOutbox(); pullAll(); }}>
						{syncBadge.text}
					</button>
				) : null}
				<button className="top-nav-icon cc-prefs-btn" title={tr.prefsTip}
					onClick={e => { e.stopPropagation(); setPrefsOpen(v => !v); }}>⚙</button>
				{prefsOpen ? (
					<div className="cc-prefs" onClick={e => e.stopPropagation()}>
						<div className="cc-prefs-ver">v1.1.1</div>
						<button onClick={toggleLang}>{tr.otherLang}</button>
						<button onClick={() => setTheme(x => (x === "dark" ? "light" : "dark"))}>
							{theme === "dark" ? tf.themeLight : tf.themeDark}
						</button>
					</div>
				) : null}
				{user ? (
					<span className="top-nav-user" title={user + (cloudFail ? tr.cloudOfflineNote : "")}>
						{cloudFail ? <span className="top-nav-cloudfail" title={tr.cloudOfflineTip}>⚠</span> : null}
						<span className="top-nav-user-name">{user}</span>
						<button className="top-nav-icon" onClick={() => setLogoutAsk(true)} title={tr.logout}>⏻</button>
					</span>
				) : (
					<button className="top-nav-icon" onClick={() => setLoginOpen(true)} title={tr.loginBtn}>👤</button>
				)}
				{loginOpen ? (
					<LoginModal onLoggedIn={() => setLoginOpen(false)} onGuest={() => {}} onClose={() => setLoginOpen(false)} />
				) : null}
				{logoutAsk ? createPortal(
					<div className="login-modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) setLogoutAsk(false); }}>
						<div className="login-modal">
							<h2>{tr.logoutTitle}</h2>
							<p className="merge-ask-text">{tr.logoutDesc}</p>
							<div className="merge-ask-btns">
								<button className="btn-primary" onClick={() => { setLogoutAsk(false); logout(); }}>{tr.logoutConfirm}</button>
								<button className="merge-ask-no" onClick={() => setLogoutAsk(false)}>{tr.cancel}</button>
							</div>
						</div>
					</div>, document.body) : null}
			{mergeAsk ? createPortal(
				<div className="login-modal-overlay">
					<div className="login-modal">
						<h2>{tr.mergeTitle}</h2>
						<p className="merge-ask-text">{fmt(tr.mergeDesc, { n: mergeAsk.items.length, user: mergeAsk.user, suffix: LOCAL_SUFFIX })}</p>
						<ul className="merge-ask-list">
							{mergeAsk.items.map(it => (
								<li key={it.id}>
									{it.name || "—"}
									<span>{it.kind === "diverged" ? tr.mergeKindDiverged : tr.mergeKindLocalOnly}</span>
								</li>
							))}
						</ul>
						<div className="merge-ask-btns">
							<button className="btn-primary" onClick={doKeepLocal}>{tr.mergeConfirm}</button>
							<button className="merge-ask-no" onClick={doNotKeepLocal}>{tr.mergeCancel}</button>
						</div>
					</div>
				</div>, document.body) : null}

				</div>
			</header>
			{toast ? <Toast key={toast.key} message={toast.msg} duration={4000} onClose={() => setToast(null)} /> : null}
		</>
	);
}

