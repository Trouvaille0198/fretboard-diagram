// 和弦谱纯逻辑冒烟：chordLib（级数⇄音名/调内默认/音高）+ chordChartModel（模型/光标）+ voicing（按法不变量）
// 纯 Node 直跑：node scripts/smoke-chords.mjs
import {
	CHORD_INTERVALS, degreePc, diatonicQuality, chordFromDegreeToken, formatDegree, chordParts, formatInline,
	formatName, chordFromNameToken, chordPcs, chordMidi, bassPc, sameChord
} from "../src/utils/chordLib.js";
import { createSong, createMeasure, resizeMeasure, moveCursor } from "../src/utils/chordChartModel.js";
import { voiceChord, voicingWindow, noteIdPc } from "../src/utils/voicing.js";

let fail = 0, n = 0;
const A = (name, ok, detail) => { n++; if (!ok) { fail++; console.error(`  ✗ ${name}${detail ? "  [" + detail + "]" : ""}`); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const C = { root: 0, minor: false };
const G = { root: 7, minor: false };
const F = { root: 5, minor: false };
const Am = { root: 9, minor: true };
const Dm = { root: 2, minor: true };

console.log("== chordLib：级数 → 音高 ==");
A("C大调 1/4/6 的根音", degreePc(1, 0, C) === 0 && degreePc(4, 0, C) === 5 && degreePc(6, 0, C) === 9);
A("a小调 1/4/7 的根音", degreePc(1, 0, Am) === 9 && degreePc(4, 0, Am) === 2 && degreePc(7, 0, Am) === 7);
A("b7 在 C 大调 = Bb", degreePc(7, -1, C) === 10);

console.log("== chordLib：调内默认质量 ==");
A("大调 1/4/5 大三、2/3/6 小三、7 减",
	eq([1, 2, 3, 4, 5, 6, 7].map(d => diatonicQuality(d, 0, C)), ["", "m", "m", "", "", "m", "dim"]));
A("小调 1 小三、3 大三、2 减、7 大三",
	eq([1, 2, 3, 4, 5, 6, 7].map(d => diatonicQuality(d, 0, Am)), ["m", "dim", "", "m", "m", "", ""]));
A("变音度数默认大三（流行借用）", diatonicQuality(7, -1, C) === "" && diatonicQuality(3, -1, C) === "");

console.log("== chordLib：级数 token 解析/格式化 ==");
A("6m 解析", eq(chordFromDegreeToken("6m"), { degree: 6, acc: 0, quality: "m", bass: null }));
A("b3 解析", eq(chordFromDegreeToken("b3"), { degree: 3, acc: -1, quality: "", bass: null }));
A("5/7 解析", eq(chordFromDegreeToken("5/7"), { degree: 5, acc: 0, quality: "", bass: { degree: 7, acc: 0 } }));
A("4m7 解析", eq(chordFromDegreeToken("4m7"), { degree: 4, acc: 0, quality: "m7", bass: null }));
A("maj7 不被 7 抢先", eq(chordFromDegreeToken("1maj7"), { degree: 1, acc: 0, quality: "maj7", bass: null }));
A("垃圾输入 → null", chordFromDegreeToken("x!") === null && chordFromDegreeToken("") === null);
A("格式化往返 6m/b3/5/7/4m7", ["6m", "b3", "5/7", "4m7"].every(t => formatDegree(chordFromDegreeToken(t)) === t));

console.log("== chordLib：音名格式化 ==");
A("C大调 6m → Am", formatName(chordFromDegreeToken("6m"), C) === "Am");
A("C大调 4 → F", formatName(chordFromDegreeToken("4"), C) === "F");
A("C大调 b7 → Bb（降号度数记降）", formatName(chordFromDegreeToken("b7"), C) === "Bb");
A("G大调 5/7 → D/F#（调号记升）", formatName(chordFromDegreeToken("5/7"), G) === "D/F#");
A("F大调 4 → Bb（降号调）", formatName(chordFromDegreeToken("4"), F) === "Bb");
A("a小调 1 → Am、5 → Em", formatName(chordFromDegreeToken("1"), Am) === "Am" && formatName(chordFromDegreeToken("5"), Am) === "Em");
A("d小调 6 → Bb（等大调 F 记降）", formatName(chordFromDegreeToken("6"), Dm) === "Bb");
A("c小调 5 → Gm（降表 pc7=G，曾错拼 G#）", formatName(chordFromDegreeToken("5"), { root: 0, minor: true }) === "Gm");
A("c小调 调内名行 1..7 = Cm Ddim Eb Fm Gm Ab Bb", ["Cm","Ddim","Eb","Fm","Gm","Ab","Bb"].every((n, i) => formatName(chordFromDegreeToken(String(i + 1)), { root: 0, minor: true }) === n));

console.log("== chordLib：罗马数字功能谱 ==");
{
	const P = (t, k) => chordParts(chordFromDegreeToken(t), "roman", k);
	A("C大调 1→I 4→IV 6m→vi（副行空）", (() => { const a = P("1", C), b = P("4", C), c = P("6m", C); return a.main === "I" && !a.sub && b.main === "IV" && c.main === "vi" && !c.sub; })());
	A("C大调 b7→bVII（变音前缀保留）", P("b7", C).main === "bVII");
	A("C大调 2m7→ii+7、1maj7→I+maj7", P("2m7", C).main === "ii" && P("2m7", C).sub === "7" && P("1maj7", C).main === "I" && P("1maj7", C).sub === "maj7");
	A("C大调 5/7→V+/vii（转位低音小写罗马）", P("5/7", C).main === "V" && P("5/7", C).sub === "/vii");
	A("a小调 1→i 2→ii dim 3→III 7→VII（小调调内）", (() => { const k = Am; return P("1", k).main === "i" && P("2", k).main === "ii" && P("2", k).sub === "dim" && P("3", k).main === "III" && !P("3", k).sub && P("7", k).main === "VII"; })());
	A("a小调 1maj7→I+maj7（显式质量不受调性影响）", P("1maj7", Am).main === "I" && P("1maj7", Am).sub === "maj7");
	A("G大调 5→V（移调只换音高不改级数）", P("5", G).main === "V");
	A("sus 族大写：5sus4→V+sus4", P("5sus4", C).main === "V" && P("5sus4", C).sub === "sus4");
	A("减七：1dim7→1dim7（数字）/ vii°7（罗马小写）/ pcs 减减七", (() => { const k = C; const c = { degree: 1, acc: 0, quality: "dim7", bass: null }; const r = { degree: 7, acc: 0, quality: "dim7", bass: null }; return formatInline(c, "degree", k) === "1dim7" && formatInline(r, "roman", k) === "vii°7" && eq(chordPcs(c, k).pcs, [0, 3, 6, 9]) && formatName(c, k) === "Cdim7"; })());
}

console.log("== chordLib：音名 → 级数 ==");
A("C大调 Am → 6m", eq(chordFromNameToken("Am", C), { degree: 6, acc: 0, quality: "m", bass: null }));
A("C大调 F → 4", eq(chordFromNameToken("F", C), { degree: 4, acc: 0, quality: "", bass: null }));
A("C大调 G7 → 5/7", eq(chordFromNameToken("G7", C), { degree: 5, acc: 0, quality: "7", bass: null }));
A("C大调 Bb → b7", eq(chordFromNameToken("Bb", C), { degree: 7, acc: -1, quality: "", bass: null }));
A("C大调 D/F# → 2/#4", formatDegree(chordFromNameToken("D/F#", C)) === "2/#4");
A("音名→级数→音名往返", ["Am", "F", "G7", "Bb", "Dm", "Em"].every(t => formatName(chordFromNameToken(t, C), C) === t));

console.log("== chordLib：和弦音高 ==");
A("C大调 1 的 pcs = C E G", eq(chordPcs(chordFromDegreeToken("1"), C).pcs, [0, 4, 7]));
A("C大调 7(dim) 的 pcs = B D F", eq(chordPcs(chordFromDegreeToken("7"), C).pcs, [2, 5, 11]));
A("5/7 的低音 = 7 度根音（G/B）", bassPc(chordFromDegreeToken("5/7"), C) === degreePc(7, 0, C));
A("裸级数取调内默认质量（C 大调 6 = Am）", formatName(chordFromDegreeToken("6"), C) === "Am" && eq(chordPcs(chordFromDegreeToken("6"), C).pcs, [0, 4, 9]));
A("无 bass 低音 = 根音", bassPc(chordFromDegreeToken("6m"), C) === 9);
A("chordMidi C3 = 48 基", eq(chordMidi(chordFromDegreeToken("1"), C, 3), [48, 52, 55]));
A("sameChord 判等", sameChord(chordFromDegreeToken("6m"), chordFromNameToken("Am", C)) && !sameChord(chordFromDegreeToken("6m"), chordFromDegreeToken("6")));
A("全 quality 有音程表", Object.keys(CHORD_INTERVALS).length >= 13);

console.log("== chordChartModel：模型 ==");
{
	const song = createSong("测试");
	A("新歌给满一行（4 小节 × 4 槽空位）", song.measures.length === 4 && song.measures.every(m => m.slots.length === 4 && m.slots.every(s => s.kind === "empty")));
	A("拍号改 3 裁槽", resizeMeasure(createMeasure(4), 3).slots.length === 3);
	A("拍号改 6 补槽且保留前槽", (() => { const m = { slots: [{ kind: "chord", chord: { degree: 1, acc: 0, quality: "", bass: null } }] }; const r = resizeMeasure(m, 6); return r.slots.length === 6 && r.slots[0].kind === "chord" && r.slots[5].kind === "empty"; })());
	A("末槽右移跨到下一小节", eq(moveCursor(song, { mi: 0, si: 3, half: null }, 0, 1), { mi: 1, si: 0, half: null }));
	const two = { measures: [createMeasure(4), createMeasure(4)] };
	A("光标右移跨小节", eq(moveCursor(two, { mi: 0, si: 3, half: null }, 0, 1), { mi: 1, si: 0, half: null }));
	A("光标左移跨小节", eq(moveCursor(two, { mi: 1, si: 0, half: null }, 0, -1), { mi: 0, si: 3, half: null }));
	A("光标上/下越界", moveCursor(two, { mi: 0, si: 0, half: null }, 0, -1) === null && moveCursor(two, { mi: 1, si: 3, half: null }, 0, 1) === null);
}

console.log("== voicing：按法不变量 ==");
// 不变量：按法所有音 ∈ 和弦音集；最低发声弦 pc = 低音；品距 ≤ 4；窗口合理
const checkVoicing = (token, key, label) => {
	const chord = chordFromDegreeToken(token);
	const { pcs } = chordPcs(chord, key);
	const v = voiceChord(chord, key);
	if (!v) { A(`${label}：有按法`, false, "null"); return null; }
	const set = new Set(pcs);
	A(`${label}：所有音 ∈ 和弦音集`, v.notes.every(nt => set.has(noteIdPc(nt.id))), v.notes.map(nt => `${nt.id}:${noteIdPc(nt.id)}`).join(" "));
	A(`${label}：最低发声弦 = 低音`, noteIdPc(v.notes[0].id) === bassPc(chord, key), `${v.notes[0].id}=${noteIdPc(v.notes[0].id)} 期望${bassPc(chord, key)}`);
	A(`${label}：品距 ≤ 4`, (v.hasOpen ? v.maxFret : v.maxFret - v.minFret) <= 4, `min${v.minFret} max${v.maxFret} open${v.hasOpen}`);
	A(`${label}：≥ 3 个发声弦`, v.notes.length >= 3, String(v.notes.length));
	A(`${label}：noteId 格式`, v.notes.every(nt => /^(o-s\d|f\d+-s\d)$/.test(nt.id)));
	return v;
};
const vC = checkVoicing("1", C, "C 开放");
A("C 用开放按法", vC && vC.shape === "open");
A("C 窗口含空弦区", vC && voicingWindow(vC).startFret === 0);
const vCm = checkVoicing("1m", C, "Cm 横按");
A("Cm 是横按（非开放）", vCm && vCm.shape !== "open" && vCm.minFret >= 1, vCm && `min=${vCm.minFret} shape=${vCm.shape}`);
checkVoicing("4m7", G, "G 调 Cm7");
checkVoicing("1/5", C, "C/G 转位");
checkVoicing("2/#4", C, "D/F# 斜杠");
checkVoicing("7", C, "Bdim 裸级数");
checkVoicing("1aug", C, "Caug 无表质量");
checkVoicing("6m7", G, "Em7");
checkVoicing("1", Dm, "Dm 调裸 1 = Dm");
checkVoicing("5/7", C, "G/B 斜杠");
checkVoicing("57sus4", C, "G7sus4 属七挂四");
// 移调一致性：同一和弦对象换 viewKey 求按法 → 音集整体平移
{
	const chord = chordFromDegreeToken("1");
	const v1 = voiceChord(chord, C);
	const v2 = voiceChord(chord, { root: 7, minor: false });
	const uniq = (arr) => [...new Set(arr)].sort((a, b) => a - b);
	const pcs1 = uniq(v2.notes.map(x => (noteIdPc(x.id) + 5) % 12));
	const pcs2 = uniq(v1.notes.map(x => noteIdPc(x.id)));
	A("移调后按法音集 = 原音集 + 7", eq(pcs1, pcs2), `${pcs1} vs ${pcs2}`);
}
// 窗口：Bm（A 型 2 品横按）窗口合理
{
	const v = voiceChord(chordFromDegreeToken("1m"), { root: 11, minor: false });
	const w = voicingWindow(v);
	A("Bm 横按窗口含把位且跨度 ≥ 4", w.startFret >= 1 && w.endFret - w.startFret >= 4, JSON.stringify(w));
}


console.log("== 播放引擎：展开反复/结尾 ==");
import { expandSong, buildEvents, buildPlayPlan } from "../src/utils/chartPlayback.js";
{
	const chT = (t) => chordFromDegreeToken(t);
	const M = (slots, extra) => ({ id: "m", section: null, lyrics: "", repeatStart: false, endBar: "single", house: null, slots, ...(extra || {}) });
	A("简单反复", eq(expandSong({ measures: [M([{}]), M([{}], { endBar: "repeatEnd" }), M([{}])] }), [0, 1, 0, 1, 2]));
	const housed = { measures: [M([{}]), M([{}], { house: 1, endBar: "repeatEnd" }), M([{}], { house: 2 }), M([{}], { endBar: "final" })] };
	A("第一/第二结尾（第一遍 1. → 回跳 → 跳过 1. 进 2.）", eq(expandSong(housed), [0, 1, 0, 2, 3]));
	const two = { measures: [M([{}], { endBar: "repeatEnd" }), M([{}], { endBar: "repeatEnd" }), M([{}])] };
	A("连续两段反复", eq(expandSong(two), [0, 0, 1, 1, 2]));
	const rs = { measures: [M([{}]), M([{}], { repeatStart: true }), M([{}], { endBar: "repeatEnd" }), M([{}])] };
	A("repeatStart 从标记处回跳", eq(expandSong(rs), [0, 1, 2, 1, 2, 3]));
	A("反复×3（repeatTimes）", eq(expandSong({ measures: [M([{}]), M([{}], { endBar: "repeatEnd", repeatTimes: 3 }), M([{}])] }), [0, 1, 0, 1, 0, 1, 2]));
	A("反复×4", eq(expandSong({ measures: [M([{}], { endBar: "repeatEnd", repeatTimes: 4 }), M([{}], { endBar: "final" })] }), [0, 0, 0, 0, 1]));
	const twoEnds = { measures: [
		M([{}], { repeatStart: true }), M([{}]), M([{}], { house: 1, endBar: "repeatEnd" }), M([{}], { house: 2 }),
		M([{}], { repeatStart: true }), M([{}]), M([{}], { house: 1, endBar: "repeatEnd" }), M([{}], { house: 2 }),
	] };
	A("两块连续的「反复+结尾」：第二块从第 1 遍重新起算（1. 不被跳过、:‖ 照常回跳）", eq(expandSong(twoEnds), [0, 1, 2, 0, 1, 3, 4, 5, 6, 4, 5, 7]));

	console.log("== 播放引擎：事件流 ==");
	const song1 = { timeSig: 4, bpm: 120, measures: [M([
		{ kind: "chord", chord: chT("1") }, { kind: "chord", chord: chT("1") }, { kind: "hold" },
		{ kind: "chord", chord: chT("5"), split: [{ kind: "chord", chord: chT("5") }, { kind: "chord", chord: chT("4") }] }
	])] };
	const evs = buildEvents(song1);
	A("同和弦合并 + hold 并入", evs[0].type === "chord" && evs[0].beats === 3, JSON.stringify(evs.map(e => [e.type, e.beats])));
	A("拆分半拍事件", evs.length === 3 && evs[1].beats === 0.5 && evs[2].beats === 0.5 && evs[2].half === 1, JSON.stringify(evs.map(e => [e.type, e.beats, e.half])));

	console.log("== 播放引擎：播放计划 ==");
	const plan = buildPlayPlan({ timeSig: 4, bpm: 120, measures: [M([{ kind: "chord", chord: chT("1") }, { kind: "empty" }])] }, C);
	A("计划 2 事件且总时长=2 拍", plan.items.length === 2 && Math.abs(plan.totalMs - 1000) < 1, String(plan.totalMs));
	A("和弦事件有按法与点火", !!plan.items[0].voicing && plan.items[0].plan.length >= 2);
	A("空槽事件无和弦", !plan.items[1].chord);

	console.log("== 播放引擎：八分拍（6/8） ==");
	// 交替和弦防同和弦合并（合并后 beatPos 恒 0，测不了逐槽强位）
	const waltz68 = { timeSig: 6, timeSigUnit: 8, bpm: 120, measures: [M([1, 5, 1, 5, 1, 5].map(d => ({ kind: "chord", chord: chT(String(d)), rhythm: "waltz" })))] };
	const plan68 = buildPlayPlan(waltz68, C);
	// ♩=120 → 四分 500ms，八分槽 250ms：6 槽一小节 = 1500ms
	A("6/8 一小节 6 事件总时长 1500ms", plan68.items.length === 6 && Math.abs(plan68.totalMs - 1500) < 1, String(plan68.totalMs));
	// 华尔兹复拍感：八分槽强位 0、3 给低音（第二点火项 delay 30），弱槽纯扫弦（delay 14）
	const d68 = (si) => plan68.items[si].plan[1] ? plan68.items[si].plan[1].delayMs : null;
	A("华尔兹 6/8 强位 0、3（3+3 复拍）", d68(0) === 30 && d68(3) === 30 && d68(1) === 14 && d68(2) === 14 && d68(4) === 14 && d68(5) === 14, JSON.stringify([0, 1, 2, 3, 4, 5].map(d68)));
	const waltz44 = { timeSig: 4, bpm: 120, measures: [M([1, 5, 1, 5].map(d => ({ kind: "chord", chord: chT(String(d)), rhythm: "waltz" })))] };
	const d44 = buildPlayPlan(waltz44, C).items.map(it => it.plan[1].delayMs);
	A("华尔兹 4/4 强位仍只 0（缺省单位回归）", eq(d44, [30, 14, 14, 14]), JSON.stringify(d44));

	console.log("== 动图 clip 生成 ==");
	const { buildSongClip } = await import("../src/utils/chartFrames.js");
	const clipSong = { name: "送别片段", key: C, timeSig: 4, bpm: 80, enharmonic: 1, colorScheme: "navy",
		measures: [M([{ kind: "chord", chord: chT("1") }, { kind: "chord", chord: chT("4") }, { kind: "chord", chord: chT("1") }, { kind: "chord", chord: chT("5") }])] };
	const built = buildSongClip(clipSong, C);
	const clip = built && built.clip;
	A("4 和弦 4 帧", clip.frames.length === 4 && clip.transitions.length === 3);
	A("帧数据形状（type/color/visibility）", clip.frames.every(f => Object.values(f.data).every(d => d.type === "note" && d.color && typeof d.color === "object" && d.visibility === "visible")));
	A("出生色随帧位变化", (() => { const c0 = Object.values(clip.frames[0].data)[0].color.custom, c3 = Object.values(clip.frames[3].data)[0].color.custom; return c0 !== c3; })());
	A("每帧有 frameTint", clip.frames.every(f => f.frameTint && f.frameTint.custom));
	A("品窗有效", clip.frames.every(f => f.endFret > f.startFret && f.startFret >= 0 && f.endFret <= 15));
	A("帧内音符带 noteId 品窗一致", clip.frames.every(f => Object.keys(f.data).every(id => /^(o-s\d|f\d+-s\d)$/.test(id))));
}

// ===== 变化音（alt）与新质量：maj9/m9/m7-5/dim7 + 7b9b13 这类叠加 =====
console.log("== chordLib：变化音与新质量 ==");
{
	const { chordPcs, chordMidi, formatDegree, formatInline, formatName, formatChord, sameChord, chordFromDegreeToken, ALT_ORDER, sus4Quality } =
		await import("../src/utils/chordLib.js");
	const c7b9b13 = { degree: 5, acc: 0, quality: "7", alt: ["b9", "b13"], bass: null };
	const pcs = chordPcs(c7b9b13, C);
	A("7b9b13 的 pcs（G=B D F Ab Eb，含 b9=8、b13=3）", eq(pcs.pcs, [2, 3, 5, 7, 8, 11]), JSON.stringify(pcs.pcs));
	A("midi 含变化音（b9=+13、b13=+20）", (() => { const m = chordMidi(c7b9b13, C); return m.includes(68) && m.includes(75) && m.length === 6; })());
	A("formatDegree 带变化音", formatDegree(c7b9b13) === "57b9b13");
	A("行内记号 57b9b13", formatInline(c7b9b13, "degree", C) === "57b9b13");
	A("音名记号 G7b9b13", formatName(c7b9b13, C) === "G7b9b13");
	A("罗马数字副行带变化音", formatChord(c7b9b13, "roman", C).includes("b9b13"));
	A("alt 规范序（乱序输入按 ALT_ORDER 输出）", formatDegree({ ...c7b9b13, alt: ["b13", "b9"] }) === "57b9b13");
	A("sameChord 区分变化音", sameChord({ degree: 5, quality: "7" }, { degree: 5, quality: "7", alt: ["b9"] }) === false
		&& sameChord(c7b9b13, { degree: 5, acc: 0, quality: "7", alt: ["b9", "b13"], bass: null }));
	A("maj9/m9/m7-5/dim7 的 pcs", eq(chordPcs({ degree: 1, quality: "maj9" }, C).pcs, [0, 2, 4, 7, 11])
		&& eq(chordPcs({ degree: 2, quality: "m9" }, C).pcs, [0, 2, 4, 5, 9])
		&& eq(chordPcs({ degree: 2, quality: "m7-5" }, C).pcs, [0, 2, 5, 8])
		&& eq(chordPcs({ degree: 7, quality: "dim7" }, C).pcs, [2, 5, 8, 11]));
	A("行内记号 2m9 / 1maj9 / 2m7-5", formatInline({ degree: 2, quality: "m9" }, "degree", C) === "2m9"
		&& formatInline({ degree: 1, quality: "maj9" }, "degree", C) === "1maj9"
		&& formatInline({ degree: 2, quality: "m7-5" }, "degree", C) === "2m7-5");
	A("token 解析认 m7-5", eq(chordFromDegreeToken("2m7-5"), { degree: 2, acc: 0, quality: "m7-5", bass: null }));
	A("ALT_ORDER 覆盖 11 种（自然在前、变音随后）", eq(ALT_ORDER, ["b5", "#5", "9", "b9", "#9", "11", "b11", "#11", "13", "b13", "#13"]));
	// 记号结构化分解（UI 把级数装框用）：级数 / 质量后缀 / 转位 三段互不粘连
	const { chordSignParts } = await import("../src/utils/chordLib.js");
	A("signParts：57b9b13 分层", eq(chordSignParts(c7b9b13, "degree", C), { degree: "5", suffix: "7b9b13", bass: "" }));
	A("signParts：转位低音单列", eq(chordSignParts({ degree: 5, acc: 0, quality: "7", bass: { degree: 7, acc: 0 } }, "degree", C),
		{ degree: "5", suffix: "7", bass: "/7" }));
	A("signParts：三和弦/纯级数/变音级", chordSignParts({ degree: 6, acc: 0, quality: "m", bass: null }, "degree", C).suffix === "m"
		&& chordSignParts({ degree: 1, acc: 0, quality: "", bass: null }, "degree", C).suffix === ""
		&& chordSignParts({ degree: 3, acc: -1, quality: "", bass: null }, "degree", C).degree === "b3");
	A("signParts：maj7 用全称后缀、罗马/音名模式", chordSignParts({ degree: 4, acc: 0, quality: "maj7", bass: null }, "degree", C).suffix === "maj7"
		&& chordSignParts({ degree: 5, acc: 0, quality: "7", bass: null }, "roman", C).degree === "V"
		&& chordSignParts({ degree: 5, acc: 0, quality: "7", bass: null }, "name", C).degree === "G"
		&& chordSignParts({ degree: 5, acc: 0, quality: "7", bass: null }, "name", C).suffix === "7");
		A("自然变化音 pcs：C7(9,13)", eq(chordPcs({ degree: 1, quality: "7", alt: ["9", "13"] }, C).pcs, [0, 2, 4, 7, 9, 10]));
		A("b5/#5 pcs：C7b5 / C7#5", eq(chordPcs({ degree: 1, quality: "7", alt: ["b5"] }, C).pcs, [0, 4, 6, 10])
			&& eq(chordPcs({ degree: 1, quality: "7", alt: ["#5"] }, C).pcs, [0, 4, 8, 10]));
		A("显示规则：一律直连（完整精确）", formatDegree({ degree: 5, acc: 0, quality: "7", bass: null, alt: ["b9", "b13"] }) === "57b9b13"
			&& formatDegree({ degree: 5, acc: 0, quality: "7", bass: null, alt: ["9", "13"] }) === "57913"
			&& formatDegree({ degree: 5, acc: 0, quality: "7", bass: null, alt: ["b9", "13"] }) === "57b913"
			&& formatDegree({ degree: 5, acc: 0, quality: "7", bass: null, alt: ["9", "b9", "b13"] }) === "579b9b13");
		A("强力和弦 5：pcs 与记号", eq(chordPcs({ degree: 1, quality: "5" }, C).pcs, [0, 7])
			&& formatInline({ degree: 1, acc: 0, quality: "5", bass: null }, "degree", C) === "15");
		A("属七挂四 7sus4：pcs = 1 4 5 ♭7（无三音）", eq(chordPcs({ degree: 5, quality: "7sus4" }, C).pcs, [0, 2, 5, 7]),
			JSON.stringify(chordPcs({ degree: 5, quality: "7sus4" }, C).pcs));
		A("7sus4 三模式显示与 token 往返",
			formatName({ degree: 5, quality: "7sus4" }, C) === "G7sus4"
			&& formatDegree({ degree: 5, quality: "7sus4" }) === "57sus4"
			&& formatInline({ degree: 5, quality: "7sus4" }, "degree", C) === "57sus4"
			&& formatChord({ degree: 5, quality: "7sus4" }, "roman", C) === "V 7sus4"
			&& chordSignParts({ degree: 5, quality: "7sus4" }, "degree", C).suffix === "7sus4"
			&& eq(chordFromDegreeToken("57sus4"), { degree: 5, acc: 0, quality: "7sus4", bass: null })
			&& eq(chordFromNameToken("G7sus4", C), { degree: 5, acc: 0, quality: "7sus4", bass: null }));
		A("sus4 叠加：7 → 7sus4、9 → 9sus4，其余仍 sus4",
			sus4Quality("7") === "7sus4" && sus4Quality("9") === "9sus4"
			&& sus4Quality("") === "sus4" && sus4Quality("m7") === "sus4" && sus4Quality("7sus4") === "sus4");
}

// 工程文件（.fbchart）往返：MusicXML 装不下的应用私有状态必须一个不丢
console.log("== chartPack：工程文件往返 ==");
{
	const { packChart, unpackChart, unpackChartBundle, chartShareCode, isChartPack, compactChart, packChartsBundle, isChartsBundle, unpackChartsBundle } = await import("../src/utils/chartPack.js");
	// 造一首把应用里所有字段都用上的谱子（含配图/标色/节奏型/反复/结尾/谱中转调/质量记忆）
	const s = createSong("往返测试");
	s.key = { root: 6, letter: 4, acc: -1, minor: false }; // Gb 大调（含 letter/acc，往返不丢）
	s.timeSig = 3; s.bpm = 88; s.display = "name"; s.enharmonic = -1; s.rowsPerLine = 3; s.colorScheme = "crimson";
	s.qualityMemory = { "1": "M7", "4": "m7" };
	s.figOpts = { ...s.figOpts, mode: "hover", orientation: "v", size: 176 }; // 展示设置(每谱一份)取非默认值,验证随谱往返
	s.measures = [];
	const qs = ["", "M", "m", "7", "M7", "m7", "maj7", "sus4", "dim", "aug", "m7b5"];
	for (let i = 0; i < 24; i++) {
		const m = createMeasure(3);
		m.section = i === 0 ? "主歌1" : i === 8 ? "副歌" : null;
		m.lyrics = i < 4 ? `歌词${i}` : "";
		m.lyricsBold = i === 0 ? [[0, 2]] : undefined;
		m.repeatStart = i === 8;
		m.endBar = i === 23 ? "final" : i === 15 ? "repeatEnd" : i === 5 ? "double" : "single";
	m.house = i === 16 ? 1 : null;
	if (i === 17) m.houseEnd = true;
		if (i === 15) m.repeatTimes = 3;
		if (i === 12) { m.keyRoot = 2; m.keyMinor = false; }
		m.tint = i % 3 === 0 ? "blue" : null;
		m.slots = m.slots.map((_, si) => {
			if (i === 20 && si === 0) return { kind: "rest" };
			if (i === 20 && si === 1) return { kind: "hold", fig: { custom: "延音上的图" } };
			if (i === 18 && si === 0) {
				// 与 toggleSplit 产物同形：split[0] 就是正拍本身，fig 槽位与 split[0] 同有
				const d = { kind: "chord", chord: { degree: 1, acc: 0, quality: "M7", bass: null }, fig: { custom: "正半拍图" } };
				return { ...d, split: [{ ...d }, { kind: "chord", chord: { degree: 5, acc: 0, quality: "7", bass: { degree: 3, acc: 0 } } }] };
			}
			if (i === 19 && si === 0) return { kind: "chord", chord: { degree: 2, acc: 0, quality: "m7", bass: null }, split: [{ kind: "chord", chord: { degree: 2, acc: 0, quality: "m7", bass: null } }, { kind: "empty" }] };
			const u = { kind: "chord", chord: { degree: (si + i) % 7 + 1, acc: i % 5 === 0 ? -1 : 0, quality: qs[(si * 3 + i) % qs.length], bass: si === 2 ? { degree: 4, acc: -1 } : null } };
			if (i % 6 === 1 && si === 1) u.rhythm = "ballad";
			if (i < 2) u.image = { kind: "board", frame: { startFret: 1, endFret: 6, notes: [{ noteId: "o-s0", s: 0, f: 1 }], visibility: [true, false] } };
			if (i === 2) u.image = { kind: "clip", id: "clip-xyz" };
			if (i === 3 && si === 0) u.fig = { data: { "o-s0": { type: "note", color: { name: "navy", custom: null }, color2: null, visibility: "visible" } }, startFret: 1, endFret: 5, rootNote: 9 };
			if (i === 4 && si === 0) u.fig = { custom: "旧版手绘", notes: [1, 2, 3] };
			return u;
		});
		s.measures.push(m);
	}
	// 归一化：可选键取 null 与不存在在应用里等价（如清除标色留下的 tint:null），比较时统一抹平
	const norm = (v) => {
		if (Array.isArray(v)) return v.map(norm);
		if (v && typeof v === "object") {
			const o = {};
			for (const k of Object.keys(v)) {
				if (v[k] === null || v[k] === undefined) continue;
				o[k] = norm(v[k]);
			}
			return o;
		}
		return v;
	};
	const deepDiff = (a, b, path = "", out = []) => {
		if (JSON.stringify(norm(a)) === JSON.stringify(norm(b))) return out;
		if (out.length > 8) return out;
		const both = a && b && typeof a === "object" && typeof b === "object";
		if (!both) { out.push(path || "(根)"); return out; }
		const ka = Object.keys(a), kb = Object.keys(b);
		for (const k of ka) if (!kb.includes(k)) out.push(`${path}.${k} 往返后消失`);
		for (const k of kb) if (!ka.includes(k)) out.push(`${path}.${k} 往返后多出`);
		for (const k of ka) if (kb.includes(k)) deepDiff(a[k], b[k], `${path}.${k}`, out);
		return out;
	};

	const packed = packChart(s);
	const back = unpackChart(packed);
	// updatedAt 按设计取导入时刻，不参与比较
	const dropTs = (o) => { delete o.updatedAt; return o; };
	delete s.updatedAt; delete back.updatedAt;
	const diffs = deepDiff(s, back);
	A("工程文件往返无差异", diffs.length === 0, diffs.join(" / "));
	A("调拼写往返:letter/acc 不丢(Gb)", back.key?.letter === 4 && back.key?.acc === -1);
	A("分享码往返无差异", deepDiff(s, dropTs(unpackChart(chartShareCode(s)))).length === 0);
	A("裸紧凑 JSON 往返无差异", deepDiff(s, dropTs(unpackChart(JSON.stringify(compactChart(s))))).length === 0);
	// 手动换行标记（N 标签）随谱往返：分享码与工程文件两条路都要带上
	s.measures[5].lineBreak = true;
	A("换行标记随分享码往返", unpackChart(chartShareCode(s)).measures[5].lineBreak === true);
	A("换行标记随工程文件往返", unpackChart(packChart(s)).measures[5].lineBreak === true);
	delete s.measures[5].lineBreak;
	A("展示设置随谱往返(非默认值 hover/v/176)", back.figOpts?.mode === "hover" && back.figOpts?.orientation === "v" && back.figOpts?.size === 176);
	// 批量工程包：外壳 JSON + 逐首完整工程文本——批量导出/导入与单首同一套保真
	const s2 = createSong("第二首");
	const btext = packChartsBundle([s, s2]);
	A("批量包:识别为包且不误判单曲/杂文本", isChartsBundle(btext) && !isChartsBundle(packed) && !isChartsBundle("不是包"));
	const backs = unpackChartsBundle(btext);
	A("批量包:两首且首曲逐字段无差异", backs.length === 2 && deepDiff(s, dropTs(backs[0].song)).length === 0);
	A("批量包:第二曲独立成曲(名/默认展示设置)", backs[1].song.name === "第二首" && backs[1].song.figOpts?.mode === "inline");
	// saveCharts（批量导入的落盘）：同一批内重复内容去重（同 id 同内容不重复入库）；node 下缓存可同步读回
	const { saveCharts, loadCharts } = await import("../src/utils/chordChartModel.js");
	const savedOut = saveCharts([s2, s2]);
	A("批量保存:同批去重且缓存可同步读回", savedOut.length === 1 && savedOut[0].name === "第二首" && loadCharts().some(c => c.name === "第二首"));
	A("配图被带上（board）", back.measures[0].slots[0].image?.kind === "board" && !!back.measures[0].slots[0].image.frame);
	A("配图被带上（clip）", back.measures[2].slots[0].image?.id === "clip-xyz");
	A("小节标色被带上", back.measures[0].tint === "blue");
	A("反复遍数被带上", back.measures[15].repeatTimes === 3);
	A("休止/延音不被压成空拍", back.measures[20].slots[0].kind === "rest" && back.measures[20].slots[1].kind === "hold");
	A("节奏型被带上", back.measures[7].slots[1].rhythm === "ballad");
	A("质量记忆被带上", back.qualityMemory?.["1"] === "M7");
	A("歌词加粗区间被带上", JSON.stringify(back.measures[0].lyricsBold) === "[[0,2]]");
	// 加粗区间纯逻辑（ChordChartView Ctrl+B 同款）
	{
		const { toggleBoldRange, normalizeBoldRanges } = await import("../src/utils/chordChartModel.js");
		A("加粗:添加并合并重叠", JSON.stringify(toggleBoldRange([[0, 2]], 1, 4)) === "[[0,4]]");
		A("加粗:整段已粗则去粗", JSON.stringify(toggleBoldRange([[1, 3]], 1, 3)) === "[]");
		A("加粗:中段去粗分割保留两端", JSON.stringify(toggleBoldRange([[0, 4]], 1, 3)) === "[[0,1],[3,4]]");
		A("加粗:部分粗+未粗 → 并粗", JSON.stringify(toggleBoldRange([[0, 2]], 1, 4)) === "[[0,4]]");
		A("加粗:越界裁剪+去空", JSON.stringify(normalizeBoldRanges([[2, 9], [5, 3]], 5)) === "[[2,5]]");
		A("加粗:零宽无效", JSON.stringify(toggleBoldRange([], 2, 2, 5)) === "[]");
	}
	A("谱中转调被带上", back.measures[12].keyRoot === 2 && back.measures[12].keyMinor === false);
	A("拍级指法图被带上（帧规范形）", deepDiff(back.measures[3].slots[0].fig, s.measures[3].slots[0].fig).length === 0,
		deepDiff(back.measures[3].slots[0].fig, s.measures[3].slots[0].fig).join(" / "));
	A("拍级指法图被带上（未知形状原样）", deepDiff(back.measures[4].slots[0].fig, s.measures[4].slots[0].fig).length === 0);
	A("延音拍上的指法图被带上", deepDiff(back.measures[20].slots[1].fig, s.measures[20].slots[1].fig).length === 0);
	A("反拍正半拍的指法图被带上", deepDiff(back.measures[18].slots[0].split[0].fig, s.measures[18].slots[0].split[0].fig).length === 0);
	A("反拍拆分带低音往返", eq(back.measures[18].slots[0].split[1].chord.bass, { degree: 3, acc: 0 }));
	A("显示设置（记谱/等音/每行/色系）", back.display === "name" && back.enharmonic === -1 && back.rowsPerLine === 3 && back.colorScheme === "crimson");
	A("小节 id 保持（React key 稳定）", back.measures.every((m, i) => m.id === s.measures[i].id));
	const size = Buffer.byteLength(packed, "utf8");
	A("工程文件体积 < 6KB（24 小节满谱）", size < 6144, `${size} B`);
	A("isChartPack 认工程文件与分享码", isChartPack(packed) && isChartPack(chartShareCode(s)));
	A("isChartPack 不误认 MusicXML", !isChartPack('<?xml version="1.0"?><score-partwise><part/></score-partwise>'));

	// 拍单位（6/8）：tu 仅非默认才存——旧包/旧分享码无 tu 解码回 4
	const s68 = createSong("六八拍往返");
	s68.timeSig = 6; s68.timeSigUnit = 8;
	A("拍单位 6/8 随分享码往返", (() => { const b = unpackChart(chartShareCode(s68)); return b.timeSig === 6 && b.timeSigUnit === 8; })());
	A("拍单位 6/8 随工程文件往返", unpackChart(packChart(s68)).timeSigUnit === 8);
	A("无 tu 的包解码回四分拍（旧包兼容）", unpackChart(chartShareCode({ ...s68, timeSigUnit: 4 })).timeSigUnit === 4);

	// ===== 动图配图内嵌：只存 id 的话换台机器就是悬空引用 =====
	console.log("== chartPack：动图配图内嵌 ==");
	const { buildSongClip } = await import("../src/utils/chartFrames.js");
	const chT2 = (t) => chordFromDegreeToken(t);
	const M2 = (slots) => ({ id: "m-" + Math.random().toString(36).slice(2, 6), section: null, lyrics: "", repeatStart: false, endBar: "single", house: null, slots });
	const clipSong = { name: "动图源", key: C, timeSig: 4, bpm: 80, enharmonic: 1, colorScheme: "navy",
		measures: [M2([{ kind: "chord", chord: chT2("1") }, { kind: "chord", chord: chT2("4") }, { kind: "chord", chord: chT2("5") }, { kind: "chord", chord: chT2("6m") }]),
			M2([{ kind: "chord", chord: chT2("2m") }, { kind: "chord", chord: chT2("5") }, { kind: "chord", chord: chT2("1") }, { kind: "chord", chord: chT2("4") }])] };
	const realClip = buildSongClip(clipSong, C).clip; // 8 帧 + 过渡，真实形状
	// 给谱子挂上：一个真 clip 引用 + 一个 board 帧（字段带全：frameTint/displayMode/rootNote/visibility）
	const withMedia = JSON.parse(JSON.stringify(s));
	withMedia.measures[0].slots[0].image = { kind: "clip", id: realClip.id };
	withMedia.measures[0].slots[1].image = { kind: "clip", id: "clip-xyz" }; // 本机没有的引用：保持原样不崩
	withMedia.measures[0].slots[2].image = { kind: "board", frame: {
		data: { "f1-s3": { type: "note", color: { name: "navy", custom: "rgb(204, 224, 250)" }, color2: null, visibility: "visible" },
			"o-s0": { type: "note", color: { name: "gold", custom: "rgb(243, 186, 98)" }, color2: { name: "blue", custom: "rgb(61, 139, 255)" }, visibility: "transparent" } },
		startFret: 0, endFret: 12, enharmonic: 1, displayMode: "note", rootNote: 0, visibility: "transparent",
		frameTint: { name: "navy", custom: "rgb(204, 224, 250)" } } };
	const mediaPacked = packChart(withMedia, { clips: [realClip] });
	const bundle = unpackChartBundle(mediaPacked);
	const clipBack = bundle.clips.find(c => c.id === realClip.id);
	A("内嵌 clip 随文件带回", !!clipBack);
	A("clip 深比较一致（帧/过渡/名字/时间戳）", clipBack && deepDiff(realClip, clipBack).length === 0,
		clipBack ? deepDiff(realClip, clipBack).join(" / ") : "missing");
	A("帧数与过渡数不缩水", clipBack && clipBack.frames.length === realClip.frames.length && clipBack.transitions.length === realClip.transitions.length);
	A("音符颜色逐字段还原", (() => {
		const f0 = clipBack.frames[0], r0 = realClip.frames[0];
		const id0 = Object.keys(r0.data)[0];
		return JSON.stringify(f0.data[id0]) === JSON.stringify(r0.data[id0]);
	})());
	A("board 帧整帧还原（含 frameTint/color2/各元数据）", (() => {
		const orig = withMedia.measures[0].slots[2].image.frame;
		const back = unpackChartBundle(packChart(withMedia, { clips: [realClip] })).song.measures[0].slots[2].image.frame;
		return JSON.stringify(back) === JSON.stringify(orig);
	})());
	A("本机没有的 clip 引用原样保留（不虚构数据）", bundle.song.measures[0].slots[1].image?.id === "clip-xyz");
	A("谱体本身往返仍一致（含新配图字段）", (() => {
		const b2 = unpackChartBundle(packChart(withMedia, { clips: [realClip] })).song;
		delete withMedia.updatedAt; delete b2.updatedAt;
		return deepDiff(withMedia, b2).length === 0;
	})());
	// raw 兜底：clip 带未知顶层键 / 帧带未知字段 → 原样保存，不丢
	const weirdClip = { ...JSON.parse(JSON.stringify(realClip)), futureField: { a: 1 } };
	const weirdBack = unpackChartBundle(packChart(withMedia, { clips: [weirdClip] })).clips.find(c => c.id === realClip.id);
	A("未知字段的 clip 原样带回（raw 兜底）", weirdBack && JSON.stringify(weirdBack.futureField) === '{"a":1}' && deepDiff(weirdClip, weirdBack).length === 0);
	// 尺寸：内嵌 8 帧动图 + board 帧之后的真实增量
	const noMediaSize = Buffer.byteLength(packed, "utf8");
	const mediaSize = Buffer.byteLength(mediaPacked, "utf8");
	console.log(`   尺寸：纯谱 ${noMediaSize} B → +8帧动图×1 +board×1 +悬空引用 = ${mediaSize} B（内嵌增量 ${(mediaSize - noMediaSize)} B）`);
	A("版本过新时报错而不是静默出错谱", (() => {
		const bad = JSON.stringify({ ...compactChart(s), v: 99 });
		try { unpackChart(bad); return false; } catch (e) { return /版本/.test(e.message); }
	})());
	A("空/垃圾输入报错", (() => {
		let ok = 0;
		for (const bad of ["", "   ", "这不是工程文件"]) { try { unpackChart(bad); } catch (e) { ok++; } }
		return ok === 3;
	})());

	// 变化音随工程文件往返（extras 追加式编码，与旧文件互相兼容）
	const altSong = JSON.parse(JSON.stringify(s));
	altSong.measures[0].slots[1] = { kind: "chord", chord: { degree: 5, acc: 0, quality: "7", bass: null, alt: ["b9", "b13"] } };
	altSong.measures[0].slots[2] = { kind: "chord", chord: { degree: 2, acc: 0, quality: "m7-5", bass: null } };
	const altBack = unpackChart(packChart(altSong, { clips: [realClip] }));
	A("变化音随工程文件往返", eq(altBack.measures[0].slots[1].chord.alt, ["b9", "b13"]));
	A("新质量 m7-5 随工程文件往返", altBack.measures[0].slots[2].chord.quality === "m7-5");
	// MusicXML <degree> 往返：7b9b13 进出一致；新质量 kind 映射往返
	const { exportMusicXml, importMusicXml } = await import("../src/utils/musicxmlChart.js");
	const altXmlSong = { ...altSong, key: C, measures: altSong.measures.map((m, i) => i === 0 ? { ...m, slots: m.slots.slice(0, 3) } : m) };
	const altXml = exportMusicXml(altXmlSong, () => C);
	A("导出 XML 带 <degree>", altXml.includes("<degree-value>9</degree-value>") && altXml.includes("<degree-alter>-1</degree-alter>"));
	const altXmlBack = importMusicXml(altXml, "x");
	A("MusicXML degree 往返还原 alt", eq(altXmlBack.measures[0].slots[1]?.chord?.alt, ["b9", "b13"]), JSON.stringify(altXmlBack.measures[0].slots[1]?.chord));
	const natXmlSong = { ...altXmlSong, measures: altXmlSong.measures.map((m, i) => i === 0
		? { ...m, slots: [{ kind: "chord", chord: { degree: 5, acc: 0, quality: "7", bass: null, alt: ["9", "13"] } }, { kind: "chord", chord: { degree: 5, acc: 0, quality: "7", bass: null, alt: ["b5", "#9"] } }, { kind: "empty" }, { kind: "empty" }] } : m) };
	const natXmlBack = importMusicXml(exportMusicXml(natXmlSong, () => C), "x");
	A("自然音级/五音层经 MusicXML 往返", eq(natXmlBack.measures[0].slots[0]?.chord?.alt, ["9", "13"])
		&& eq(natXmlBack.measures[0].slots[1]?.chord?.alt, ["b5", "#9"]),
		JSON.stringify([natXmlBack.measures[0].slots[0]?.chord?.alt, natXmlBack.measures[0].slots[1]?.chord?.alt]));
	const rtXmlSong = { ...altXmlSong, measures: altXmlSong.measures.map((m, i) => i === 0 ? { ...m, endBar: "repeatEnd", repeatTimes: 3 } : m) };
	const rtXml = exportMusicXml(rtXmlSong, () => C);
	A("MusicXML 导出反复 times 属性", rtXml.includes('<repeat direction="backward" times="3"/>'));
	const rtXmlBack = importMusicXml(rtXml, "rt");
	A("MusicXML 导入认 times 遍数", rtXmlBack.measures[0].endBar === "repeatEnd" && rtXmlBack.measures[0].repeatTimes === 3);
	const qOnlySong = { ...altXmlSong, measures: altXmlSong.measures.map((m, i) => i === 0
		? { ...m, slots: [{ kind: "chord", chord: { degree: 1, acc: 0, quality: "maj9", bass: null } }, { kind: "chord", chord: { degree: 2, acc: 0, quality: "m7-5", bass: null } }, { kind: "chord", chord: { degree: 7, acc: 0, quality: "dim7", bass: null } }, { kind: "empty" }] } : m) };
	const qXmlBack = importMusicXml(exportMusicXml(qOnlySong, () => C), "x");
	A("maj9/m7-5/dim7 经 MusicXML kind 往返",
		qXmlBack.measures[0].slots[0]?.chord?.quality === "maj9"
		&& qXmlBack.measures[0].slots[1]?.chord?.quality === "m7-5"
		&& qXmlBack.measures[0].slots[2]?.chord?.quality === "dim7",
		JSON.stringify(qXmlBack.measures[0].slots.slice(0, 3).map(x => x?.chord?.quality)));
	// 八分拍（6/8）：导出 beat-type 8 + divisions 4（反拍十六分装得下）；导入认 beat-type 8
	const M68 = (slots) => ({ id: "m68", section: null, lyrics: "", repeatStart: false, endBar: "single", house: null, slots });
	const xml68Song = { name: "六八", key: C, timeSig: 6, timeSigUnit: 8, bpm: 120, enharmonic: 1,
		measures: [M68([
			{ kind: "chord", chord: chordFromDegreeToken("1") },
			{ kind: "chord", chord: chordFromDegreeToken("4") },
			{ kind: "chord", chord: chordFromDegreeToken("5"), split: [{ kind: "chord", chord: chordFromDegreeToken("5") }, { kind: "chord", chord: chordFromDegreeToken("6m") }] },
			{ kind: "empty" }, { kind: "empty" }, { kind: "empty" }
		])] };
	const xml68 = exportMusicXml(xml68Song, () => C);
	A("6/8 导出 beat-type 8 + divisions 4", xml68.includes("<divisions>4</divisions>") && xml68.includes("<beats>6</beats><beat-type>8</beat-type>"));
	A("6/8 槽=八分、反拍=十六分", xml68.includes("<duration>2</duration><type>eighth</type>") && xml68.includes("<duration>1</duration><type>16th</type>"));
	const back68x = importMusicXml(xml68, "x");
	A("6/8 导入还原拍数与单位", back68x.timeSig === 6 && back68x.timeSigUnit === 8);
	A("6/8 和弦落八分槽、反拍归半槽", back68x.measures[0].slots[0]?.chord?.degree === 1 && back68x.measures[0].slots[1]?.chord?.degree === 4
		&& back68x.measures[0].slots[2]?.split?.[0]?.chord?.degree === 5 && back68x.measures[0].slots[2]?.split?.[1]?.chord?.degree === 6,
		JSON.stringify(back68x.measures[0].slots));
	// 外部 6/8 文件（十六分推进制造半槽落点）→ 和弦按八分槽落位
	const ext68 = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>x</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time></attributes><harmony><root><root-step>C</root-step></root><kind>major</kind></harmony><note><rest/><duration>0.5</duration><type>16th</type></note><harmony><root><root-step>F</root-step></root><kind>major</kind></harmony><note><rest/><duration>0.5</duration><type>16th</type></note><harmony><root><root-step>G</root-step></root><kind>major</kind></harmony><note><rest/><duration>4</duration><type>half</type></note></measure></part></score-partwise>`;
	const ext68Back = importMusicXml(ext68, "ext");
	A("外部 6/8：首槽 C、十六分位 F 归反拍、次槽 G", ext68Back.timeSig === 6 && ext68Back.timeSigUnit === 8
		&& ext68Back.measures[0].slots[0]?.split?.[0]?.chord?.degree === 1 && ext68Back.measures[0].slots[0]?.split?.[1]?.chord?.degree === 4
		&& ext68Back.measures[0].slots[1]?.chord?.degree === 5,
		JSON.stringify(ext68Back.measures[0].slots));
	// 外部软件（MuseScore 等）的歌词写在 <note><lyric><text>（自家导出的在方向词里）：两条都要认
	const extLyrXml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>x</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes><harmony><root><root-step>C</root-step></root><kind>major</kind></harmony><note><rest/><duration>2</duration><type>quarter</type></note><harmony><root><root-step>G</root-step></root><kind>major</kind></harmony><note><rest/><duration>2</duration><type>quarter</type><lyric number="1"><text>一</text></lyric></note><harmony><root><root-step>A</root-step></root><kind>minor</kind></harmony><note><rest/><duration>2</duration><type>quarter</type><lyric number="1"><text>二</text></lyric></note><note><rest/><duration>2</duration><type>quarter</type></note></measure></part></score-partwise>`;
	const extLyrBack = importMusicXml(extLyrXml, "ext");
	A("外部 MusicXML <lyric> 歌词导入", extLyrBack?.measures?.[0]?.lyrics === "一 二", JSON.stringify(extLyrBack?.measures?.[0]?.lyrics));
	A("自家 MusicXML 歌词往返保留", importMusicXml(exportMusicXml({ ...altXmlSong, measures: altXmlSong.measures.map((m, i) => i === 0 ? { ...m, lyrics: "词 甲 乙" } : m) }, () => C), "x").measures[0].lyrics === "词 甲 乙");
}

console.log("== chordChartModel：删除一拍（插入的逆：全曲整体前移） ==");
{
	const { deleteBeatInSong, insertBeatInSong, createSong: newSong } = await import("../src/utils/chordChartModel.js");
	const chT = (t) => chordFromDegreeToken(t);
	const beat = (t) => ({ kind: "chord", chord: chT(t) });
	const song2 = () => ({ ...newSong("t"), measures: [
		{ ...createMeasure(4), slots: [beat("1"), beat("4"), beat("1"), beat("4")] },
		{ ...createMeasure(4), endBar: "repeatEnd", house: 2, houseEnd: true, slots: [{ kind: "rest" }, beat("5"), { kind: "empty" }, { kind: "empty" }] }
	] });
	const flat = (s) => s.measures.flatMap(m => m.slots.map(x => x.kind === "chord" ? `d${x.chord.degree}` : x.kind));
	const src = song2();

	// 逆操作恒等：插一拍再删同一拍 = 原曲
	const ins = insertBeatInSong(song2(), 0, 1);
	const back = deleteBeatInSong(ins, 0, 1);
	A("插入→删除同一位置 = 回到原曲", eq(flat(back), flat(src)) && back.measures.length === 2);
	A("小节线/结尾随内容还原", back.measures[1].endBar === "repeatEnd" && back.measures[1].house === 2 && back.measures[1].houseEnd === true);

	// 直接删：m0 删第 2 拍（d4），后面整体前移，末尾补空拍
	const a = deleteBeatInSong(song2(), 0, 1);
	A("小节长度仍按拍号", a.measures[0].slots.length === 4 && a.measures[1].slots.length === 4);
	A("该位变成后一拍（d1），原 d1 前移", a.measures[0].slots[1].chord.degree === 1 && a.measures[0].slots[0].chord.degree === 1);
	A("下一小节首拍(rest)流上来补位", a.measures[0].slots[3].kind === "rest");
	A("全曲末尾补空拍", a.measures[1].slots[3].kind === "empty");
	A("内容零丢失（删掉的拍除外）", eq(flat(a).filter((x, i) => i < 7), flat(src).filter((x, i) => i !== 1).filter((x, i) => i < 7)));
	A("纯函数不改原 song", flat(src)[1] === "d4");

	// 末小节被掏空 → 自动缩掉（3 小节歌删到末节全空）
	const song3 = () => ({ ...newSong("t"), measures: [
		{ ...createMeasure(4), slots: [beat("1"), beat("4"), beat("1"), beat("4")] },
		{ ...createMeasure(4), slots: [beat("5"), beat("6"), beat("1"), beat("4")] },
		{ ...createMeasure(4), endBar: "final", slots: [{ kind: "empty" }, { kind: "empty" }, { kind: "empty" }, { kind: "empty" }] }
	] });
	const b = deleteBeatInSong(song3(), 1, 1);
	A("删中间拍：后面拍前移（d6 补位）", b.measures[1].slots[0].chord.degree === 5 && b.measures[1].slots[1].chord.degree === 1);
	A("本就全空的末节被吸空后缩掉", b.measures.length === 2 && b.measures[1].endBar === "final");
	const c = deleteBeatInSong(song3(), 0, 1);
	A("末节被掏空自动缩掉", c.measures.length === 2 && c.measures[1].endBar === "final");
	A("缩掉后终止线回移到新末节", c.measures[1].slots.every(s => s.kind === "empty") === false || c.measures.length === 2);

	// 越界防御
	const d = deleteBeatInSong(song2(), 99, 0);
	A("小节越界原样返回（防御）", d.measures.length === 2);
}

console.log("== chordChartModel：插入一拍（全曲整体后移） ==");
{
	const { insertBeatInSong, createSong: newSong } = await import("../src/utils/chordChartModel.js");
	const chT = (t) => chordFromDegreeToken(t);
	const beat = (t) => ({ kind: "chord", chord: chT(t) });
	// 两小节 4/4：m0 = 1 4 1 4，m1 = rest 5 · ·（末小节挂反复终止线）
	const song2 = () => ({ ...newSong("t"), measures: [
		{ ...createMeasure(4), slots: [beat("1"), beat("4"), beat("1"), beat("4")] },
		{ ...createMeasure(4), endBar: "repeatEnd", house: 2, houseEnd: true, slots: [{ kind: "rest" }, beat("5"), { kind: "empty" }, { kind: "empty" }] }
	] });
	const flat = (s) => s.measures.flatMap(m => m.slots.map(x => x.kind === "chord" ? `d${x.chord.degree}` : x.kind));
	const src = song2();
	const before = flat(src);

	const a = insertBeatInSong(song2(), 0, 1);
	A("小节长度仍按拍号（4 拍/节）", a.measures[0].slots.length === 4 && a.measures[1].slots.length === 4);
	A("光标处变成空拍", a.measures[0].slots[1].kind === "empty");
	A("本小节后移一位", a.measures[0].slots[2].chord.degree === 4 && a.measures[0].slots[3].chord.degree === 1);
	A("末拍溢出流到下一小节开头", a.measures[1].slots[0].chord.degree === 4 && a.measures[1].slots[1].kind === "rest" && a.measures[1].slots[2].chord.degree === 5);
	A("全曲末尾溢出的拍追加新小节", a.measures.length === 3 && a.measures[2].slots.length === 1 && a.measures[2].slots[0].kind === "empty");
	A("内容零丢失（展平序 = 原序+一个空拍）", eq(flat(a).filter(x => x !== "empty"), before.filter(x => x !== "empty")));
	A("终止线/结尾跟曲尾走", a.measures[2].endBar === "repeatEnd" && a.measures[2].house === 2 && a.measures[2].houseEnd === true && a.measures[1].endBar === "single" && a.measures[1].house == null && a.measures[1].houseEnd == null);
	A("纯函数不改原 song", eq(flat(src), before) && before[0] === "d1");

	const b = insertBeatInSong(song2(), 0, 0);
	A("插在首拍：全曲右移一位", b.measures[0].slots[0].kind === "empty" && b.measures[0].slots[1].chord.degree === 1);

	// 末尾追加（si == 拍数，末小节加拍钮）：新拍落进自动新开的小节，终止线/结尾跟着真正的曲尾走
	const ap = insertBeatInSong(song2(), 1, 4);
	A("末尾追加:si=拍数 → 新小节收下新空拍", ap.measures.length === 3 && ap.measures[2].slots.length === 1 && ap.measures[2].slots[0].kind === "empty");
	A("末尾追加:旧末小节保持满拍且让出终止线", ap.measures[1].slots.length === 4 && ap.measures[1].endBar === "single" && ap.measures[1].house == null && ap.measures[1].houseEnd == null && ap.measures[2].endBar === "repeatEnd" && ap.measures[2].house === 2 && ap.measures[2].houseEnd === true);

	const c = insertBeatInSong(song2(), 99, 0);
	A("小节越界原样返回（防御）", c.measures.length === 2 && eq(flat(c), before));

	// 连续插两拍：内容整体后移两位（新末节是残节，再吸一拍不追加）
	const twice = insertBeatInSong(insertBeatInSong(song2(), 0, 1), 0, 1);
	A("连插两拍累计后移", twice.measures[0].slots[1].kind === "empty" && twice.measures[0].slots[2].kind === "empty" && twice.measures.length === 3 && twice.measures[2].slots.length === 2);

	// 末小节插入：溢出直接落新小节，不下传
	const d = insertBeatInSong(song2(), 1, 0);
	A("末小节插入追加新小节", d.measures.length === 3 && d.measures[1].slots[0].kind === "empty" && d.measures[1].slots[1].kind === "rest" && d.measures[1].slots[2].chord.degree === 5 && d.measures[2].slots[0].kind === "empty" && d.measures[2].endBar === "repeatEnd");

	// 3/4：按 3 拍容量流动；单拍残缺小节也能插（不溢出就原地变长）
	const s3 = { ...newSong("t"), timeSig: 3, measures: [
		{ ...createMeasure(3), slots: [beat("1"), beat("4"), beat("5")] },
		{ ...createMeasure(3), slots: [{ kind: "empty" }] }
	] };
	const e3 = insertBeatInSong(s3, 0, 1);
	A("3/4 按 3 拍流动", e3.measures[0].slots.length === 3 && e3.measures[0].slots[2].chord.degree === 4 && e3.measures[1].slots[0].chord.degree === 5 && e3.measures[1].slots.length === 2 && e3.measures.length === 2);
	A("残缺末小节插拍原地变长不溢出", insertBeatInSong(s3, 1, 0).measures[1].slots.length === 2 && insertBeatInSong(s3, 1, 0).measures.length === 2);
}


// ===== 和弦形状库(相对根音模板 + 平移候选 + 收集推断) =====
{
	const { builtinShapes, candidatesForChord, inferQuality, shapeFromBoard, candidateToData } = await import("../src/utils/chordShapes.js");
	const KEY = { root: 0, minor: false };
	const ch = (degree, quality) => ({ degree, quality });
	const SP = [4, 11, 7, 2, 9, 4];
	const pcName = (s, f) => ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"][(SP[s] + f) % 12];

	const shapes = builtinShapes();
	A("内置形状: 开放20+可移动16", shapes.length === 36 && shapes.filter(x => x.open).length === 20);
	A("内置形状: rel 相对根音(开放C根品3)", (() => { const c = shapes.find(x => x.id === "bi-open-0_"); return c && c.rootFret === 3 && c.rel[4] === 0; })());

	const f = candidatesForChord(ch(4, "maj7"), KEY, shapes); // C大调 4maj7 = Fmaj7
	const e1 = f.find(c => c.rootFret === 1 && c.shape.rootString === 5);
	const a8 = f.find(c => c.rootFret === 8 && c.shape.rootString === 4);
	A("Fmaj7 候选含 E型@根品1 与 A型@根品8", !!e1 && !!a8);
	A("Fmaj7 E型 高八度位 @13 也在候选里", f.some(c => c.rootFret === 13 && c.shape.rootString === 5));
	A("Fmaj7 E型@1 音集 = F A C E", [...new Set(e1.points.map(p => pcName(p.string, p.fret)))].sort().join("") === "ACEF");
	A("候选平移不超全板(≤22)", f.every(c => c.points.every(p => p.fret >= 0 && p.fret <= 22)));
	A("候选排序: 把位低在前", f[0].rootFret <= f[f.length - 1].rootFret || f[f.length - 1].rootFret === 0);

	const c0 = candidatesForChord(ch(1, ""), KEY, shapes); // C 大三
	A("C 和弦候选: 可移动 A型/E型 各两档 + 开放形状原位@3与平移@15", c0.length >= 6 && c0.some(c => !c.shape.open && c.shape.name === "A型 三和弦" && c.rootFret === 3) && c0.some(c => !c.shape.open && c.shape.name === "E型 三和弦" && c.rootFret === 8) && c0.some(c => c.shape.open && c.rootFret === 3) && c0.some(c => c.shape.open && c.rootFret === 15));
	const g0 = candidatesForChord(ch(5, ""), KEY, shapes); // G
	A("开放形状也能平移(G 含开放C的平移候选@10/@22)", g0.some(c => c.shape.open && c.rootFret === 10) && g0.some(c => c.shape.open && c.rootFret === 22));

	A("推断: 大三", inferQuality([0, 4, 7]) === "");
	A("推断: m7", inferQuality([0, 3, 7, 10]) === "m7");
	A("推断: maj7", inferQuality([0, 4, 7, 11]) === "maj7");
	A("推断: 省略5音仍归大三", inferQuality([0, 4]) === "");

	const data = candidateToData(e1);
	const back = shapeFromBoard(data);
	A("候选→data→收集往返: 质量 maj7 保持", back.quality === "maj7");
	A("候选→data: noteId 体系可读", Object.keys(data).some(k => /^f0-s1$/.test(k)) || Object.keys(data).some(k => k.startsWith("f")));
	const linked = candidateToData({ ...e1, links: [{ a: { s: 1, f: 1 }, b: { s: 2, f: 2 } }] });
	A("候选连线进 data.connections", linked.connections && Object.values(linked.connections)[0].startNoteId === "f0-s1");
}

// ===== 同和弦既有指法收集（编辑器"最近同和弦"默认面板） =====
{
	const { collectSameChordFigs, createMeasure } = await import("../src/utils/chordChartModel.js");
	const mk = (degree, quality, fig, acc = 0) => { const m = createMeasure(4); m.slots[0] = { kind: "chord", chord: { degree, acc, quality, bass: null }, ...(fig ? { fig } : {}) }; return m; };
	const fA = { "f1-s1": { visibility: "visible" } };
	const fB = { "f3-s1": { visibility: "visible" } };
	const fC = { "f5-s1": { visibility: "visible" } };
	const KEYC = { root: 0, minor: false };
	const ms = [mk(1, "maj7", fA), mk(1, "maj7", fB), mk(2, "m", fC), mk(1, "maj7", fA), mk(1, "maj7")];
	const got = collectSameChordFigs(ms, 0, "maj7", () => KEYC);
	A("同和弦指法收集: 匹配+去重+最近在前", got.length === 2 && got[0].mi === 3 && JSON.stringify(got[0].fig) === JSON.stringify(fA) && got[1].mi === 1 && JSON.stringify(got[1].fig) === JSON.stringify(fB));
	A("同和弦指法收集: 质量不同不匹配", collectSameChordFigs(ms, 2, "m", () => KEYC).length === 1);
	A("同和弦指法收集: 转调隔离(换调后全不匹配)", collectSameChordFigs(ms, 0, "maj7", () => ({ root: 2, minor: false })).length === 0);
	// 内容去重按"画了什么"的规范化签名（连线随机键名/颜色细节不参与）——同内容不同键名的两张图只留一张
	const mkConn = (key) => {
		const f = { "f1-s1": { visibility: "visible", color: "mono", color2: null }, "f2-s1": { visibility: "visible", color: "mono", color2: null } };
		f.connections = { [key]: { startNoteId: "f1-s1", endNoteId: "f2-s1", type: "line" } };
		return f;
	};
	const ms2 = [mk(1, "maj7", mkConn("conn-abc")), mk(1, "maj7", mkConn("conn-xyz"))];
	A("同和弦收集:内容相同(连线键名不同)去重为一张", collectSameChordFigs(ms2, 0, "maj7", () => KEYC).length === 1);

	// 沿用前序生效和弦：写在 1maj7 后面的空拍/延续拍上的指法图也归属 1maj7，且排除正在编辑的当前拍
	const { findPrevSameChordFig } = await import("../src/utils/chordChartModel.js");
	const { nearestPrevChordRef, nearestPrevChord } = await import("../src/utils/chartSheetLayout.js");
	const emptyWithFig = (fig) => { const m = createMeasure(4); m.slots[0] = { kind: "empty", fig }; return m; };
	const fD = { "f7-s1": { visibility: "visible" } };
	const fPre = { "f9-s1": { visibility: "visible" } };
	const msInherit = [
		emptyWithFig(fPre),       // m0: 前方无和弦 → 不归属任何和弦
		mk(1, "maj7", fA),        // m1: 1maj7 + fA
		emptyWithFig(fB),         // m2: 空拍 + fB（沿用 1maj7）
		mk(2, "m", fC),           // m3: 2m + fC
		mk(1, "maj7"),            // m4: 1maj7（无图）
		emptyWithFig(fD),         // m5: 空拍 + fD（沿用 1maj7）
	];
	const inhAll = collectSameChordFigs(msInherit, 0, "maj7", () => KEYC);
	A("同和弦收集: 沿用前序和弦的空拍指法也纳入并最近在前",
		inhAll.length === 3 && inhAll[0].mi === 5 && inhAll[1].mi === 2 && inhAll[2].mi === 1);
	const inhSkip = collectSameChordFigs(msInherit, 0, "maj7", () => KEYC, { mi: 1, si: 0, half: null });
	A("同和弦收集: skip 跳过和弦拍本身但仍延续生效和弦给后序空拍",
		inhSkip.length === 2 && inhSkip[0].mi === 5 && inhSkip[1].mi === 2);
	const inhRef = nearestPrevChordRef(msInherit, 5, 0, null);
	A("nearestPrevChordRef 返回前序和弦与所在小节",
		inhRef && inhRef.mi === 4 && inhRef.chord.degree === 1 && inhRef.chord.quality === "maj7"
		&& nearestPrevChord(msInherit, 5, 0, null) === inhRef.chord);
	A("findPrevSameChordFig: 空拍沿用 1maj7 优先匹配历史 1maj7 而非更近的 2m",
		findPrevSameChordFig(msInherit, 5, 0, null, inhRef.chord, () => KEYC, KEYC) === fB);
	// 显式大三 "M" 与调内大三 "" 归一
	const msMaj = [mk(1, "M", fA), mk(2, "m", fC), mk(1, "")];
	A("findPrevSameChordFig: 显式大三 M ≡ 空质量",
		findPrevSameChordFig(msMaj, 2, 0, null, { degree: 1, acc: 0, quality: "" }, () => KEYC, KEYC) === fA);
	// 拆分拍 half=1 能看到同一拍 half=0 的图，但 half=0 看不到自己
	const mSplit = createMeasure(4);
	mSplit.slots[0] = { split: [
		{ kind: "chord", chord: { degree: 1, acc: 0, quality: "maj7", bass: null }, fig: fA },
		{ kind: "empty" },
	] };
	A("findPrevSameChordFig: 拆分拍 half=1 命中同拍 half=0",
		findPrevSameChordFig([mSplit], 0, 0, 1, { degree: 1, acc: 0, quality: "maj7" }, () => KEYC, KEYC) === fA
		&& findPrevSameChordFig([mSplit], 0, 0, 0, { degree: 1, acc: 0, quality: "maj7" }, () => KEYC, KEYC) === null);
	// 转调隔离：前序小节的 1maj7（C 调 = Cmaj7）在转调后的 1maj7（D 调 = Dmaj7）空拍里不串号
	const keyMod = (mi) => (mi >= 2 ? { root: 2, minor: false } : KEYC);
	const msMod = [mk(1, "maj7", fA), emptyWithFig(fB), mk(1, "maj7"), createMeasure(4)];
	A("同和弦收集: 转调后空拍不匹配旧调 1maj7 的图",
		collectSameChordFigs(msMod, 2, "maj7", keyMod).length === 0
		&& collectSameChordFigs(msMod, 0, "maj7", keyMod).length === 2);
	const modRef = nearestPrevChordRef(msMod, 3, 0, null);
	A("findPrevSameChordFig: 转调时按和弦所在小节解析调号",
		findPrevSameChordFig(msMod, 3, 0, null, modRef.chord, keyMod, keyMod(modRef.mi)) === fB); // 无 Dmaj7 历史时回退 nearest
}

// ===== 音名拼写：key.enharmonic 升降号切换（D♯/E♭） =====
{
	const { formatName } = await import("../src/utils/chordLib.js");
	const KEY_AB = { root: 8, minor: false }; // Ab 大调：4 级 = Db（ tendency 记降）
	A("音名:默认随调号倾向(Ab 大调 4 级 → Db)", formatName({ degree: 4, acc: 0, quality: "" }, KEY_AB) === "Db");
	A("音名:enharmonic=0(♯) → C#", formatName({ degree: 4, acc: 0, quality: "" }, { ...KEY_AB, enharmonic: 0 }) === "C#");
	A("音名:enharmonic=1(♭) → Db", formatName({ degree: 4, acc: 0, quality: "" }, { ...KEY_AB, enharmonic: 1 }) === "Db");
	A("音名:度数自带变音仍优先(Ab 大调 4 级+1 → D)", formatName({ degree: 4, acc: 1, quality: "" }, { ...KEY_AB, enharmonic: 1 }) === "D");
}

// ===== 显式大三质量 "M"（面板 M 钮落库为显式大三，不再被调内默认吃掉） =====
{
	const { formatName, formatInline, chordPcs } = await import("../src/utils/chordLib.js");
	const { collectSameChordFigs, createMeasure } = await import("../src/utils/chordChartModel.js");
	const KEYC = { root: 0, minor: false };
	const chM = { degree: 6, acc: 0, quality: "M" };
	A("质量 M:音名不带 M 后缀(6M → A)", formatName(chM, KEYC) === "A");
	A("质量 M:数字谱不展示 M(6M → 6，901cf07 起显式大三与默认大三展示一致)", formatInline(chM, "degree", KEYC) === "6");
	A("质量 M:音高 = 大三和弦(A C♯ E)", (() => { const { root, pcs } = chordPcs(chM, KEYC); return root === 9 && pcs.join(",") === "1,4,9"; })());
	const mkq = (q, key) => { const m = createMeasure(4); m.slots[0] = { kind: "chord", chord: { degree: 6, acc: 0, quality: q, bass: null }, fig: { [key]: { visibility: "visible", color: "mono", color2: null } } }; return m; };
	// 两图内容不同（不同品）：匹配归一（M ≡ 调内）后两张都收集；若无归一，M 图会被质量过滤掉只剩 1 张
	const gotM = collectSameChordFigs([mkq("M", "f0-s1"), mkq("", "f1-s2")], 9, "", () => KEYC);
	A("质量 M:面板收集 M ≡ 调内(两张图都匹配)", gotM.length === 2 && gotM.some(g => g.fig["f0-s1"]) && gotM.some(g => g.fig["f1-s2"]));
}

// ===== 指法小图渲染几何(figSvg/figGeometry/figHitTest 同源一致性) =====
{
	const { boardFigData, figSvg, figGeometry, figHitTest, degreeLabel } = await import("../src/utils/chordFig.js");
	const KEY = { root: 0, minor: false };
	const N = () => ({ visibility: "visible" });
	const am = { "o-s0": N(), "f0-s1": N(), "f1-s2": N(), "f1-s3": N(), "o-s4": N(), connections: {} };
	const fa = boardFigData(am, { degree: 6, quality: "m" }, KEY);
	for (const o of [{}, { orientation: "h" }]) {
		const g = figGeometry(fa, o);
		const svg = figSvg(fa, o);
		const m = svg.match(/width="(\d+)" height="(\d+)"/);
		A("几何与渲染尺寸一致(" + (o.orientation ?? "v") + ")", g.W === +m[1] && g.H === +m[2]);
		const p = g.pt(0.5 * g.cell, g.spanS / 5);
		const hit = figHitTest(g, p.x, p.y);
		A("hitTest 命中品1弦1(" + (o.orientation ?? "v") + ")", hit && hit.string === 1 && hit.fret === 1);
		const e = g.pt(-0.35 * g.cell, 0);
		const eh = figHitTest(g, e.x, e.y);
		A("hitTest 命中空弦位(" + (o.orientation ?? "v") + ")", eh && eh.string === 0 && eh.fret === 0);
	}
	// Am 根音 A(pc9):B弦品1=C→♭3、E空弦→5;C大调内:A空弦=6、G空弦=5、C音=1
	A("度数:和弦内(Am 根 A, x02210 的音)", degreeLabel(1, 1, "chord", 9) === "♭3" && degreeLabel(0, 0, "chord", 9) === "5" && degreeLabel(4, 0, "chord", 9) === "R");
	A("度数:调内(C 大调, A=6 G=5 C=1)", degreeLabel(4, 0, "scale", null, KEY) === "6" && degreeLabel(2, 0, "scale", null, KEY) === "5" && degreeLabel(1, 1, "scale", null, KEY) === "1");
	// 调内 vs 和弦内:同一张图两种模式走同一条渲染路径——点径/字重/墨色全等,只有数字换成相对谱面调的 1-7;
	// 调随小节走(G 大调下同一把 Am 的音变 2/4/6);不给 key 不崩、退化为素点(FigView 必须透传 key 才有度数)
	// 度数文本:带升降号的度数拆成两个 tspan(升降号小、数字大),这里剥标签取纯文本
	const degTexts = (s) => [...s.matchAll(/<text [^>]*font-weight="700"[^>]*>(.*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, ""));
	const dotRadii = (s) => [...s.matchAll(/<circle [^>]*r="([\d.]+)" fill="(?:var\(--cc-fig-dot\)|#e8eef4)"\/>/g)].map(m => m[1]);
	const sC = figSvg(fa, { degMode: "chord" }), sS = figSvg(fa, { degMode: "scale", key: KEY });
	// b3:升降号 tspan 字号明显小于数字 tspan(1.05r vs 1.8r),数字比原先双字同号(1.5r)更大
	const b3 = /<tspan font-size="([\d.]+)"[^>]*>b<\/tspan><tspan font-size="([\d.]+)"[^>]*>3<\/tspan>/.exec(sC);
	A("度数 b3:升降号小、数字大(升降号/数字 ≈ 0.58,数字 ≥ 1.8r)", !!b3 && +b3[1] / +b3[2] < 0.6 && +b3[2] >= +dotRadii(sC)[0] * 1.79);
	A("调内渲染:数字=相对 C 大调(x02210 → 3,1,6,3,6)", degTexts(sS).join(",") === "3,1,6,3,6");
	A("调内 vs 和弦内:点径全等、点数同、仅数字不同", dotRadii(sS).join(",") === dotRadii(sC).join(",") && degTexts(sC).join(",") === "5,b3,R,5,R" && degTexts(sS).length === degTexts(sC).length);
	A("调内渲染:数字跟着调走(G 大调 → 6,4,2,6,2)", degTexts(figSvg(fa, { degMode: "scale", key: { root: 7, minor: false } })).join(",") === "6,4,2,6,2");
	A("调内渲染:缺 key 不崩、无度数素点", !degTexts(figSvg(fa, { degMode: "scale" })).length);
	// 连线三预设如实成形:以前 boardFigData 只带端点、figSvg 一律画弧——直线成了弧、箭头全丢
	const lnConn = { "f0-s1": N(), "f2-s2": N(), connections: { "conn-x": { startNoteId: "f0-s1", endNoteId: "f2-s2", type: "line", arrowDirection: "none" } } };
	const svgLn = figSvg(boardFigData(lnConn, null, KEY), {});
	A("连线:line 预设=直线(L 段,无弧无箭头)", /<path d="M [\d.]+ [\d.]+ L [\d.]+ [\d.]+"/.test(svgLn) && !svgLn.includes(" C ") && !svgLn.includes("<polygon"));
	const arcConn = { ...lnConn, connections: { "conn-x": { startNoteId: "f0-s1", endNoteId: "f2-s2", type: "arc", arrowDirection: "end" } } };
	const svgArc = figSvg(boardFigData(arcConn, null, KEY), {});
	A("连线:arc 预设=弧(C 段)+末端箭头(贴点边缘的 polygon)", svgArc.includes(" C ") && /<polygon points="/.test(svgArc));
	const arrowLn = { ...lnConn, connections: { "conn-x": { startNoteId: "f0-s1", endNoteId: "f2-s2", type: "line", arrowDirection: "end" } } };
	A("连线:line+箭头=直线段+三角箭头", /<path d="M [\d.]+ [\d.]+ L [\d.]+ [\d.]+"/.test(figSvg(boardFigData(arrowLn, null, KEY), {})) && svgArc.includes("<polygon"));
	// 划音（ghost）：空音符(透明无实色)→同弦相邻一品的实音——小图渲染空心环+从环边起笔的线
	const slideData = {
		"f1-s1": { visibility: "visible", color: "mono", color2: null },      // 实音：2 品
		"f0-s1": { visibility: "transparent", color: "white", color2: null }, // 幽灵起点：1 品（同弦相邻一品）
		connections: { "conn-s": { startNoteId: "f0-s1", endNoteId: "f1-s1", type: "line", arrowDirection: "end", ghost: true } },
	};
	const fsSlide = boardFigData(slideData, null, KEY);
	const ghostPts = fsSlide.points.filter(p => p.ghost);
	A("划音:幽灵起点进点集(ghost:true)且品窗盖住它", ghostPts.length === 1 && fsSlide.points.length === 2 && fsSlide.startFret === 1 && fsSlide.window === 4);
	const svgSlide = figSvg(fsSlide, {});
	A("划音:幽灵起点不再画圈(只留箭头)", (() => {
		const circles = svgSlide.match(/<circle [^>]*>/g) || [];
		return circles.length === 1 && !/<circle [^>]*fill="none"/.test(svgSlide); // 唯一的圆 = 目标音实点
	})());
	A("划音:连线仍从幽灵端起笔(几何端点保留)", (() => {
		const path = /<path d="M ([\d.]+) ([\d.]+) L/.exec(svgSlide);
		const dot = /<circle cx="([\d.]+)" cy="([\d.]+)" r/.exec(svgSlide);
		if (!path || !dot) return false;
		return Math.hypot(+path[1] - +dot[1], +path[2] - +dot[2]) > 5;
	})());

	// 超宽指法回归(跨越 7..10 品的把位图):品窗上限 6→10——旧上限把窗外音钉死在窗右缘
	// (posOf 的 Math.min(spanF,fo)),两点叠在边线上,展示即错;现在全部音各归其位
	const figAt = (...fs) => Object.fromEntries(fs.map(([f, s]) => [`f${f - 1}-s${s}`, N()]));
	const fw = boardFigData({ ...figAt([2, 1], [4, 3], [5, 0], [6, 2], [7, 0], [7, 2], [7, 3], [9, 0], [9, 2]), connections: {} }, null, KEY);
	A("超宽指法:品窗上限 10(2..9 品 → 窗 8 品全盖)", fw.startFret === 2 && fw.window === 8 && fw.points.every(p => p.fret < fw.startFret + fw.window));
	const span11 = boardFigData({ ...figAt([1, 0], [11, 5]), connections: {} }, null, KEY);
	A("超宽指法:跨度 >10 品 → 窗封顶 10(从最低品起)", span11.window === 10);
	A("超宽指法:所有点落在窗内(不再钉在窗右缘)", (() => {
		const g = figGeometry(fw, {});
		const xs = [...figSvg(fw, {}).matchAll(/<circle cx="([\d.]+)"/g)].map(m => +m[1]);
		return xs.length === fw.points.length && xs.every(x => x < g.L + g.spanF - 0.01);
	})());

	// 跨拍拉宽(boxW/boxH):内嵌图行右邻空槽时图撑满整段——两轴格距独立,只加宽不加高;
	// 点径/字号取紧轴 → 与不拉宽时的渲染尺寸(CSS 缩放到同一高度后)完全一致;盒宽低于 0.30 倍自然比 → 忽略盒子
	const gh0 = figGeometry(fa, { orientation: "h" });
	const wide = figGeometry(fa, { orientation: "h", boxW: 300, boxH: 144 });
	A("拉宽:svg 尺寸=盒宽高", wide.W === 300 && wide.H === 144);
	A("拉宽(h):品轴格距拉开、弦轴格距=原几何等比放到盒高", wide.cellF > wide.cellS * 2 && Math.abs(wide.cellS - gh0.cell * 144 / gh0.H) < 0.01);
	const svgWide = figSvg(fa, { orientation: "h", boxW: 300, boxH: 144, degMode: "chord" });
	const mW = svgWide.match(/width="(\d+)" height="(\d+)"/);
	A("拉宽:渲染尺寸与几何一致", +mW[1] === 300 && +mW[2] === 144);
	const rNatural = +dotRadii(figSvg(fa, { orientation: "h", degMode: "chord" }))[0] * 144 / gh0.H;
	A("拉宽:点径不变(紧轴定视觉尺寸)", Math.abs(+dotRadii(svgWide)[0] - rNatural) < 0.05);
	A("拉宽:度数标注照常", degTexts(svgWide).join(",") === "5,b3,R,5,R");
	const gv1 = figGeometry(fa, { boxW: 400, boxH: 144 });
	A("拉宽(v):弦轴格距拉开、品轴格距按盒高定", gv1.W === 400 && gv1.H === 144 && gv1.cellS > gv1.cellF * 2 && Math.abs(gv1.cellF - 144 / (fa.window + 1.38)) < 0.01);
	const guarded = figGeometry(fa, { orientation: "h", boxW: 15, boxH: 144 });
	A("拉宽守卫:盒宽低于自然比 0.30 → 忽略盒子退回原几何", guarded.W === gh0.W && guarded.H === gh0.H);
	// 守卫下限 = 自然比的 0.30 倍:品窗上限提到 10 后,超宽指法自然宽(如 h/10品 ~231px)远超拍格宽,
	// 0.62 一律拒盒会把这些全打成信箱小图;压扁无害(点径取紧轴自动缩小),0.30 时品格距仍有弦距 ~1/3 可辨
	const squeezed = figGeometry(fa, { orientation: "h", boxW: 40, boxH: 144 });
	A("拉宽守卫:0.30~0.62 倍自然宽允许压扁进盒", squeezed.W === 40 && squeezed.H === 144 && squeezed.cellF < squeezed.cellS);
	const mild = figGeometry(fa, { orientation: "h", boxW: 100, boxH: 144 });
	A("拉宽守卫:0.62~1 倍自然宽允许轻微压扁(mild 拉开)", mild.W === 100 && mild.H === 144 && mild.cellF < mild.cellS && mild.cellF >= mild.cellS * 0.62 - 0.01);
	const vMild = figGeometry({ ...fa, window: 4 }, { boxW: 154, boxH: 144 });
	A("拉宽守卫:简略跨2拍 v/4品(自然宽182>盒154)现在也拉满盒子", vMild.W === 154 && vMild.H === 144);
	A("回归:不传盒子时 cellS/cellF 恒等 cell", gh0.cellS === gh0.cell && gh0.cellF === gh0.cell && figSvg(fa, {}) === figSvg(fa, { boxW: null, boxH: null }));
}

// ===== 编辑器品窗(fitFretWindow):打开已有指法图有音符的部分永远居中——撞琴枕时右侧等量收回,不再 14 品大板堆左缘 =====
{
	const { fitFretWindow } = await import("../src/utils/chordFig.js");
	const N = () => ({ visibility: "visible" });
	// fig(1,2,3) = 1/2/3 品各一个音;W = 铺窗后的显示品位区间 "起-末"
	const fig = (...frets) => Object.fromEntries(frets.map((f, i) => [`f${f - 1}-s${i}`, N()]));
	const W = (d, span = 14) => { const w = fitFretWindow(d, span); return `${w.start + 1}-${w.end}`; };
	A("品窗:C(1-3品) 贴枕→右侧等量收回、最短5品 = 1-5", W(fig(1, 2, 3)) === "1-5");
	A("品窗:Am(1-2品) = 1-5", W(fig(1, 2)) === "1-5");
	A("品窗:3-5品 → 1-7(两侧各留 2 品,音符正中)", W(fig(3, 4, 5)) === "1-7");
	A("品窗:5-7品 → 1-11(居中)", W(fig(5, 6, 7)) === "1-11");
	A("品窗:8-10品 → 3-15(铺满默认跨度且居中)", W(fig(8, 9, 10)) === "3-15");
	A("品窗:17-19品 右缘顶 22 → 10-22", W(fig(17, 18, 19)) === "10-22");
	A("品窗:空板 → 1-14", W({}) === "1-14");
	A("品窗:熄灭(transparent)的音不算有音符", W({ "f6-s0": { visibility: "transparent" }, "f0-s1": N(), "f1-s2": N() }) === "1-5");
	A("品窗:宽图 1-16 品全覆盖不截音", W(fig(1, 16)) === "1-16");
	A("品窗:窄视口 defSpan=8 → 7-9品 = 5-11", W(fig(7, 8, 9), 8) === "5-11");
	A("品窗:defSpan=4 最短跨度跟着容量缩 → C = 1-4", W(fig(1, 2, 3), 4) === "1-4");
}

// ===== 和弦图展示设置(figOpts):每谱一份,白名单清洗——localStorage/服务端/工程文件来的值不可信 =====
{
	const { createSong, defaultFigOpts, normalizeFigOpts } = await import("../src/utils/chordChartModel.js");
	const f = createSong("x").figOpts;
	A("展示设置:新歌默认 内嵌/横向/和弦内", f.mode === "inline" && f.orientation === "h" && f.degMode === "chord" && f.figV === 3);
	A("展示设置:坏数据清洗回默认(不带 junk 键)", JSON.stringify(normalizeFigOpts({ orientation: "x", degMode: 9, mode: null, size: "abc", junk: 1 })) === JSON.stringify(defaultFigOpts()));
	A("展示设置:合法值保留+旧尺寸档升级(104→144)", normalizeFigOpts({ orientation: "v", degMode: "scale", mode: "hover", size: 104 }).size === 144);
	A("展示设置:非对象/缺字段 → 整体默认", normalizeFigOpts(null).mode === "inline" && normalizeFigOpts({}).orientation === "h");
}

// ===== 反复段展开 / 收起：反复开始处的图标把「反复线 + 结尾」摊成线性小节，再无损还原 =====
// 收起时主体保留第 1 遍；第 2 遍不同的拍挂在拍上（slot.alt2）、歌词另存——多段反复每一遍可以标不同的和弦与和弦图
console.log("== chordChartModel：反复段展开 / 收起 ==");
{
	const { repeatToggles, unfoldRepeat, foldRepeat, unfoldPasses } = await import("../src/utils/chordChartModel.js");
	const { packChart, unpackChart, chartShareCode } = await import("../src/utils/chartPack.js");
	const beat = (t, extra) => ({ kind: "chord", chord: chordFromDegreeToken(t), ...(extra || {}) });
	const M = (slots, extra) => ({ ...createMeasure(4), slots, ...(extra || {}) });
	const E = { kind: "empty" };
	// 键序无关的深比较：展开/收起会重建对象，键序不该影响「是否相等」
	const canon = (x) => Array.isArray(x) ? `[${x.map(canon).join(",")}]`
		: (x && typeof x === "object") ? `{${Object.keys(x).sort().map(k => `${JSON.stringify(k)}:${canon(x[k])}`).join(",")}}` : JSON.stringify(x);
	const same = (a, b) => canon(a) === canon(b);
	const strip = (s) => s.measures.map(({ id, unfold, ...m }) => (unfold ? { ...m, unfold: { ...unfold, id: "" } } : m)); // 忽略小节 id 与随机块 id
	// 事件流签名只看内容（类型/和弦/拍数）：展开前后小节下标必然不同
	const evSig = (s) => buildEvents(s).map(e => `${e.type}.${e.chord ? [e.chord.degree, e.chord.acc, e.chord.quality].join("/") : ""}.${e.beats}`).join(" ");
	const kinds = (s) => [...repeatToggles(s)].map(([mi, t]) => `${mi}:${t.kind}`).join(",");
	const FIG = { "f1-s2": { color: "red", visibility: "visible" } };
	const FIG2 = { "f0-s1": { color: "blue", visibility: "visible" } };
	// ‖: m0(1 5 6 4)  m1(1 5· ·，1.) :‖  m2(4 5 1·，2.)  | m3(终止线)
	const song = () => ({ id: "rep", measures: [
		M([beat("1"), beat("5"), beat("6"), beat("4")], { repeatStart: true }),
		M([beat("1"), beat("5", { fig: FIG }), E, E], { house: 1, endBar: "repeatEnd" }),
		M([beat("4"), beat("5"), beat("1"), E], { house: 2 }),
		M([beat("1"), E, E, E], { endBar: "final" }),
	] });

	const s0 = song();
	A("反复段起点给「展开」开关", kinds(s0) === "0:unfold");
	const u1 = unfoldRepeat(s0, 0);
	A("展开：A B1 A B2 + 段尾，共 5 小节", u1.measures.length === 5);
	A("展开：演奏事件流不变（看到 = 听到）", evSig(u1) === evSig(s0));
	A("展开：反复线/结尾括线/遍数清零", u1.measures.every(m => !m.repeatStart && m.house == null && m.endBar !== "repeatEnd" && m.repeatTimes == null));
	A("展开：成员标记 = 遍次 + 共用段/结尾", same(u1.measures.slice(0, 4).map(m => m.unfold.pass + m.unfold.part), ["1A", "11", "2A", "22"]));
	A("展开：块首给「收起」开关", kinds(u1) === "0:fold");
	const f1 = foldRepeat(u1, 0);
	A("未改动 → 收起逐字还原（忽略 id）", !!f1.song && same(strip(f1.song), strip(s0)));

	// 展开后给第 2 遍单独标注：换和弦 / 换和弦图 / 换歌词
	const u2 = JSON.parse(JSON.stringify(u1));
	u2.measures[2].slots[1] = beat("5m");
	u2.measures[2].slots[2] = beat("6", { fig: FIG2 });
	u2.measures[2].lyrics = "第二段词";
	const f2 = foldRepeat(u2, 0);
	const b = f2.song.measures;
	A("第 2 遍有改动 → 收起仍是 4 小节、B1/B2 边界不变", b.length === 4 && b[1].house === 1 && b[1].endBar === "repeatEnd" && b[2].house === 2);
	A("收起：主体是第 1 遍（和弦、和弦图、歌词都不动）", b[0].slots[1].chord.quality === "" && !b[0].slots[1].fig && !b[0].slots[2].fig && b[0].lyrics === "");
	A("收起：第 2 遍不同的拍挂替代内容（alt2），相同的拍不挂", b[0].slots[1].alt2?.chord?.quality === "m" && same(b[0].slots[2].alt2?.fig, FIG2) && !b[0].slots[0].alt2 && !b[0].slots[3].alt2);
	A("收起：第 2 遍歌词另存", b[0].alt2Lyrics === "第二段词");
	A("收起：第 2 遍起走替代拍 → 事件流与展开态一致", evSig(f2.song) === evSig(u2));
	A("再展开逐字还原（忽略 id）", same(strip(unfoldRepeat(f2.song, 0)), strip(u2)));
	A("同一个和弦重新保存（只是键序变）不算两遍不同", (() => {
		const u = JSON.parse(JSON.stringify(u1));
		const c = u.measures[2].slots[1].chord;
		u.measures[2].slots[1].chord = { bass: c.bass, quality: c.quality, acc: c.acc, degree: c.degree };
		return !foldRepeat(u, 0).song.measures[0].slots[1].alt2;
	})());
	const pk = unpackChart(packChart(f2.song)), sc = unpackChart(chartShareCode(f2.song));
	A("工程文件/分享码往返带上替代拍与第 2 遍歌词", pk.measures[0].slots[1].alt2?.chord?.quality === "m" && same(pk.measures[0].slots[2].alt2?.fig, FIG2) && pk.measures[0].alt2Lyrics === "第二段词"
		&& sc.measures[0].slots[1].alt2?.chord?.quality === "m" && sc.measures[0].alt2Lyrics === "第二段词");
	const pku = unpackChart(packChart(u2));
	A("工程文件往返带上展开块成员标记", pku.measures.slice(0, 4).every((m, i) => m.unfold?.pass === u2.measures[i].unfold.pass && m.unfold.part === u2.measures[i].unfold.part) && !pku.measures[4].unfold);
	const { compactChart } = await import("../src/utils/chartPack.js");
	A("没有替代/展开标记的谱：打包不产生新键（旧谱体积不变）", (() => { const j = JSON.stringify(compactChart(song())); return !j.includes('"A2"') && !j.includes('"U"') && !j.includes('"L2"'); })());

	// 纯反复 ×3
	const s3 = () => ({ id: "x3", measures: [M([beat("1"), beat("5"), beat("6"), beat("4")], { repeatStart: true, endBar: "repeatEnd", repeatTimes: 3 }), M([beat("5"), E, E, E])] });
	const u3 = unfoldRepeat(s3(), 0);
	A("纯反复 ×3：展开成 3 遍", u3.measures.length === 4 && [1, 2, 3].every(p => u3.measures[p - 1].unfold.pass === p && u3.measures[p - 1].unfold.part === "A") && evSig(u3) === evSig(s3()));
	A("纯反复 ×3：未改动收起逐字还原", same(strip(foldRepeat(u3, 0).song), strip(s3())));
	const u3b = JSON.parse(JSON.stringify(u3)); u3b.measures[1].slots[0] = beat("2");
	A("×3：第 2、3 遍互不相同 → 现有记号表达不了，拒绝收起", foldRepeat(u3b, 0).fail === true);
	const u3c = JSON.parse(JSON.stringify(u3)); u3c.measures[1].slots[0] = beat("2"); u3c.measures[2].slots[0] = beat("2");
	const f3c = foldRepeat(u3c, 0);
	A("×3：第 2 遍起相同、与第 1 遍不同 → 纯反复 + 替代拍，遍数照旧", f3c.song.measures[0].slots[0].alt2?.chord.degree === 2 && f3c.song.measures[0].house == null && f3c.song.measures[0].repeatTimes === 3 && evSig(f3c.song) === evSig(u3c));
	const s4 = song(); s4.measures[1].repeatTimes = 3;
	A("带结尾 ×3：展开按引擎实际走的 2 遍落地，收起回 2 遍", (() => { const u = unfoldRepeat(s4, 0); const f = foldRepeat(u, 0).song; return new Set(u.measures.slice(0, 4).map(m => m.unfold.pass)).size === 2 && f.measures.length === 4 && f.measures[1].repeatTimes === undefined && evSig(f) === evSig(u); })());

	// ===== 以下几组来自真实谱（云端库副本）批量验证时踩到的问题 =====
	// 多小节的纯反复：‖: 挂回主体第一小节、:‖ 挂回最后一小节
	const sP = () => ({ id: "plain2", measures: [M([beat("1"), E, E, E], { repeatStart: true }), M([beat("5"), E, E, E], { endBar: "repeatEnd" }), M([beat("4"), E, E, E])] });
	const uP = unfoldRepeat(sP(), 0);
	const fP = foldRepeat(uP, 0).song;
	A("两小节的纯反复：展开 4 小节；收起后 ‖: 在第 1 小节、:‖ 在第 2 小节，逐字还原", uP.measures.length === 5 && fP.measures.length === 3
		&& fP.measures[0].repeatStart && fP.measures[0].endBar === "single" && !fP.measures[1].repeatStart && fP.measures[1].endBar === "repeatEnd"
		&& same(strip(fP), strip(sP())) && evSig(fP) === evSig(uP));

	// 「两段式」记法：‖: A [1.] :‖ ‖: A' [2.] :‖ —— 两段各带各的和弦 / 和弦图（如 Verse / Verse2），按同一个两结尾反复处理
	const FIG3 = { "f3-s1": { visibility: "visible" } };
	const pair = () => ({
		id: "pair",
		measures: [
			M([beat("1"), E, E, E], { repeatStart: true, section: "Verse", lineBreak: true }), M([beat("5"), E, E, E]), M([beat("4"), E, E, E], { house: 1, endBar: "repeatEnd" }),
			M([beat("1"), E, E, E], { repeatStart: true, section: "Verse2" }), M([beat("5", { fig: FIG3 }), E, E, E], { tint: "red" }), M([beat("6"), E, E, E], { house: 2, endBar: "repeatEnd" }),
			M([beat("1"), E, E, E]),
		],
	});
	const pr = pair();
	A("两段式：只给一个展开开关，落在第一段的起点", kinds(pr) === "0:unfold" && repeatToggles(pr).get(0).end === 5);
	A("两段式：在第二段里点，也落到同一个块", same(strip(unfoldRepeat(pr, 3)), strip(unfoldRepeat(pr, 0))));
	const uq = unfoldRepeat(pr, 0);
	const want = pair().measures.map(m => ({ ...m, repeatStart: false, endBar: "single", house: null })); // 线性参考：整首摊平后的演奏内容
	A("两段式展开：A、第一结尾、A'、第二结尾 依次落地", uq.measures.length === 7 && same(uq.measures.slice(0, 6).map(m => m.unfold.pass + m.unfold.part), ["1A", "1A", "11", "2A", "2A", "22"])
		&& same(uq.measures.slice(0, 6).map(m => m.slots[0].chord?.degree), [1, 5, 4, 1, 5, 6]) && evSig(uq) === evSig({ measures: want }));
	const fq = foldRepeat(uq, 0).song;
	A("两段式收起：标准记法 ‖: A [1.] :‖ [2.]（7 → 5 小节）", fq.measures.length === 5 && fq.measures[0].repeatStart && !fq.measures[1].repeatStart
		&& fq.measures[2].house === 1 && fq.measures[2].endBar === "repeatEnd" && fq.measures[3].house === 2 && fq.measures[3].endBar === "single" && evSig(fq) === evSig(uq));
	A("两段式收起：主体首小节是第一段（段落标记 Verse、第 1 遍的换行与标色）", fq.measures[0].section === "Verse" && fq.measures[0].lineBreak === true && !fq.measures[0].tint);
	A("两段式收起：主体和弦不动，第二段不同的拍挂替代", same(fq.measures[1].slots[0].chord, pr.measures[1].slots[0].chord) && !fq.measures[0].slots[0].alt2 && same(fq.measures[1].slots[0].alt2?.fig, FIG3));
	A("两段式收起：第二段独有的段落标记 / 标色 / 换行另存，再展开原样回到第 2 遍", fq.measures[0].alt2Section === "Verse2" && fq.measures[0].alt2LineBreak === false
		&& fq.measures[1].alt2Tint === "red" && same(strip(unfoldRepeat(fq, 0)), strip(uq)));
	A("两段式收起后只剩一个展开开关", kinds(fq) === "0:unfold");
	const pkq = unpackChart(packChart(fq));
	A("工程文件往返带上第 2 遍的段落标记 / 标色 / 换行", pkq.measures[0].alt2Section === "Verse2" && pkq.measures[0].alt2LineBreak === false && pkq.measures[1].alt2Tint === "red" && same(pkq.measures[1].slots[0].alt2?.fig, FIG3));

	// 多小节的第二结尾：反复结束线之后「2.」不会自动向后延伸 → 收起时每一小节都挂编号，括线和展开范围才不漏
	const sE = () => ({ id: "e2multi", measures: [M([beat("1"), E, E, E], { repeatStart: true }), M([beat("5"), E, E, E], { house: 1, endBar: "repeatEnd" }), M([beat("4"), E, E, E], { house: 2 }), M([beat("6"), E, E, E], { house: 2 }), M([beat("1"), E, E, E])] });
	const uE = unfoldRepeat(sE(), 0);
	const fE = foldRepeat(uE, 0).song;
	A("多小节第二结尾：展开范围覆盖整个「2.」，收起后每小节都挂编号、逐字还原", uE.measures.length === 6 && repeatToggles(sE()).get(0).end === 3
		&& fE.measures[1].house === 1 && fE.measures[1].endBar === "repeatEnd" && fE.measures[2].house === 2 && fE.measures[3].house === 2 && same(strip(fE), strip(sE())) && evSig(fE) === evSig(uE));

	// 结尾括线的延伸范围：只延伸到「收住本段」的那条反复结束线；后面另起的一段反复（‖: … :‖）不归它
	const { effectiveHouses } = await import("../src/utils/chartPlayback.js");
	const sX = () => ({ id: "later", measures: [
		M([beat("1"), E, E, E], { repeatStart: true }), M([beat("5"), E, E, E], { house: 1 }), M([beat("4"), E, E, E], { house: 1, endBar: "repeatEnd" }),
		M([beat("6"), E, E, E], { house: 2 }), M([beat("2"), E, E, E], { house: 2 }),
		M([beat("1"), E, E, E]), // 后面的内容（副歌）
		M([beat("5"), E, E, E], { repeatStart: true }), M([beat("4"), E, E, E], { endBar: "repeatEnd" }), // 另起的一段反复
	] });
	A("后面另有反复时，「2.」括线只到自己的结尾为止：后面的内容和另起的反复不被划进去", same(effectiveHouses(sX().measures), [0, 1, 1, 2, 2, 0, 0, 0])
		&& repeatToggles(sX()).get(0).end === 4 && repeatToggles(sX()).get(6)?.kind === "unfold");
	A("后面另有反复时播放顺序不变（先走完两结尾反复，再走后面的内容和后面的反复两遍）", evSig(sX()) === evSig({ measures: [0, 1, 2, 0, 3, 4, 5, 6, 7, 6, 7].map(i => ({ ...sX().measures[i], repeatStart: false, endBar: "single", house: null })) }));
	A("「1.」只标了段首：仍延伸到本段的反复结束线", same(effectiveHouses([M([beat("1"), E, E, E], { repeatStart: true }), M([beat("5"), E, E, E], { house: 1 }), M([beat("4"), E, E, E], { endBar: "repeatEnd" })]), [0, 1, 1]));
	const sY = () => ({ id: "pairExt", measures: [
		M([beat("1"), E, E, E], { repeatStart: true }), M([beat("5"), E, E, E], { house: 1, endBar: "repeatEnd" }),
		M([beat("1"), E, E, E], { repeatStart: true }), M([beat("6"), E, E, E], { house: 2 }), M([beat("4"), E, E, E], { endBar: "repeatEnd" }),
	] });
	A("两段式的「2.」只标了段首：仍延伸到收住本段的那条反复结束线", same(effectiveHouses(sY().measures), [0, 1, 0, 2, 2]) && repeatToggles(sY()).get(0).end === 4);
	// 结尾止：最后一段结尾后面没有反复结束线收口时，用「止」标出段尾（含）；不标就只罩段首一格（旧谱行为不变）
	const sZ = () => ({ id: "stop", measures: [
		M([beat("1"), E, E, E], { repeatStart: true }), M([beat("5"), E, E, E]), M([beat("6"), E, E, E]), M([beat("4"), E, E, E]), // A：1–4
		M([beat("1"), E, E, E], { house: 1 }), M([beat("5"), E, E, E]), M([beat("4"), E, E, E], { endBar: "repeatEnd" }), // B1：5–7
		M([beat("6"), E, E, E], { house: 2 }), M([beat("2"), E, E, E]), M([beat("5"), E, E, E]), M([beat("1"), E, E, E], { houseEnd: true }), // B2：8–11，止
		M([beat("3"), E, E, E]), // 结尾之后的普通内容
	] });
	A("A(1–4)+B1(5–7)+B2(8–11)：「止」让「2.」括线罩住 8–11，后面的内容不进括线", same(effectiveHouses(sZ().measures), [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 2, 0]) && repeatToggles(sZ()).get(0).end === 10);
	A("A+B1+B2 播放：A → B1 → 跳回 A → B2 → 往后", eq(expandSong(sZ()), [0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 7, 8, 9, 10, 11]));
	A("不标「止」：「2.」只罩段首一格（旧谱行为不变）", same(effectiveHouses(sZ().measures.map(m => ({ ...m, houseEnd: undefined }))), [0, 0, 0, 0, 1, 1, 1, 2, 0, 0, 0, 0]));
	A("「止」在中途：括线到止为止，止之后的反复结束线不归它", same(effectiveHouses([M([E], { house: 2 }), M([E], { houseEnd: true }), M([E]), M([E], { endBar: "repeatEnd" })]), [2, 2, 0, 0]));
	const uZ = unfoldRepeat(sZ(), 0), fZ = foldRepeat(uZ, 0).song;
	A("A+B1+B2：展开覆盖整个 B2（含止的小节），收起后括线范围不变、止清掉、事件流不变", uZ.measures.length === 16 && fZ.measures.length === 12
		&& same(effectiveHouses(fZ.measures), effectiveHouses(sZ().measures)) && fZ.measures.every(m => !m.houseEnd) && evSig(fZ) === evSig(uZ) && evSig(uZ) === evSig(sZ()));

	// 第 1 遍没有结尾而第 2 遍有（展开后删掉第一结尾）：主体最后一小节同时进两个结尾——
	// 现有播放引擎下「2.」前面必须有「1.」才会被演奏
	const s5 = () => ({ id: "b2only", measures: [
		M([beat("1"), beat("1"), beat("1"), beat("1")], { repeatStart: true }),
		M([beat("5"), beat("5"), beat("5"), beat("5")]),
		M([beat("6"), E, E, E], { house: 1, endBar: "repeatEnd" }),
		M([beat("4"), E, E, E], { house: 2 }),
	] });
	const u5 = unfoldRepeat(s5(), 0); u5.measures.splice(2, 1);
	const f5 = foldRepeat(u5, 0).song;
	A("删掉第一结尾再收起：主体最后一小节进两个结尾，事件流不变", f5.measures.length === 4 && f5.measures[0].house == null && f5.measures[0].repeatStart
		&& f5.measures[1].house === 1 && f5.measures[1].endBar === "repeatEnd" && f5.measures[2].house === 2 && f5.measures[3].house === 2 && evSig(f5) === evSig(u5));
	A("只有「2.」没有「1.」的谱：引擎会跳过第二结尾（现存边角），这类段不给展开开关", same(expandSong({ measures: [M([beat("1"), E, E, E], { repeatStart: true, endBar: "repeatEnd" }), M([beat("4"), E, E, E], { house: 2 })] }), [0, 0]) && kinds({ measures: [M([beat("1"), E, E, E], { repeatStart: true, endBar: "repeatEnd" }), M([beat("4"), E, E, E], { house: 2 })] }) === "");
	// 「‖: [1.] :‖ [2.]」——第 2 遍开头全是被跳过的「1.」小节：序列里看不出回跳，遍次必须取引擎的实际演奏遍次
	const sD = () => ({ id: "degen", measures: [
		M([beat("1"), E, E, E], { repeatStart: true, house: 1 }), M([beat("5"), E, E, E], { house: 1 }), M([beat("4"), E, E, E], { house: 1, endBar: "repeatEnd" }),
		M([beat("6"), E, E, E], { house: 2 }), M([beat("2"), E, E, E], { house: 2 }), M([beat("1"), E, E, E]),
	] });
	const uD = unfoldRepeat(sD(), 0);
	A("「‖: [1.] :‖ [2.]」展开：结尾 2 落在第 2 遍（不是整块第 1 遍），且能收回去", same(uD.measures.slice(0, 5).map(m => m.unfold.pass + m.unfold.part), ["11", "11", "11", "22", "22"])
		&& repeatToggles(uD).get(0)?.kind === "fold" && evSig(uD) === evSig(sD()) && same(strip(foldRepeat(uD, 0).song), strip(sD())));
	const sS = { measures: [M([beat("1"), E, E, E], { repeatStart: true, house: 1, endBar: "repeatEnd" }), M([beat("5"), E, E, E])] };
	A("只有一遍的块（第 2 遍整遍被跳过）：不给展开开关、展开返回 null", kinds(sS) === "" && unfoldRepeat(sS, 0) === null && same(expandSong(sS), [0, 1]));
	// 旧版展开把「‖: [1.] :‖ [2.]」整块标成第 1 遍（线上真实谱踩到：记号被抹、收起开关消失）：读出来按新一遍自愈
	const bad = JSON.parse(JSON.stringify(uD)); bad.measures.forEach(m => { if (m.unfold) m.unfold.pass = 1; });
	A("旧数据自愈：同一遍里「结尾 1」之后紧接「结尾 2」读作第 2 遍", same(unfoldPasses(bad.measures), [1, 1, 1, 2, 2, 0]) && same(unfoldPasses(u1.measures), [1, 1, 2, 2, 0]));
	A("旧数据自愈：块首给回收起开关，收起还原成 ‖: [1.] :‖ [2.]，事件流不变", repeatToggles(bad).get(0)?.kind === "fold"
		&& same(strip(foldRepeat(bad, 0).song), strip(sD())) && evSig(foldRepeat(bad, 0).song) === evSig(bad));
	// 收口线：‖: A [1.] :‖ [2.] :‖——结尾 2 末尾的反复结束线是整个反复块的收口线，不回跳
	// （线上真实谱：标了它之后被当成两段式展开、收起时 A 被吞进结尾 1、收口线丢失）
	const sC = () => ({ id: "close", measures: [
		M([beat("1"), E, E, E], { repeatStart: true }), M([beat("5"), E, E, E]),
		M([beat("6"), E, E, E], { house: 1 }), M([beat("4"), E, E, E], { house: 1, endBar: "repeatEnd" }),
		M([beat("2"), E, E, E], { house: 2 }), M([beat("5"), E, E, E], { house: 2, endBar: "repeatEnd" }),
		M([beat("1"), E, E, E]),
	] });
	A("收口线：‖: A [1.] :‖ [2.] :‖ 播放 A B1 A B2（结尾 2 不重弹），「2.」括线罩到收口线", same(expandSong(sC()), [0, 1, 2, 3, 0, 1, 4, 5, 6]) && same(effectiveHouses(sC().measures), [0, 0, 1, 1, 2, 2, 0]));
	const uC = unfoldRepeat(sC(), 0), fC = foldRepeat(uC, 0).song;
	A("收口线：整块按标准两结尾展开成 A B1 A B2（不当成两段式），开关罩到收口线，收起回标准记法、事件流不变", uC.measures.length === 9
		&& same(uC.measures.slice(0, 8).map(m => m.unfold.pass + m.unfold.part), ["1A", "1A", "11", "11", "2A", "2A", "22", "22"])
		&& fC.measures.length === 7 && fC.measures[2].house === 1 && fC.measures[3].endBar === "repeatEnd" && fC.measures[4].house === 2
		&& evSig(fC) === evSig(uC) && evSig(uC) === evSig(sC()) && repeatToggles(sC()).get(0)?.end === 5);
	A("两段式第二段末尾的 :‖ 同样是收口线：第二段（A' 结尾 2）只弹一遍", same(expandSong(pr), [0, 1, 2, 0, 1, 3, 4, 5, 6]));

	// 长度 / 转调
	const u9 = JSON.parse(JSON.stringify(u1)); u9.measures.splice(3, 0, M([beat("3"), E, E, E])); // 第 2 遍共用段多出一小节
	const f9 = foldRepeat(u9, 0).song;
	A("第 2 遍多出一小节 → 进第二结尾开头，事件流不变", f9.measures.length === 5 && f9.measures[2].slots[0].chord.degree === 3 && f9.measures[2].house === 2 && f9.measures[1].house === 1 && evSig(f9) === evSig(u9));
	const u9b = JSON.parse(JSON.stringify(u1)); u9b.measures.splice(1, 0, M([beat("3"), E, E, E])); // 第 1 遍共用段多出一小节
	const f9b = foldRepeat(u9b, 0).song;
	A("第 1 遍多出一小节 → 进第一结尾开头，事件流不变", f9b.measures.length === 5 && f9b.measures[1].slots[0].chord.degree === 3 && f9b.measures[1].house === 1 && f9b.measures[2].endBar === "repeatEnd" && f9b.measures[3].house === 2 && evSig(f9b) === evSig(u9b));
	const ua = JSON.parse(JSON.stringify(u1)); ua.measures[2].keyRoot = 7; ua.measures[2].keyMinor = false;
	const fa = foldRepeat(ua, 0).song;
	A("第 2 遍转调不同（替代拍表达不了）→ 从该小节起改走结尾括线", fa.measures.length === 5 && fa.measures[0].house === 1 && fa.measures[1].endBar === "repeatEnd" && fa.measures[2].house === 2 && fa.measures[2].keyRoot === 7 && evSig(fa) === evSig(ua));

	// 开关落点 / 防御
	A("隐式起点（段首没画 ‖:）：开关落在段首第 1 小节", kinds({ measures: [M([beat("1"), E, E, E]), M([beat("5"), E, E, E], { endBar: "repeatEnd" })] }) === "0:unfold");
	const s7 = { measures: [M([beat("1"), E, E, E], { endBar: "repeatEnd" }), M([beat("5"), E, E, E], { repeatStart: true, endBar: "repeatEnd" })] };
	A("首尾相接的两段反复：各给一个展开开关", kinds(s7) === "0:unfold,1:unfold");
	const u7 = unfoldRepeat(s7, 1);
	A("只展开点中的那一段，另一段原样保留", u7.measures.length === 3 && u7.measures[0].endBar === "repeatEnd" && evSig(u7) === evSig(s7) && kinds(u7) === "0:unfold,1:fold");
	const s8 = song(); s8.measures[0].endBar = "final";
	A("段内夹了终止线（有小节进不了演奏序列）→ 不给展开开关", kinds(s8) === "" && unfoldRepeat(s8, 0) === null);
	const ub = JSON.parse(JSON.stringify(u1)); ub.measures = ub.measures.slice(0, 2);
	A("展开块只剩一遍 → 不可收起", foldRepeat(ub, 0) === null && kinds(ub) === "");
	A("不在反复段内：展开/收起都不作为", unfoldRepeat(u1, 4) === null && foldRepeat(song(), 3) === null);

	// 事件流遍次：第 1 遍走主体、第 2 遍起走替代拍；连续两段时第二段的第 1 遍不走替代
	const withAlt = (base, extra, si, alt) => { const m = M(base.map((t, i) => beat(t, i === si ? { alt2: beat(alt) } : null)), extra); return m; };
	const two = { measures: [
		withAlt(["1", "5", "6", "4"], { repeatStart: true, endBar: "repeatEnd" }, 1, "5m"),
		withAlt(["4", "5", "6", "5"], { repeatStart: true, endBar: "repeatEnd" }, 0, "2"),
	] };
	const twoLin = { measures: [M([beat("1"), beat("5"), beat("6"), beat("4")]), M([beat("1"), beat("5m"), beat("6"), beat("4")]), M([beat("4"), beat("5"), beat("6"), beat("5")]), M([beat("2"), beat("5"), beat("6"), beat("5")])] };
	A("事件流：连续两段，第 1 遍走主体、第 2 遍走替代拍", evSig(two) === evSig(twoLin));
	const twoEnd = { measures: [
		M([beat("1"), beat("5", { alt2: beat("5m") }), E, E], { repeatStart: true }),
		M([beat("4"), E, E, E], { house: 1, endBar: "repeatEnd" }),
		M([beat("6"), E, E, E], { house: 2 }),
		withAlt(["4", "5", "6", "5"], { repeatStart: true, endBar: "repeatEnd" }, 0, "2"),
	] };
	const twoEndLin = { measures: [M([beat("1"), beat("5"), E, E]), M([beat("4"), E, E, E]), M([beat("1"), beat("5m"), E, E]), M([beat("6"), E, E, E]), M([beat("4"), beat("5"), beat("6"), beat("5")]), M([beat("2"), beat("5"), beat("6"), beat("5")])] };
	A("事件流：带结尾的第一段之后，第二段第 1 遍仍走主体", evSig(twoEnd) === evSig(twoEndLin));
}

console.log("== chordChartModel：登录对账（本地 vs 云端，按 id + 内容哈希） ==");
{
	const { diffCharts, toLocalCopy, uploadChart, saveChart, loadCharts, deleteChart, LOCAL_SUFFIX } = await import("../src/utils/chordChartModel.js");
	const base = () => ({ ...createSong("t"), measures: [createMeasure(4)] });
	const c1 = base(); c1.id = "a"; const c2 = base(); c2.id = "b"; const c3 = base(); c3.id = "c"; const c4 = base(); c4.id = "d"; c4.localOnly = true;
	const cloud = [{ ...c1, rev: 5, updatedAt: 100 }, { ...c3, rev: 7, updatedAt: 100 }];
	const local = [{ ...c1, rev: 3, updatedAt: 1 }, { ...c2, rev: 1 }, { ...c3, rev: 7, name: "changed" }, c4];
	const d = diffCharts(local, cloud);
	A("对账：同 id 同内容（rev / updatedAt 不同也算同）→ inSync；云端没有 → notInCloud；同 id 内容不同 → differs；本地谱（localOnly）不参与",
		eq(d.inSync.map(x => x.id), ["a"]) && eq(d.notInCloud.map(x => x.id), ["b"]) && eq(d.differs.map(x => x.id), ["c"]));
	const copy = toLocalCopy(d.differs[0], 123);
	A("本地谱：新 id、名字加「（本地）」、带 localOnly、不带 rev", copy.id !== "c" && copy.name === "changed" + LOCAL_SUFFIX && copy.localOnly === true && copy.rev === undefined && copy.updatedAt === 123);
	A("本地谱：已有后缀不重复加", toLocalCopy({ ...copy, name: "x" + LOCAL_SUFFIX }).name === "x" + LOCAL_SUFFIX);
	// 手动上传：去掉 localOnly 后正常保存（saveChart 对本地谱不下发由 queuePush 前的判断保证，这里验标记与持久化）
	const savedLocal = saveChart({ ...copy, id: "L1" });
	A("本地谱保存后仍带 localOnly 标记（不上传）", savedLocal.localOnly === true && loadCharts().find(x => x.id === "L1")?.localOnly === true);
	const uploaded = uploadChart("L1");
	A("手动上传：去掉 localOnly 标记后保存，内容不变", uploaded && uploaded.localOnly === undefined && loadCharts().find(x => x.id === "L1")?.localOnly === undefined
		&& eq(uploaded.measures, copy.measures));
	deleteChart("L1");
	const { sameContent } = await import("../src/utils/syncEngine.js");
	A("内容哈希（SHA-1）：只差一拍的谱也算不同；键序无关", !sameContent(local[2], { ...local[2], measures: [createMeasure(4)] })
		&& sameContent({ a: 1, b: [{ x: 1, y: 2 }] }, { b: [{ y: 2, x: 1 }], a: 1 }));
}

console.log("== 推弦标记：方向规则 / 画板写入 / 和弦小图渲染 / 避让几何 ==");
{
	const { normalizeBendDir, cycleBendDir, applyBendToData, bendGlyph, stringIndexOf } = await import("../src/utils/bendMark.js");
	const { boardFigData, figSvg, figGeometry } = await import("../src/utils/chordFig.js");
	const { collectSameChordFigs } = await import("../src/utils/chordChartModel.js");
	const { compactChart, expandChart } = await import("../src/utils/chartPack.js");
	const { CONSTS } = await import("../src/constants.js");

	A("推弦方向：1弦只能往+1、6弦只能往-1，中间弦双向", normalizeBendDir(0, -1) === 1 && normalizeBendDir(5, 1) === -1 && normalizeBendDir(2, -1) === -1 && normalizeBendDir(2, 1) === 1);
	A("推弦单击循环：中间弦 无→-1→+1→无", cycleBendDir(2, null) === -1 && cycleBendDir(2, -1) === 1 && cycleBendDir(2, 1) === null);
	A("推弦单击循环：边缘弦只有单方向", cycleBendDir(0, null) === 1 && cycleBendDir(0, 1) === null && cycleBendDir(5, null) === -1 && cycleBendDir(5, -1) === null);
	A("音符 id 解析弦号", stringIndexOf("o-s0") === 0 && stringIndexOf("f7-s4") === 4);

	const baseData = { "f4-s2": { type: "note", color: "mono", color2: null, visibility: "visible" }, "f4-s5": { type: "note", color: "white", visibility: "transparent" } };
	const withBend = applyBendToData(baseData, "f4-s2", -1, "transparent");
	A("推弦写入：只改目标音、保留原颜色与亮度、不动未点亮音", withBend["f4-s2"].bend.dir === -1 && withBend["f4-s2"].color === "mono" && !withBend["f4-s5"].bend);
	A("推弦幂等：同方向写回返回原引用（不产空撤销步）", applyBendToData(withBend, "f4-s2", -1, "transparent") === withBend);
	A("推弦落在未点亮音上不生效（返回原引用）", applyBendToData(baseData, "f4-s5", -1, "transparent") === baseData);
	const clearedBend = applyBendToData(withBend, "f4-s2", null, "transparent");
	A("清除推弦后不带 bend 字段", clearedBend["f4-s2"] && !("bend" in clearedBend["f4-s2"]));

	const figInput = { ...withBend, "f4-s1": { type: "note", color: "mono", visibility: "visible", bend: { dir: 1 } } };
	const bFig = boardFigData(figInput, { degree: 2, acc: 0, quality: "m" }, C);
	const svgBendH = figSvg(bFig, { orientation: "h", degMode: "chord" });
	const svgBendV = figSvg(bFig, { orientation: "v", degMode: "chord" });
	const dotCircles = s => (s.match(/<circle /g) || []).length;
	const bendGroups = s => (s.match(/class="chord-bend"/g) || []).length;
	A("boardFigData 把推弦方向带进可见点，不额外造点", bFig.points.length === 2 && bFig.points.some(p => p.bend === -1) && bFig.points.some(p => p.bend === 1));
	A("小图横竖版都画推弦记号且不增加音符圆点（终点无点）", bendGroups(svgBendH) === 2 && bendGroups(svgBendV) === 2 && dotCircles(svgBendH) === 2 && svgBendH.includes("<polygon"));
	A("小图推弦层画在圆点下层（线身从圆周长出、不叠度数文字）", svgBendH.indexOf('class="chord-bend"') < svgBendH.indexOf("<circle"));
	A("无推弦的小图不输出推弦节点", bendGroups(figSvg(boardFigData(baseData, null, C), {})) === 0);

	// 「最近同和弦」去重：推弦方向不同不算同一张图，方向相同（不同对象/键序）算同一张
	const mkFigMeasure = (fig) => ({ ...createMeasure(4), slots: [{ kind: "chord", chord: { degree: 6, acc: 0, quality: "m" }, fig }, { kind: "empty" }, { kind: "empty" }, { kind: "empty" }] });
	const fa = { "f4-s2": { type: "note", color: "mono", visibility: "visible", bend: { dir: -1 } } };
	const fb = { "f4-s2": { type: "note", color: "mono", visibility: "visible", bend: { dir: 1 } } };
	A("同和弦收集：推弦方向不同不去重、相同则去重",
		collectSameChordFigs([mkFigMeasure(fa), mkFigMeasure(fb)], 9, "m", () => C).length === 2
		&& collectSameChordFigs([mkFigMeasure(fa), mkFigMeasure(JSON.parse(JSON.stringify(fa)))], 9, "m", () => C).length === 1);

	// chartPack 往返保留 note.bend
	const songWithBend = { ...createSong("smoke-bend"), measures: [mkFigMeasure(withBend)] };
	const roundTrip = expandChart(compactChart(songWithBend));
	A("chartPack 打包/解包往返不丢音符上的 bend 字段", eq(roundTrip.measures[0].slots[0].fig, withBend));

	// 避让几何不变量：推弦箭头任何一笔（含线宽一半的墨迹）都不压本音或邻弦/邻品圆点
	const distSeg = (p, a, b) => {
		const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1e-9;
		let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
		t = Math.max(0, Math.min(1, t));
		return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
	};
	// 推弦层在圆点下层：弧形线身在本音圆内的部分被不透明圆点盖住，采样圆外可见段墨迹；
	// 燕尾箭头整体在圆外（含对本音圆也有正间隙），对其他所有圆也有正间隙
	const glyphClearance = (g, r, strokeW, dots, selfC) => {
		const samples = [];
		for (let i = 0; i <= 32; i++) {
			const t = i / 32, u = 1 - t;
			samples.push({
				x: u * u * u * g.s.x + 3 * u * u * t * g.c1.x + 3 * u * t * t * g.c2.x + t * t * t * g.bx.x,
				y: u * u * u * g.s.y + 3 * u * u * t * g.c1.y + 3 * u * t * t * g.c2.y + t * t * t * g.bx.y,
			});
		}
		const poly = [g.e, g.p1, g.p2];
		let minGap = Infinity;
		for (const d of dots) {
			const isSelf = Math.hypot(d.x - selfC.x, d.y - selfC.y) < 1e-3;
			if (!isSelf) {
				for (let i = 0; i < samples.length - 1; i++) {
					const a = samples[i], b = samples[i + 1];
					if (Math.hypot(a.x - selfC.x, a.y - selfC.y) < r && Math.hypot(b.x - selfC.x, b.y - selfC.y) < r) continue;
					minGap = Math.min(minGap, distSeg({ x: d.x, y: d.y }, a, b) - strokeW / 2 - d.r);
				}
			}
			for (let i = 0; i < poly.length; i++) minGap = Math.min(minGap, distSeg({ x: d.x, y: d.y }, poly[i], poly[(i + 1) % poly.length]) - d.r);
		}
		return minGap;
	};
	let minFigInkGap = Infinity, minScoreInkGap = Infinity, minBoardInkGap = Infinity;
	for (const orientation of ["h", "v"])
		for (const size of [40, 56, 112, 144, 176])
			for (const window of [4, 10])
				for (const deg of [true, false]) {
					const G = figGeometry({ window, startFret: 1 }, { orientation, size, compact: size <= 44 });
					const { pt, cell, cellS, cellF } = G;
					const p0 = pt(0, 0), pf = pt(1, 0), ps = pt(0, cellS);
					const fretUnit = { x: pf.x - p0.x, y: pf.y - p0.y };
					const stringUnit = { x: (ps.x - p0.x) / cellS, y: (ps.y - p0.y) / cellS };
					const r = (deg ? 0.42 : 0.40) * cell, strokeW = 1.20 * cell / 9;
					const dots = [];
					for (let s = 0; s < 6; s++) for (let f = 0; f < window; f++) dots.push({ ...pt((f + 0.5) * cellF, s * cellS), r });
					for (const dir of [-1, 1]) {
						const si = dir === -1 ? 1 : 0;
						const c = pt(0.5 * cellF, si * cellS);
						const g = bendGlyph({ cx: c.x, cy: c.y, r, stringSpacing: cellS, fretSpacing: cellF, dir, fretUnit, stringUnit });
						const gap = glyphClearance(g, r, strokeW, dots, { x: c.x, y: c.y });
						minFigInkGap = Math.min(minFigInkGap, gap);
						if (size >= 112) minScoreInkGap = Math.min(minScoreInkGap, gap);
					}
				}
	// 指板（FretboardSVG）：弦距 60、品距 80、圆半径 20、线宽 2.2，满布邻弦/邻品音符也不压
	{
		const r = CONSTS.circleRadius, S = CONSTS.stringSpacing, F = CONSTS.fretWidth, strokeW = 2.2, dots = [];
		for (let s = 0; s < 6; s++) for (let f = -2; f <= 2; f++) dots.push({ x: f * F, y: s * S, r });
		for (const [si, dir] of [[0, 1], [1, -1], [1, 1], [5, -1]]) {
			const g = bendGlyph({ cx: 0, cy: si * S, r, stringSpacing: S, fretSpacing: F, dir });
			minBoardInkGap = Math.min(minBoardInkGap, glyphClearance(g, r, strokeW, dots, { x: 0, y: si * S }));
		}
	}
	A("推弦几何避让：小图全尺寸/横竖/疏密矩阵下不压任何圆点（间隙 > 0.3px）", minFigInkGap > 0.3, `minGap=${minFigInkGap.toFixed(2)}px`);
	A("推弦几何避让：谱面标准尺寸(112/144/176)下净墨迹间隙 > 0.9px", minScoreInkGap > 0.9, `minGap=${minScoreInkGap.toFixed(2)}px`);
	A("推弦几何避让：指板满布圆点下墨迹间隙充裕（> 4px）", minBoardInkGap > 4, `minGap=${minBoardInkGap.toFixed(2)}px`);
}

console.log("== 谱面导出：PDF 二进制装配 / 整行分页 ==");
{
	const { buildImagePdf, buildExportRows, packExportRows } = await import("../src/utils/pdfExport.js");
	const dec = new TextDecoder();
	const s = { measures: Array.from({ length: 10 }, (_, i) => ({ ...createMeasure(4), lineBreak: i === 5 })) };
	const rows = buildExportRows(s, 4);
	A("导出切行：每行 per 小节 + lineBreak 手动换行", eq(rows, [[0, 1, 2, 3], [4], [5, 6, 7, 8], [9]]));
	const ranges = packExportRows([100, 100, 100, 100, 100], 250, 20);
	A("PDF 分页：不劈行、行高+间距不超页预算、连续覆盖全部行",
		eq(ranges, [{ start: 0, count: 2 }, { start: 2, count: 2 }, { start: 4, count: 1 }])
		&& ranges.reduce((acc, r) => acc + r.count, 0) === 5);
	A("PDF 分页：单行超高也独占一页不卡死", eq(packExportRows([500, 100], 200, 20), [{ start: 0, count: 1 }, { start: 1, count: 1 }]));

	const mkJpeg = (fill) => { const a = new Uint8Array(64); a[0] = 0xff; a[1] = 0xd8; a.fill(fill, 2, 62); a[62] = 0xff; a[63] = 0xd9; return a; };
	const j1 = mkJpeg(0x11), j2 = mkJpeg(0x22);
	const pdf = buildImagePdf([{ bytes: j1, width: 2800, height: 1980 }, { bytes: j2, width: 2800, height: 1980 }], { pageWidthPt: 842, pageHeightPt: 595, title: "测试谱" });
	const tailStr = dec.decode(pdf.subarray(pdf.length - 200));
	const headAscii = dec.decode(pdf.map(b => (b === 10 || b === 13 || (b >= 32 && b <= 126)) ? b : 46));
	A("PDF 头尾标记与多页计数正确", dec.decode(pdf.subarray(0, 8)) === "%PDF-1.4" && tailStr.includes("%%EOF") && headAscii.includes("/Count 2"));

	const sxMatch = /startxref\n(\d+)\n%%EOF\s*$/.exec(tailStr);
	const xrefOff = sxMatch ? Number(sxMatch[1]) : -1;
	A("PDF startxref 精确指向 xref 表起始字节", xrefOff > 0 && dec.decode(pdf.subarray(xrefOff, xrefOff + 4)) === "xref");

	const xrefText = dec.decode(pdf.subarray(xrefOff));
	const sizeMatch = /\/Size (\d+)/.exec(xrefText);
	const size = sizeMatch ? Number(sizeMatch[1]) : 0;
	const entries = xrefText.split("\n").slice(2, 2 + size);
	let offOk = entries.length === size;
	for (let id = 1; id <= size - 1; id++) {
		const off = Number((entries[id] || "").slice(0, 10));
		const head = dec.decode(pdf.subarray(off, off + 32));
		if (!head.startsWith(`${id} 0 obj\n`)) offOk = false;
	}
	A("PDF 所有 xref 字节偏移逐对象精确落在对象头", offOk && size === 10);

	// 图像 stream：Length 精确且紧邻字节就是完整 JPEG、后跟 \nendstream（Length 差一就会让 PDF 阅读器解析崩）
	const asciiView = dec.decode(pdf.map(b => (b === 10 || b === 13 || (b >= 32 && b <= 126)) ? b : 46));
	const lenRe = /\/Filter \/DCTDecode \/Length (\d+) >>\nstream\n/g;
	const matches = [...asciiView.matchAll(lenRe)];
	let streamOk = matches.length === 2;
	matches.forEach((m, i) => {
		const src = i === 0 ? j1 : j2;
		const dataStart = m.index + m[0].length;
		const actual = pdf.subarray(dataStart, dataStart + src.length);
		const endTail = dec.decode(pdf.subarray(dataStart + src.length, dataStart + src.length + 10));
		if (Number(m[1]) !== src.length || endTail !== "\nendstream" || actual.some((v, k) => v !== src[k])) streamOk = false;
	});
	A("PDF 图像流 Length 精确且二进制逐字节嵌入无损", streamOk);
	A("PDF 中文标题以 UTF-16BE hex 写入", asciiView.includes(`<FEFF${[..."测试谱"].map(c => c.charCodeAt(0).toString(16).padStart(4, "0")).join("")}>`));
}

console.log(fail ? `\n✗ ${fail}/${n} 断言失败` : `\n✓ 全部 ${n} 项断言通过`);
process.exit(fail ? 1 : 0);