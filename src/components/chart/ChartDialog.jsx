// 和弦谱应用内对话框（prompt / confirm / alert / choose / share，从 ChordChartView 拆出）
import React from "react";
import { IconX } from "../icons";

export function ChartDialog({ dialog, setDialog, inputRef, ts }) {
	if (!dialog) return null;

	return (
		<div
			className="cc-modal-mask"
			onMouseDown={(e) => {
				if (e.target === e.currentTarget) setDialog(null);
			}}
		>
			<div className="cc-modal cc-dialog">
				<div className="cc-modal-head">
					<span className="cc-modal-title">{dialog.title}</span>
					<button className="cc-modal-x" onClick={() => setDialog(null)}><IconX /></button>
				</div>
				<div className="cc-modal-body">
					{dialog.type === "prompt" ? (
						dialog.multiline ? (
							<textarea
								ref={inputRef}
								autoFocus
								className="cc-dialog-input cc-dialog-area"
								defaultValue={dialog.value || ""}
								rows={4}
								placeholder={dialog.label}
								onKeyDown={(e) => {
									if (e.key === "Escape") {
										e.stopPropagation();
										setDialog(null);
									}
								}}
							/>
						) : (
							<input
								ref={inputRef}
								autoFocus
								className="cc-dialog-input"
								defaultValue={dialog.value || ""}
								placeholder={dialog.label}
								onKeyDown={(e) => {
									if (e.key === "Enter") {
										e.preventDefault();
										e.stopPropagation();
										dialog.onOk?.(e.target.value);
										setDialog(null);
									}
									if (e.key === "Escape") {
										e.stopPropagation();
										setDialog(null);
									}
								}}
							/>
						)
					) : dialog.type === "choose" ? (
						<div className="cc-dialog-choices">
							{(dialog.options || []).map((o, i) => (
								<button
									key={i}
									className={`button sm ${o.danger ? "danger" : "accent"}`}
									onClick={() => {
										setDialog(null);
										o.onPick?.();
									}}
								>
									{o.label}
								</button>
							))}
						</div>
					) : dialog.type === "share" ? (
						<div className="cc-dialog-share">
							<textarea
								autoFocus
								readOnly
								className="cc-dialog-input cc-dialog-area"
								value={dialog.url || ""}
								rows={3}
								onFocus={(e) => e.target.select()}
								onKeyDown={(e) => {
									if (e.key === "Escape") {
										e.stopPropagation();
										setDialog(null);
									}
								}}
							/>
							{dialog.short ? (
								<label className="cc-share-live-row">
									<input
										type="checkbox"
										checked={!!dialog.live}
										onChange={(e) => dialog.onToggleLive?.(e.target.checked)}
									/>
									<span>
										<b>{ts.shareLive}</b>
										<small>{ts.shareLiveHint}</small>
									</span>
								</label>
							) : null}
						</div>
					) : (
						<div className="cc-dialog-text">{dialog.text}</div>
					)}
				</div>
				<div className="cc-modal-foot">
					{dialog.type === "prompt" && dialog.onDelete ? (
						<button
							className="button sm danger"
							style={{ marginRight: "auto" }}
							onClick={() => {
								const d = dialog;
								d.onDelete?.();
								setDialog((cur) => (cur === d ? null : cur));
							}}
						>
							{ts.deleteMark}
						</button>
					) : null}
					{dialog.type !== "alert" ? (
						<button className="button sm" onClick={() => setDialog(null)}>
							{dialog.type === "share" ? ts.closeBtn : ts.cancel}
						</button>
					) : null}
					{dialog.type === "choose" || dialog.type === "share" ? null : (
						<button
							className={`button sm ${dialog.type === "confirm" ? "danger" : "accent"}`}
							onClick={() => {
								const d = dialog;
								d.onOk?.(d.type === "prompt" ? (inputRef.current ? inputRef.current.value : "") : undefined);
								setDialog((cur) => (cur === d ? null : cur));
							}}
						>
							{ts.ok}
						</button>
					)}
				</div>
			</div>
		</div>
	);
}
