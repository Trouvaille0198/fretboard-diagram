// 和弦谱所见即所得导出（PNG 长图 / PDF 多页 A4 横向，整行分页不裁行）——
// 100% 复用页面同一套 ChartSheet 组件与当前页面样式表（自动跟随当前深色/浅色主题、简略模式、记谱形式、指法图与推弦样式）。
import React from "react";
import { createRoot } from "react-dom/client";
import { ChartSheet } from "../components/chart/ChartSheet.jsx";
import { buildChartLayout } from "./chartSheetLayout.js";
import { normalizeFigOpts } from "./chordChartModel.js";
import { buildImagePdf, packExportRows } from "./pdfExport.js";
import { CANVAS_COLORS } from "../colorConfig.js";

const LONG_WIDTH = 1280;
const PDF_PAGE_W = 1280;
const PDF_PAGE_H = 905; // A4 横向纵横比 842/595 ≈ 1.4151 → 1280 / 905 = 1.4144

function safeFileName(name) {
	const s = String(name || "chord-chart").trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 120);
	return s || "chord-chart";
}

function nextPaint() {
	return new Promise((resolve) => {
		const t = setTimeout(resolve, 90);
		if (typeof requestAnimationFrame === "function") {
			requestAnimationFrame(() =>
				requestAnimationFrame(() => {
					clearTimeout(t);
					resolve();
				})
			);
		}
	});
}

function downloadBlob(blob, filename) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// 收集当前页面全部生效的 CSS 规则并改写 html[data-theme=...] → [data-theme=...]，
// 使克隆进 SVG <foreignObject> 内的谱面在深色与浅色主题下均与页面逐像素一致。
function collectPageCss() {
	const parts = [];
	for (const sheet of Array.from(document.styleSheets || [])) {
		let rules;
		try {
			rules = sheet.cssRules;
		} catch (e) {
			continue;
		}
		if (!rules) continue;
		for (const r of Array.from(rules)) {
			parts.push(r.cssText);
		}
	}
	const raw = parts.join("\n").replace(/\bhtml\[data-theme=/gi, "[data-theme=");
	// 导出容器内禁用动画，避免捕获到入场半透明帧
	return `${raw}\n*, *::before, *::after { animation: none !important; transition: none !important; } /* lint-allow-important 防御性覆写 */`;
}

function currentThemeAttr() {
	return document.documentElement.getAttribute("data-theme") || "";
}

async function elementToCanvas(el, scale, themeAttr) {
	if (document.fonts && document.fonts.ready) {
		try {
			await document.fonts.ready;
		} catch (e) {
			/* 忽略 */
		}
	}
	const rect = el.getBoundingClientRect();
	const w = Math.ceil(rect.width || el.offsetWidth);
	const h = Math.ceil(rect.height || el.offsetHeight);
	if (w <= 0 || h <= 0) throw new Error("导出画布尺寸为空");

	const scoreNode = el.querySelector("[data-export-sheet]") || el;
	const cs = getComputedStyle(scoreNode);
	const bgColor =
		cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent"
			? cs.backgroundColor
			: themeAttr === "light"
				? "#ffffff"
				: CANVAS_COLORS.bgFallback;

	const clone = el.cloneNode(true);
	clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
	if (themeAttr) clone.setAttribute("data-theme", themeAttr);
	clone.style.margin = "0";
	clone.style.width = `${w}px`;
	clone.style.height = `${h}px`;
	clone.style.background = bgColor;
	clone.style.fontFamily = getComputedStyle(document.body).fontFamily || "sans-serif";

	const cssText = collectPageCss().replace(/]]>/g, "]]]]><![CDATA[>");
	const xhtml = new XMLSerializer().serializeToString(clone);
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
		`<style><![CDATA[${cssText}]]></style>` +
		`<foreignObject x="0" y="0" width="${w}" height="${h}">${xhtml}</foreignObject></svg>`;

	// 必须用 data: URL 加载含 <foreignObject> 的 SVG，blob: URL 在 Chromium 会污染 canvas
	const bytes = new TextEncoder().encode(svg);
	let bin = "";
	for (let i = 0; i < bytes.length; i += 32768) {
		bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
	}
	const dataUrl = `data:image/svg+xml;base64,${btoa(bin)}`;

	const img = new Image();
	img.decoding = "sync";
	img.src = dataUrl;
	await new Promise((res, rej) => {
		img.onload = () => res();
		img.onerror = () => rej(new Error("谱面图像渲染失败"));
	});

	const canvas = document.createElement("canvas");
	canvas.width = Math.round(w * scale);
	canvas.height = Math.round(h * scale);
	const ctx = canvas.getContext("2d");
	ctx.fillStyle = bgColor;
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
	return canvas;
}

function toBlobAsync(canvas, type, quality) {
	return new Promise((res, rej) =>
		canvas.toBlob((b) => (b ? res(b) : rej(new Error("图像编码失败"))), type, quality)
	);
}

function jpegDataUrlToBytes(dataUrl) {
	const b64 = String(dataUrl).split(",")[1] || "";
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

function ExportFrame({ children, width, height, themeAttr }) {
	return React.createElement(
		"div",
		{
			className: "cc-page",
			"data-theme": themeAttr || undefined,
			style: {
				width,
				height: height || "auto",
				minHeight: 0,
				padding: 0,
				position: "relative",
				overflow: height ? "hidden" : "visible",
				boxSizing: "border-box",
			},
		},
		children
	);
}

// opts: { display, figOpts, per, showLyrics, compactView }
export async function exportChartPng(song, opts = {}) {
	const per = Math.max(2, Math.min(8, Math.floor(Number(opts.per) || 4)));
	const figOpts = normalizeFigOpts(opts.figOpts || song.figOpts || {});
	const layout = buildChartLayout(song, per);
	const themeAttr = currentThemeAttr();

	const host = document.createElement("div");
	host.style.cssText = `position:fixed;left:-100000px;top:0;width:${LONG_WIDTH}px;pointer-events:none;`;
	document.body.appendChild(host);
	const root = createRoot(host);
	try {
		root.render(
			React.createElement(
				ExportFrame,
				{ width: LONG_WIDTH, themeAttr },
				React.createElement(ChartSheet, {
					song,
					layout,
					mode: "export",
					display: opts.display || "degree",
					figOpts,
					compactView: !!opts.compactView,
					lyricsOn: opts.showLyrics !== false,
				})
			)
		);
		await nextPaint();
		const frame = host.firstElementChild;
		if (!frame) throw new Error("谱面未渲染完成");
		const w = Math.ceil(frame.getBoundingClientRect().width);
		const h = Math.ceil(frame.getBoundingClientRect().height);
		const scale = Math.max(0.8, Math.min(2.0, 15000 / h, Math.sqrt(60e6 / (w * h))));
		const canvas = await elementToCanvas(frame, scale, themeAttr);
		const blob = await toBlobAsync(canvas, "image/png");
		downloadBlob(blob, `${safeFileName(song.name)}.png`);
		return { width: canvas.width, height: canvas.height, bytes: blob.size, pages: 1 };
	} finally {
		root.unmount();
		host.remove();
	}
}

export async function exportChartPdf(song, opts = {}) {
	const per = Math.max(2, Math.min(8, Math.floor(Number(opts.per) || 4)));
	const figOpts = normalizeFigOpts(opts.figOpts || song.figOpts || {});
	const layout = buildChartLayout(song, per);
	const themeAttr = currentThemeAttr();

	const host = document.createElement("div");
	host.style.cssText = `position:fixed;left:-100000px;top:0;width:${PDF_PAGE_W}px;pointer-events:none;`;
	document.body.appendChild(host);
	const root = createRoot(host);
	try {
		// 1. 先按页宽整首渲染，实测头部高、行间距与每一行真实高度再整行分页（绝不裁断任何一行）
		root.render(
			React.createElement(
				ExportFrame,
				{ width: PDF_PAGE_W, themeAttr },
				React.createElement(ChartSheet, {
					song,
					layout,
					mode: "export",
					display: opts.display || "degree",
					figOpts,
					compactView: !!opts.compactView,
					lyricsOn: opts.showLyrics !== false,
				})
			)
		);
		await nextPaint();
		if (document.fonts && document.fonts.ready) {
			try {
				await document.fonts.ready;
			} catch (e) {
				/* 忽略 */
			}
		}

		const scoreEl = host.querySelector("[data-export-sheet]");
		const headEl = host.querySelector("[data-export-header]");
		const bodyEl = host.querySelector("[data-export-body]");
		const rowEls = [...host.querySelectorAll("[data-export-row]")];
		const padTop = scoreEl ? parseFloat(getComputedStyle(scoreEl).paddingTop) || 36 : 36;
		const padBottom = scoreEl ? parseFloat(getComputedStyle(scoreEl).paddingBottom) || 36 : 36;
		const rowGap = bodyEl ? parseFloat(getComputedStyle(bodyEl).rowGap) || 20 : 20;
		const headH = headEl ? Math.ceil(headEl.getBoundingClientRect().height) + (parseFloat(getComputedStyle(headEl).marginBottom) || 22) : 96;
		const footerReserve = 28;
		const budget = Math.max(240, PDF_PAGE_H - padTop - padBottom - headH - footerReserve);
		const heights = layout.rows.map((_, i) => (rowEls[i] ? Math.ceil(rowEls[i].getBoundingClientRect().height) : 100));
		const ranges = packExportRows(heights, budget, rowGap);

		// 2. 逐页渲染 → 高清 JPEG（≈220 DPI，A4 横向）→ 装配 PDF
		const pages = [];
		for (let i = 0; i < ranges.length; i++) {
			const { start, count } = ranges[i];
			const pageRows = layout.rows.slice(start, start + count);
			root.render(
				React.createElement(
					ExportFrame,
					{ width: PDF_PAGE_W, height: PDF_PAGE_H, themeAttr },
					React.createElement(ChartSheet, {
						song,
						layout,
						rows: pageRows,
						mode: "export",
						display: opts.display || "degree",
						figOpts,
						compactView: !!opts.compactView,
						lyricsOn: opts.showLyrics !== false,
						compactHeader: i > 0,
						pageIndex: i,
						pageCount: ranges.length,
					})
				)
			);
			await nextPaint();
			const frame = host.firstElementChild;
			const sheet = frame?.querySelector("[data-export-sheet]");
			if (sheet) sheet.style.height = `${PDF_PAGE_H}px`;
			if (!frame) throw new Error("PDF 页渲染失败");
			const canvas = await elementToCanvas(frame, 2.0, themeAttr);
			const bytes = jpegDataUrlToBytes(canvas.toDataURL("image/jpeg", 0.93));
			pages.push({ bytes, width: canvas.width, height: canvas.height });
		}
		const pdfBytes = buildImagePdf(pages, { pageWidthPt: 842, pageHeightPt: 595, title: song.name || "chord-chart" });
		const blob = new Blob([pdfBytes], { type: "application/pdf" });
		downloadBlob(blob, `${safeFileName(song.name)}.pdf`);
		return { pageCount: pages.length, bytes: blob.size, pageWidth: pages[0]?.width, pageHeight: pages[0]?.height };
	} finally {
		root.unmount();
		host.remove();
	}
}
