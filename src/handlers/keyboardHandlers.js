import { updateNote } from '../utils';
import { DRAW_PRESETS } from '../hooks/useConnectionState';

export function createKeyboardHandler(params) {
    const {
        selected,
        deleteNote,
        selectColor,
        cycleLevel1Color,
        cycleLevel1ColorReverse,
        cycleLevel2Color,
        cycleLevel2ColorReverse,
        undo,
        redo,
        hoveredNoteId,
        hoveredConnectionId,
        data,
        setData,
        visibility,
        connectionMode,
        setConnectionMode,
        setConnectionStartNote,
        setConnectionStartPosition,
        setMousePosition,
        setPreviewHoverNote,
        setUseColor2Level,
        toggleVisibility,
        reset,
        saveSVG,
        selectedColorLevel,
        selectConnectionPreset,
        stitchAdd,
        stitchCopy
    } = params;

    return (event) => {
        // Ctrl+Shift+C：复制拼接图（最新区块；拼接区为空时静默无事发生）
        if (event.ctrlKey && event.shiftKey && event.code === 'KeyC') {
            event.preventDefault();
            if (stitchCopy) {
                stitchCopy();
            }
            return;
        }

        // Ctrl+C 复制：SVG
        if (event.ctrlKey && event.code === 'KeyC' && !event.shiftKey) {
            event.preventDefault();
            if (saveSVG) {
                saveSVG();
            }
            return;
        }

        // Ctrl+S：当前板面加入拼接区（最新区块末尾）
        if (event.ctrlKey && event.code === 'KeyS') {
            event.preventDefault();
            if (stitchAdd) {
                stitchAdd();
            }
            return;
        }

        // Ctrl+Shift+Z 重做
        if (event.ctrlKey && event.shiftKey && event.code === 'KeyZ') {
            event.preventDefault();
            if (redo) {
                redo();
            }
            return;
        }

        // Ctrl+Z 撤销
        if (event.ctrlKey && event.code === 'KeyZ' && !event.shiftKey) {
            event.preventDefault();
            undo();
            return;
        }

        // Z 切换可见性
        if (!event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'KeyZ') {
            event.preventDefault();
            if (toggleVisibility) {
                toggleVisibility();
            }
            return;
        }

        // Ctrl+D：重置
        if (event.ctrlKey && event.code === 'KeyD' && !event.shiftKey) {
            event.preventDefault();
            if (reset) {
                reset();
            }
            return;
        }

        switch (event.code) {
            case 'Backspace':
                // 屏蔽backspace的默认功能
                event.preventDefault();
                // 如果hover在某个连线上，删除该连线
                if (hoveredConnectionId) {
                    setData(prevData => {
                        const newData = { ...prevData };
                        if (newData.connections && newData.connections[hoveredConnectionId]) {
                            const connections = { ...newData.connections };
                            delete connections[hoveredConnectionId];
                            newData.connections = connections;
                        }
                        return newData;
                    });
                    return;
                }
                // 如果hover在某个visible的note上，删除该note
                if (hoveredNoteId) {
                    const noteElement = document.getElementById(hoveredNoteId);
                    if (noteElement) {
                        const noteData = data[hoveredNoteId] || {};
                        const currentVisibility = noteData.visibility || visibility;
                        // 只对visible状态的音符生效
                        if (currentVisibility === 'visible') {
                            updateNote(noteElement, data, {
                                color: 'white',
                                color2: null,
                                visibility: visibility
                            });
                            setData(prevData => {
                                const newData = { ...prevData };
                                if (hoveredNoteId in newData) {
                                    newData[hoveredNoteId] = {
                                        ...newData[hoveredNoteId],
                                        color: 'white',
                                        color2: null,
                                        visibility: visibility
                                    };
                                }
                                // 删除与该note相关的所有连线
                                if (newData.connections) {
                                    const connections = { ...newData.connections };
                                    Object.keys(connections).forEach(connId => {
                                        const conn = connections[connId];
                                        if (conn.startNoteId === hoveredNoteId || conn.endNoteId === hoveredNoteId) {
                                            delete connections[connId];
                                        }
                                    });
                                    newData.connections = connections;
                                }
                                return newData;
                            });
                        }
                    }
                }
                // 如果不在任何note或连线上，已经通过preventDefault屏蔽了默认功能
                break;
            case 'Delete':
                if (selected) {
                    deleteNote();
                }
                break;
            case 'Digit1':
            case 'Digit2':
            case 'Digit3':
            case 'Digit4':
                if (!event.shiftKey && !event.altKey) {
                    event.preventDefault();
                    const presetIndex = parseInt(event.code.replace('Digit', ''), 10) - 1;
                    if (selectConnectionPreset && DRAW_PRESETS[presetIndex]) {
                        selectConnectionPreset(DRAW_PRESETS[presetIndex].id);
                    }
                }
                break;
            case 'Numpad1':
            case 'Numpad2':
            case 'Numpad3':
            case 'Numpad4':
                if (!event.shiftKey && !event.altKey) {
                    event.preventDefault();
                    const presetIndex = parseInt(event.code.replace('Numpad', ''), 10) - 1;
                    if (selectConnectionPreset && DRAW_PRESETS[presetIndex]) {
                        selectConnectionPreset(DRAW_PRESETS[presetIndex].id);
                    }
                }
                break;
            case 'KeyB':
                event.preventDefault();
                selectColor(1, 'blue');
                break;
            case 'KeyG':
                event.preventDefault();
                selectColor(1, 'green');
                break;
            case 'KeyS':
                // 切换连线工具
                if (!event.ctrlKey && !event.shiftKey) {
                    event.preventDefault();
                    setConnectionMode(prev => {
                        if (prev) {
                            // 退出连线模式时清除状态
                            setConnectionStartNote(null);
                            setConnectionStartPosition(null);
                            setMousePosition(null);
                            setPreviewHoverNote(null);
                            setUseColor2Level(false);
                        }
                        return !prev;
                    });
                }
                break;
            case 'KeyR':
                event.preventDefault();
                selectColor(1, 'red');
                break;
            case 'KeyW':
                event.preventDefault();
                // W 键：根据当前选中的颜色层级循环颜色
                // Shift+W：反向循环颜色
                if (event.shiftKey) {
                    // Shift+W：反向循环
                    if (selectedColorLevel === 1) {
                        cycleLevel1ColorReverse();
                    } else if (selectedColorLevel === 2) {
                        cycleLevel2ColorReverse();
                    } else {
                        // 如果没有选中任何层级，默认反向循环第一层颜色
                        cycleLevel1ColorReverse();
                    }
                } else {
                    // W：正向循环
                    if (selectedColorLevel === 1) {
                        cycleLevel1Color();
                    } else if (selectedColorLevel === 2) {
                        cycleLevel2Color();
                    } else {
                        // 如果没有选中任何层级，默认循环第一层颜色
                        cycleLevel1Color();
                    }
                }
                break;
            case 'KeyA':
                event.preventDefault();
                cycleLevel1Color();
                break;
            case 'KeyD':
                // 只在没有 Ctrl 键时执行（避免与 Ctrl+D 冲突）
                if (!event.ctrlKey) {
                    event.preventDefault();
                    cycleLevel2Color();
                }
                break;
        }
    };
}
