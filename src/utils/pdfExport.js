// 纯 JS 导出辅助：PDF 装配（内嵌 JPEG 图像，多页）与谱面行构建/分页（无 DOM 依赖，可 Node 冒烟）

const encoder = new TextEncoder();
const ascii = (s) => encoder.encode(s);

function concatBytes(chunks) {
	let total = 0;
	for (const c of chunks) total += c.length;
	const out = new Uint8Array(total);
	let o = 0;
	for (const c of chunks) { out.set(c, o); o += c.length; }
	return out;
}

// UTF-16BE hex PDF 字符串（用于文档 Title 元数据，支持中文曲名）
function pdfUtf16Hex(str) {
	let out = "<FEFF";
	const s = String(str || "");
	for (let i = 0; i < s.length; i++) out += s.charCodeAt(i).toString(16).padStart(4, "0");
	return out + ">";
}

// pages: [{ bytes: Uint8Array (JPEG), width, height }]，opts: { pageWidthPt, pageHeightPt, title }
// A4 横向 = 842 × 595 pt，A4 纵向 = 595 × 842 pt；每页图像满幅铺满页面
export function buildImagePdf(pages, opts = {}) {
	const pageWidthPt = opts.pageWidthPt || 842;
	const pageHeightPt = opts.pageHeightPt || 595;
	const list = Array.isArray(pages) && pages.length ? pages : [];
	if (!list.length) throw new Error("PDF 至少包含一页");

	// 对象编号：1=Catalog, 2=Pages, 3=Info，之后每页 3 个对象（Page / Image / Contents）
	const infoId = 3;
	const firstPageObj = 4;
	const totalObjects = 3 + list.length * 3;
	const pageObjId = (i) => firstPageObj + i * 3;

	const kids = list.map((_, i) => `${pageObjId(i)} 0 R`).join(" ");
	const bodies = new Array(totalObjects + 1);

	bodies[1] = [ascii("<< /Type /Catalog /Pages 2 0 R >>")];
	bodies[2] = [ascii(`<< /Type /Pages /Kids [${kids}] /Count ${list.length} >>`)];
	bodies[infoId] = [ascii(`<< /Title ${pdfUtf16Hex(opts.title || "")} /Producer (Fretboard Diagram) >>`)];

	list.forEach((pg, i) => {
		const bytes = pg.bytes instanceof Uint8Array ? pg.bytes : new Uint8Array(pg.bytes || []);
		const id = pageObjId(i);
		bodies[id] = [ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im0 ${id + 1} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${id + 2} 0 R >>`)];
		const head = ascii(`<< /Type /XObject /Subtype /Image /Width ${pg.width} /Height ${pg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
		bodies[id + 1] = [head, bytes, ascii("\nendstream")];
		const content = ascii(`q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`);
		bodies[id + 2] = [ascii(`<< /Length ${content.length} >>\nstream\n`), content, ascii("endstream")];
	});

	const chunks = [ascii("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")];
	const offsets = new Array(totalObjects + 1).fill(0);
	let length = chunks[0].length;
	for (let id = 1; id <= totalObjects; id++) {
		offsets[id] = length;
		const objChunks = [ascii(`${id} 0 obj\n`), ...bodies[id], ascii("\nendobj\n")];
		for (const c of objChunks) { chunks.push(c); length += c.length; }
	}
	const xrefOffset = length;
	let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
	for (let id = 1; id <= totalObjects; id++) xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
	xref += `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
	chunks.push(ascii(xref));
	return concatBytes(chunks);
}

// 按每行 per 个小节 + 手动换行（m.lineBreak）切行，返回 measure 下标数组的数组（与谱面行分组规则一致）
export function buildExportRows(song, per = 4) {
	const n = (song?.measures || []).length;
	const cols = Math.max(1, Math.floor(Number(per) || 4));
	const rows = [];
	let cur = [];
	for (let i = 0; i < n; i++) {
		const m = song.measures[i];
		if (m && m.lineBreak && cur.length) { rows.push(cur); cur = []; }
		cur.push(i);
		if (cur.length === cols) { rows.push(cur); cur = []; }
	}
	if (cur.length) rows.push(cur);
	return rows;
}

// 按行高预算分页（绝不把一行劈开；单行超高也独占一页）→ [{ start, count }] 为 rows 的下标区间
export function packExportRows(heights, budget, rowGap = 18) {
	const ranges = [];
	let start = 0;
	let acc = 0;
	for (let i = 0; i < heights.length; i++) {
		const h = Number(heights[i]) || 0;
		const add = (i === start ? 0 : rowGap) + h;
		if (i > start && acc + add > budget) {
			ranges.push({ start, count: i - start });
			start = i;
			acc = h;
		} else {
			acc += add;
		}
	}
	if (heights.length) ranges.push({ start, count: heights.length - start });
	return ranges;
}
