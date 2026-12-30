// 统一线性图标集（24 网格 / 描边 2 / 圆头圆角 / currentColor）。
// 界面里的"图标"原先是 emoji 与 unicode 符号混用（⚙ 👤 🗑 ⇪ ✎ ⇩ ✕ ⋯ 🔗）：线宽、基线、颜色各不相同，
// emoji 还跟着系统字体变形。现在图标语义一律走这一套；音乐记号（♭ ♯ ♮ ♩）与键盘提示（⏎ ⇥ ⇤）是文本，不动。
import React from "react";
import "./icons.css";

const base = (size) => ({
	className: "ui-icon",
	width: size,
	height: size,
	viewBox: "0 0 24 24",
	fill: "none",
	stroke: "currentColor",
	strokeWidth: 2,
	strokeLinecap: "round",
	strokeLinejoin: "round",
	"aria-hidden": true,
});

export function IconSliders({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<line x1="4" y1="21" x2="4" y2="14" />
			<line x1="4" y1="10" x2="4" y2="3" />
			<line x1="12" y1="21" x2="12" y2="12" />
			<line x1="12" y1="8" x2="12" y2="3" />
			<line x1="20" y1="21" x2="20" y2="16" />
			<line x1="20" y1="12" x2="20" y2="3" />
			<line x1="1" y1="14" x2="7" y2="14" />
			<line x1="9" y1="8" x2="15" y2="8" />
			<line x1="17" y1="16" x2="23" y2="16" />
		</svg>
	);
}

export function IconUser({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
			<circle cx="12" cy="7" r="4" />
		</svg>
	);
}

export function IconPower({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<path d="M18.36 6.64a9 9 0 1 1-12.73 0" />
			<line x1="12" y1="2" x2="12" y2="12" />
		</svg>
	);
}

export function IconAlert({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
			<line x1="12" y1="9" x2="12" y2="13" />
			<line x1="12" y1="17" x2="12.01" y2="17" />
		</svg>
	);
}

export function IconPlus({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<line x1="12" y1="5" x2="12" y2="19" />
			<line x1="5" y1="12" x2="19" y2="12" />
		</svg>
	);
}

export function IconUpload({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
			<polyline points="17 8 12 3 7 8" />
			<line x1="12" y1="3" x2="12" y2="15" />
		</svg>
	);
}

export function IconDownload({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
			<polyline points="7 10 12 15 17 10" />
			<line x1="12" y1="15" x2="12" y2="3" />
		</svg>
	);
}

export function IconTrash({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<polyline points="3 6 21 6" />
			<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
			<path d="M10 11v6" />
			<path d="M14 11v6" />
			<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
		</svg>
	);
}

export function IconCopy({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<rect x="9" y="9" width="11" height="11" rx="2" />
			<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
		</svg>
	);
}

export function IconEdit({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />
		</svg>
	);
}

export function IconX({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<line x1="18" y1="6" x2="6" y2="18" />
			<line x1="6" y1="6" x2="18" y2="18" />
		</svg>
	);
}

export function IconCheckSquare({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<polyline points="9 11 12 14 22 4" />
			<path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
		</svg>
	);
}

export function IconLink({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
			<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
		</svg>
	);
}

export function IconArrowLeft({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<line x1="19" y1="12" x2="5" y2="12" />
			<polyline points="12 19 5 12 12 5" />
		</svg>
	);
}

export function IconMore({ size = 16 }) {
	return (
		<svg {...base(size)}>
			<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" />
			<circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
			<circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" />
		</svg>
	);
}

export function IconCaret({ size = 14 }) {
	return (
		<svg {...base(size)}>
			<polyline points="6 9 12 15 18 9" />
		</svg>
	);
}
