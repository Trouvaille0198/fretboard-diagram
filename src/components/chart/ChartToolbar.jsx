// 和弦谱顶部粘性工具栏 + 预览子栏（从 ChordChartView 拆出）
import React from "react";
import { KeyPicker } from "../KeyPicker";
import { UiSelect } from "../UiSelect";
import { keyPcOf, keySpellOf, keyLabelText, FIG_SIZES } from "../../utils/chordChartModel";
import { effectiveEnharmonic } from "../../utils/chordLib";
import { IconArrowLeft, IconMore, IconDownload, IconUpload, IconLink, IconPlus, IconX, IconSliders, IconCaret } from "../icons";

const PC_KEY = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function ChartToolbar({
	song,
	shared,
	editing,
	toolTab,
	setToolTab,
	settingsOpen,
	setSettingsOpen,
	compactView,
	setCompactView,
	lyricsOn,
	setLyricsOn,
	figOpts,
	setFigOpts,
	menuOpen,
	setMenuOpen,
	previewExportOpen,
	setPreviewExportOpen,
	previewDisplay,
	setPreviewDisplay,
	exportingFormat,
	effectiveKey,
	sections,
	navOpen,
	setNavOpen,
	navOpenNow,
	navCloseSoon,
	fileRef,
	onGoSongList,
	onUpdateSongKey,
	onSetTimeSig,
	onAddRow,
	onAdoptShared,
	onNewSong,
	onRemoveSong,
	onExportChart,
	onExportPng,
	onExportPdf,
	onImportFile,
	onPromptImportCode,
	onShareLink,
	onShareChart,
	onExportXml,
	onJumpToSection,
	onToggleEnharmonic,
	ts,
}) {
	const deviates =
		effectiveKey.root !== (song.key?.root ?? 0) || !!effectiveKey.minor !== !!song.key?.minor;
	const enharmVal =
		song.enharmonic ?? effectiveEnharmonic({ root: song.key?.root ?? 0, minor: !!song.key?.minor });

	return (
		<>
			<header className="cc-toolbar">
				<div className="cc-tabs-row">
					{shared ? (
						<nav className="cc-tooltabs">
							<span className="cc-share-banner"><IconLink /> {ts.sharedView}</span>
						</nav>
					) : (
						<nav className="cc-tooltabs">
							<button className="cc-songs-btn cc-songs-icon" onClick={onGoSongList} title={ts.songsTip}><IconArrowLeft /></button>
							<button className={toolTab === "preview" ? "on" : ""} onClick={() => setToolTab("preview")}>
								{ts.tabPreview}
							</button>
							<button className={toolTab === "chord" ? "on" : ""} onClick={() => setToolTab("chord")}>
								{ts.tabChord}
							</button>
						</nav>
					)}

					<div className="cc-score-meta">
						<button className={`cc-settings-btn${settingsOpen ? " on" : ""}`} title={ts.settingsTip} onClick={() => setSettingsOpen((v) => !v)}>
							<IconSliders size={14} />
							<span className="cc-settings-meta">
								<span>{keyLabelText(song.key?.letter ?? keySpellOf(song.key?.root ?? 0).letter, song.key?.acc ?? 0, !!song.key?.minor)}</span>
								<span>{song.timeSig ?? 4}/{song.timeSigUnit === 8 ? 8 : 4}</span>
								<span>♩={song.bpm ?? 72}</span>
							</span>
						</button>
						<button
							className={`cc-compact-btn${compactView ? " on" : ""}`}
							title={ts.compactTip}
							onClick={() => setCompactView((v) => !v)}
						>
							{ts.compactLabel}
						</button>
						<button
							className={`cc-compact-btn${lyricsOn ? " on" : ""}`}
							title={ts.lyricsToggleTip}
							onClick={() => setLyricsOn((v) => !v)}
						>
							{ts.lyricsToggle}
						</button>
						{editing ? (
							<button className="cc-compact-btn" title={ts.addRowTip} onClick={onAddRow}>
								＋ {ts.addRow}
							</button>
						) : null}
						{deviates ? (
							<span className="cc-effective" title={ts.effectiveTip}>
								⇒ 1 = {PC_KEY[effectiveKey.root]}
								{effectiveKey.minor ? "m" : ""}
							</span>
						) : null}

						{settingsOpen ? (
							<div className="cc-settings" onClick={(e) => e.stopPropagation()}>
								<div className="cc-settings-group">
									<div className="cc-settings-label">{ts.gSong}</div>
									<div className="cc-settings-row">
										<span className="cc-settings-k">{ts.keyLabel}</span>
										<span className="cc-settings-v">
											<KeyPicker
												letter={song.key?.letter ?? keySpellOf(song.key?.root ?? 0).letter}
												acc={song.key?.acc ?? 0}
												minor={!!song.key?.minor}
												marked={false}
												disabled={!editing}
												onChange={(letter, acc, minor) =>
													onUpdateSongKey({ root: keyPcOf(letter, acc), letter, acc, minor })
												}
											/>
										</span>
									</div>
									<div className="cc-settings-row">
										<span className="cc-settings-k">{ts.timeSigLabel}</span>
										<span className="cc-settings-v">
											<UiSelect
												value={`${song.timeSig ?? 4}/${song.timeSigUnit === 8 ? 8 : 4}`}
												disabled={!editing}
												menuAbsolute
												onChange={(v) => {
													const [b, u] = String(v).split("/").map(Number);
													onSetTimeSig(b, u);
												}}
												options={[
													["2", 4],
													["3", 4],
													["4", 4],
													["6", 4],
													["6", 8],
												].map(([b, u]) => ({ value: `${b}/${u}`, label: `${b}/${u}` }))}
											/>
										</span>
									</div>
								</div>

								<div className="cc-settings-group">
									<div className="cc-settings-label">{ts.gFigures}</div>
									<div className="cc-settings-row">
										<span className="cc-settings-k">{ts.figDir}</span>
										<span className="cc-settings-seg">
											<button
												className={figOpts.orientation === "v" ? "on" : ""}
												onClick={() => setFigOpts((o) => ({ ...o, orientation: "v" }))}
											>
												{ts.dirVertical}
											</button>
											<button
												className={figOpts.orientation === "h" ? "on" : ""}
												onClick={() => setFigOpts((o) => ({ ...o, orientation: "h" }))}
											>
												{ts.dirHorizontal}
											</button>
										</span>
									</div>
									<div className="cc-settings-row">
										<span className="cc-settings-k">{ts.figDeg}</span>
										<span className="cc-settings-seg">
											<button
												className={figOpts.degMode === "chord" ? "on" : ""}
												onClick={() => setFigOpts((o) => ({ ...o, degMode: "chord" }))}
											>
												{ts.degChord}
											</button>
											<button
												className={figOpts.degMode === "scale" ? "on" : ""}
												onClick={() => setFigOpts((o) => ({ ...o, degMode: "scale" }))}
											>
												{ts.degScale}
											</button>
											<button
												className={figOpts.degMode === "none" ? "on" : ""}
												onClick={() => setFigOpts((o) => ({ ...o, degMode: "none" }))}
											>
												{ts.degNone}
											</button>
										</span>
									</div>
									{figOpts.mode === "hover" ? (
										<div className="cc-settings-row">
											<span className="cc-settings-k">{ts.figSize}</span>
											<span className="cc-settings-seg">
												{FIG_SIZES.map((s2) => (
													<button
														key={s2}
														className={figOpts.size === s2 ? "on" : ""}
														onClick={() => setFigOpts((o) => ({ ...o, size: s2 }))}
													>
														{s2}
													</button>
												))}
											</span>
										</div>
									) : null}
									<div className="cc-settings-row">
										<span className="cc-settings-k">{ts.figMode}</span>
										<span className="cc-settings-seg">
											<button
												className={figOpts.mode === "inline" ? "on" : ""}
												title={ts.inlineTip}
												onClick={() => setFigOpts((o) => ({ ...o, mode: "inline" }))}
											>
												{ts.modeInline}
											</button>
											<button
												className={figOpts.mode === "hover" ? "on" : ""}
												title={ts.hoverTip}
												onClick={() => setFigOpts((o) => ({ ...o, mode: "hover" }))}
											>
												{ts.modeHover}
											</button>
										</span>
									</div>
								</div>
							</div>
						) : null}
					</div>

					<span className="cc-flex" />

					{shared ? (
						<button className="button sm accent" onClick={onAdoptShared} title={ts.sharedSaveTip}><IconDownload /> {ts.sharedSave}</button>
					) : null}

					{editing ? (
						<>
							<span className="cc-more-wrap">
								<button className="button sm cc-more-btn" onClick={() => setMenuOpen((v) => !v)} title={ts.more}><IconMore /></button>
								{menuOpen ? (
									<div className="cc-menu" onClick={() => setMenuOpen(false)}>
										<button className="cc-menu-item" onClick={onGoSongList}>
											{ts.songsTitle}…
										</button>
										<button className="cc-menu-item" onClick={onNewSong}><span className="cc-menu-lead"><IconPlus /> {ts.newSong}</span></button>
										<button className="cc-menu-item danger" onClick={() => { setMenuOpen(false); onRemoveSong(); }}><span className="cc-menu-lead"><IconX /> {ts.delSong}</span></button>
										<div className="cc-menu-sep" />
										<button className="cc-menu-item" onClick={onExportChart}><span className="cc-menu-lead"><IconDownload /> {ts.exportPack}</span><small>.fbchart</small></button>
										<button className="cc-menu-item" disabled={!!exportingFormat} onClick={onExportPng}><span className="cc-menu-lead"><IconDownload /> {ts.exportImage ?? "导出图片"}</span><small>.png</small></button>
										<button className="cc-menu-item" disabled={!!exportingFormat} onClick={onExportPdf}><span className="cc-menu-lead"><IconDownload /> {ts.exportPdf ?? "导出 PDF"}</span><small>.pdf</small></button>
										<button className="cc-menu-item" onClick={() => fileRef.current?.click()}><span className="cc-menu-lead"><IconUpload /> {ts.importBtn}</span><small>.fbchart / .musicxml</small></button>
										<button className="cc-menu-item" onClick={onPromptImportCode}>
											{ts.importCode}
										</button>
										<button className="cc-menu-item" onClick={() => { setMenuOpen(false); onShareLink(); }}><span className="cc-menu-lead"><IconLink /> {ts.shareLinkMenu}</span></button>
										<div className="cc-menu-sep" />
										<button className="cc-menu-item" onClick={onShareChart}>
											{ts.copyCode}
										</button>
										<button className="cc-menu-item" onClick={onExportXml}><span className="cc-menu-lead"><IconDownload /> {ts.exportXml}</span><small className="cc-menu-warn">{ts.lossyWarn}</small></button>
									</div>
								) : null}
							</span>
							<input
								ref={fileRef}
								type="file"
								accept=".fbchart,.musicxml,.xml,.txt"
								style={{ display: "none" }}
								onChange={onImportFile}
							/>
						</>
					) : null}

					{sections.length ? (
						<span className="cc-nav-wrap">
							<button
								className="cc-nav-btn"
								title={ts.sectionNavTip}
								onClick={() => setNavOpen((v) => !v)}
								onMouseEnter={navOpenNow}
								onMouseLeave={navCloseSoon}
							>
								¶
							</button>
							<div
								className="cc-nav-menu"
								style={{ display: navOpen ? "block" : "none" }}
								onMouseEnter={navOpenNow}
								onMouseLeave={navCloseSoon}
							>
								{sections.map((s) => (
									<button
										key={s.mi}
										onClick={() => {
											onJumpToSection(s.mi);
											setNavOpen(false);
										}}
									>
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
					<nav className="cc-preview-tabs" title={ts.displayFormTip}>
						<button className={previewDisplay === "number" ? "on" : ""} onClick={() => setPreviewDisplay("number")}>
							{ts.dispNumberShort}
						</button>
						<button className={previewDisplay === "roman" ? "on" : ""} onClick={() => setPreviewDisplay("roman")}>
							{ts.dispRomanShort}
						</button>
						<button className={previewDisplay === "name" ? "on" : ""} onClick={() => setPreviewDisplay("name")}>
							{ts.dispNameShort}
						</button>
					</nav>
					{previewDisplay === "name" ? (
						<button
							className={`cc-compact-btn${enharmVal === 0 ? " on" : ""}`}
							title={ts.enharmTip}
							onClick={onToggleEnharmonic}
						>
							{enharmVal === 1 ? ts.enharmFlat : ts.enharmSharp}
						</button>
					) : null}
					<span className="cc-flex" />
					<button className="button sm" onClick={onShareLink} title={ts.shareLinkTip}><IconLink /> {ts.shareLinkBtn}</button>
					<button className="button sm" onClick={onShareChart} title={ts.shareCodeTip}>
						{ts.shareBtn}
					</button>
					<span className="cc-more-wrap">
						<button className="button sm accent cc-export-btn" onClick={() => setPreviewExportOpen((v) => !v)} title={ts.exportPackTip}><IconDownload /> {ts.exportBtn} <IconCaret /></button>
						{previewExportOpen ? (
							<div className="cc-menu" onClick={() => setPreviewExportOpen(false)}>
								<button className="cc-menu-item" onClick={onExportChart}><span className="cc-menu-lead"><IconDownload /> {ts.exportPack}</span><small>.fbchart</small></button>
								<button className="cc-menu-item" disabled={!!exportingFormat} onClick={onExportPng}><span className="cc-menu-lead"><IconDownload /> {ts.exportImage ?? "导出图片"}</span><small>.png</small></button>
								<button className="cc-menu-item" disabled={!!exportingFormat} onClick={onExportPdf}><span className="cc-menu-lead"><IconDownload /> {ts.exportPdf ?? "导出 PDF"}</span><small>.pdf</small></button>
							</div>
						) : null}
					</span>
				</div>
			) : null}
		</>
	);
}
