import React, { useCallback, useMemo, useState } from 'react';
import { useLanguage, zh } from '../i18n';
import audioService from '../services/audioService';
import './ToolsPage.css';

// 工具页（#/tools）：目前只有钢琴——点键即发声，键面标音名（A4、G5 这种带八度的写法）。
// 音域 C3–C6：够弹常见旋律，又不会把键挤得按不准；窄屏横向滚动。
// 发声走 audioService 的原生 WebAudio 拨弦音（三角波），不依赖吉他采样的 CDN 与音域。

const WHITE_NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const BLACK_AFTER = { 0: 'C#', 1: 'D#', 3: 'F#', 4: 'G#', 5: 'A#' }; // 白键下标 → 它右侧的黑键
const FIRST_OCTAVE = 3;
const LAST_OCTAVE = 6;
const NOTE_SECONDS = 0.9;

function buildKeys() {
	const whites = [];
	const blacks = [];
	for (let octave = FIRST_OCTAVE; octave <= LAST_OCTAVE; octave++) {
		WHITE_NAMES.forEach((name, i) => {
			if (octave === LAST_OCTAVE && i > 0) return; // 顶端只留 C6
			const index = whites.length;
			whites.push({ name: `${name}${octave}` });
			const sharp = BLACK_AFTER[i];
			// 最高八度只有 C6：它右侧没有白键，再放黑键会悬出琴外
			if (sharp && octave < LAST_OCTAVE) blacks.push({ name: `${sharp}${octave}`, after: index + 1 }); // after = 右侧白键序号（黑键落点）
		});
	}
	return { whites, blacks };
}

const KEYS = buildKeys();
const WHITE_COUNT = KEYS.whites.length;

export function ToolsPage() {
	const { t } = useLanguage();
	const tt = t?.tools ?? zh.tools;
	const [last, setLast] = useState(null); // 最近按下的音名

	const play = useCallback((name) => {
		try { audioService.playNativeNote(name, NOTE_SECONDS); } catch (e) { /* 无音频环境：静默 */ }
		setLast(name);
	}, []);

	const freq = useMemo(() => (last ? audioService.noteToFrequency(last) : null), [last]);

	return (
		<div className="tools-page">
			<section className="tools-card">
				<h1 className="tools-title">{tt.piano}</h1>
				<p className="tools-hint">{tt.pianoHint}</p>

				<div className="tools-readout">
					<span className="tools-readout-item"><em>{tt.noteLabel}</em>{last || '—'}</span>
					<span className="tools-readout-item"><em>{tt.freqLabel}</em>{freq ? `${freq.toFixed(1)} Hz` : '—'}</span>
				</div>

				<div className="tools-piano-scroll">
					<div className="tools-piano">
						{KEYS.whites.map((k) => (
							<button
								key={k.name}
								type="button"
								className={`tools-key white${last === k.name ? ' on' : ''}`}
								onClick={() => play(k.name)}
								aria-label={k.name}
							>
								<span className="tools-key-label">{k.name}</span>
							</button>
						))}
						{KEYS.blacks.map((k) => (
							<button
								key={k.name}
								type="button"
								className={`tools-key black${last === k.name ? ' on' : ''}`}
								style={{ left: `${(k.after / WHITE_COUNT) * 100}%`, width: `${(0.62 / WHITE_COUNT) * 100}%` }}
								onClick={() => play(k.name)}
								aria-label={k.name}
							>
								<span className="tools-key-label">{k.name}</span>
							</button>
						))}
					</div>
				</div>
			</section>
		</div>
	);
}
