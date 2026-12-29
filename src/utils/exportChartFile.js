// 和弦谱导出为 PNG 长图 / PDF（多页 A4 横向，整行分页不裁行）——
// 做法：渲染白底导出专用组件 → SVG <foreignObject> 栅格化为高清 canvas → PNG 下载 / JPEG 嵌入 PDF。
import React from "react";
import { createRoot } from "react-dom/client";
import { ChartExportSheet, PDF_LAYOUT, LONG_LAYOUT } from "../components/ChartExportSheet.jsx";
import { buildImagePdf, buildExportRows, packExportRows } from "./pdfExport.js";
import { EXPORT_PAPER } from "../colorConfig.js";

function safeFileName(name) {
	const s = String(name || "chord-chart").trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 120);
	return s || "chord-chart";
}

function nextPaint() {
	return new Promise(resolve => {
		const t = setTimeout(resolve, 80);
		if (typeof requestAnimationFrame === "function") {
			requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); resolve(); }));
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

async function elementToCanvas(el, scale) {
	if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) { /* 忽略 */ } }
	const w = Math.ceil(el.getBoundingClientRect().width || el.offsetWidth);
	const h = Math.ceil(el.getBoundingClientRect().height || el.offsetHeight);
	if (w <= 0 || h <= 0) throw new Error("导出画布尺寸为空");
	const clone = el.cloneNode(true);
	clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
	clone.style.margin = "0";
	clone.style.width = `${w}px`;
	clone.style.height = `${h}px`;
	const xhtml = new XMLSerializer().serializeToString(clone);
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${xhtml}</foreignObject></svg>`;
	// 注意：必须用 data: URL 加载 SVG——blob: URL 的 SVG 含 <foreignObject> 在 Chromium 里会污染 canvas（toBlob/getImageData 报 SecurityError）
	const bytes = new TextEncoder().encode(svg);
	let bin = "";
	for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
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
	ctx.fillStyle = EXPORT_PAPER.white;
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
	return canvas;
}

function toBlobAsync(canvas, type, quality) {
	return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error("图像编码失败"))), type, quality));
}

function jpegDataUrlToBytes(dataUrl) {
	const b64 = String(dataUrl).split(",")[1] || "";
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

// opts: { display, figOpts, per, showLyrics }
export async function exportChartPng(song, opts = {}) {
	const rows = buildExportRows(song, opts.per || 4);
	const host = document.createElement("div");
	host.style.cssText = `position:fixed;left:-100000px;top:0;width:${LONG_LAYOUT.width}px;pointer-events:none;background:${EXPORT_PAPER.white};`;
	document.body.appendChild(host);
	const root = createRoot(host);
	try {
		const sheetProps = { song, display: opts.display || "degree", figOpts: opts.figOpts, per: opts.per || 4, showLyrics: opts.showLyrics !== false };
		root.render(React.createElement(ChartExportSheet, { ...sheetProps, mode: "long", pageRows: rows, layout: LONG_LAYOUT }));
		await nextPaint();
		const node = host.querySelector("[data-export-sheet]") || host.firstElementChild;
		if (!node) throw new Error("谱面未渲染完成");
		const w = Math.ceil(node.getBoundingClientRect().width), h = Math.ceil(node.getBoundingClientRect().height);
		// 超长高歌自动降采样，保证浏览器 canvas 尺寸/像素上限安全
		const scale = Math.max(0.8, Math.min(2.2, 15000 / h, Math.sqrt(60e6 / (w * h))));
		const canvas = await elementToCanvas(node, scale);
		const blob = await toBlobAsync(canvas, "image/png");
		downloadBlob(blob, `${safeFileName(song.name)}.png`);
		return { width: canvas.width, height: canvas.height, bytes: blob.size, pages: 1 };
	} finally {
		root.unmount();
		host.remove();
	}
}

export async function exportChartPdf(song, opts = {}) {
	const rows = buildExportRows(song, opts.per || 4);
	const L = PDF_LAYOUT;
	const budget = L.pageH - L.padTop - L.padBottom - L.headerFullH - L.headerGap - L.footerReserve;
	const host = document.createElement("div");
	host.style.cssText = `position:fixed;left:-100000px;top:0;width:${L.pageW}px;pointer-events:none;background:${EXPORT_PAPER.white};`;
	document.body.appendChild(host);
	const root = createRoot(host);
	try {
		// 1. 先渲染一次与页宽完全相同的连排版，实测每一行的真实高度再按整行分页（绝不裁断任何一行）
		const sheetProps = { song, display: opts.display || "degree", figOpts: opts.figOpts, per: opts.per || 4, showLyrics: opts.showLyrics !== false };
		root.render(React.createElement(ChartExportSheet, { ...sheetProps, mode: "long", pageRows: rows, layout: L }));
		await nextPaint();
		if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) { /* 忽略 */ } }
		const rowEls = [...host.querySelectorAll("[data-export-row]")];
		const heights = rows.map((_, i) => rowEls[i] ? Math.ceil(rowEls[i].getBoundingClientRect().height) : 90);
		const ranges = packExportRows(heights, budget, L.rowGap);

		// 2. 逐页渲染 → 高清 JPEG（≈240 DPI）→ 装进 PDF
		const pages = [];
		for (let i = 0; i < ranges.length; i++) {
			const { start, count } = ranges[i];
			const pageRowIndices = rows.slice(start, start + count);
			root.render(React.createElement(ChartExportSheet, { ...sheetProps, mode: "page", pageRows: pageRowIndices, pageIndex: i, pageCount: ranges.length, layout: L }));
			await nextPaint();
			const node = host.firstElementChild;
			if (!node) throw new Error("PDF 页渲染失败");
			const canvas = await elementToCanvas(node, 2.5); // 2800×1980 px ≈ 238 DPI（A4 横向）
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
