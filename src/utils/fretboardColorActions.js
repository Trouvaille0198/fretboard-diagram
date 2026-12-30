// 指板颜色选择、调色循环、显隐、等音、重置与品窗设置（自 fretboardActions.js 拆出）
import { updateNote } from "../utils";
import { LEVEL1_COLORS, LEVEL2_COLORS, getLevel2Color } from "../colorConfig";
import { CONSTS } from "../constants";

const LEVEL1_COLOR_ORDER = Object.keys(LEVEL1_COLORS);
const LEVEL2_COLOR_ORDER = Object.keys(LEVEL2_COLORS);
export function selectColor(
    level,
    color,
    selectedColorLevel,
    selectedColor,
    setSelectedColorLevel,
    setSelectedColor,
    customColor = null,
) {
    setSelectedColorLevel(level);
    // 如果有自定义颜色，存储为对象
    setSelectedColor(
        customColor ? { name: color, custom: customColor } : color,
    );
}

export function cycleLevel1Color(
    selectedColorLevel,
    selectedColor,
    selectColor,
    generateTintVariants,
    getLevel1FillColor,
    inTintMode,
    direction = 1,
) {
    // 获取实际的颜色名称
    const actualColorName =
        selectedColor && typeof selectedColor === "object"
            ? selectedColor.name
            : selectedColor;

    if (selectedColorLevel === 1 && actualColorName) {
        // 如果在异色模式，在异色数组中循环
        if (inTintMode) {
            const tintVariants = generateTintVariants(
                getLevel1FillColor(actualColorName),
            );
            const currentCustom =
                typeof selectedColor === "object" ? selectedColor.custom : null;
            const currentIndex = currentCustom
                ? tintVariants.indexOf(currentCustom)
                : -1;
            // direction: 1 表示正向，-1 表示反向
            const nextIndex =
                currentIndex === -1
                    ? direction > 0
                        ? 0
                        : tintVariants.length - 1
                    : (currentIndex + direction + tintVariants.length) %
                      tintVariants.length;
            selectColor(1, actualColorName, tintVariants[nextIndex]);
        } else {
            // 否则切换到下一个主颜色
            const currentIndex = LEVEL1_COLOR_ORDER.indexOf(actualColorName);
            // direction: 1 表示正向，-1 表示反向
            const nextIndex =
                currentIndex === -1
                    ? direction > 0
                        ? 0
                        : LEVEL1_COLOR_ORDER.length - 1
                    : (currentIndex + direction + LEVEL1_COLOR_ORDER.length) %
                      LEVEL1_COLOR_ORDER.length;
            selectColor(1, LEVEL1_COLOR_ORDER[nextIndex]);
        }
    } else {
        // 如果未选中或选中其他层级，选择第一个颜色（正向）或最后一个颜色（反向）
        const index = direction > 0 ? 0 : LEVEL1_COLOR_ORDER.length - 1;
        selectColor(1, LEVEL1_COLOR_ORDER[index]);
    }
}

export function cycleLevel2Color(
    selectedColorLevel,
    selectedColor,
    selectColor,
    generateTintVariants,
    getLevel2Color,
    inTintMode,
    direction = 1,
) {
    // 获取实际的颜色名称
    const actualColorName =
        selectedColor && typeof selectedColor === "object"
            ? selectedColor.name
            : selectedColor;

    if (selectedColorLevel === 2 && actualColorName) {
        // 如果在异色模式，在异色数组中循环
        if (inTintMode) {
            const tintVariants = generateTintVariants(
                getLevel2Color(actualColorName),
            );
            const currentCustom =
                typeof selectedColor === "object" ? selectedColor.custom : null;
            const currentIndex = currentCustom
                ? tintVariants.indexOf(currentCustom)
                : -1;
            // direction: 1 表示正向，-1 表示反向
            const nextIndex =
                currentIndex === -1
                    ? direction > 0
                        ? 0
                        : tintVariants.length - 1
                    : (currentIndex + direction + tintVariants.length) %
                      tintVariants.length;
            selectColor(2, actualColorName, tintVariants[nextIndex]);
        } else {
            // 否则切换到下一个主颜色
            const currentIndex = LEVEL2_COLOR_ORDER.indexOf(actualColorName);
            // direction: 1 表示正向，-1 表示反向
            const nextIndex =
                currentIndex === -1
                    ? direction > 0
                        ? 0
                        : LEVEL2_COLOR_ORDER.length - 1
                    : (currentIndex + direction + LEVEL2_COLOR_ORDER.length) %
                      LEVEL2_COLOR_ORDER.length;
            selectColor(2, LEVEL2_COLOR_ORDER[nextIndex]);
        }
    } else {
        // 如果未选中或选中其他层级，选择第一个颜色（正向）或最后一个颜色（反向）
        const index = direction > 0 ? 0 : LEVEL2_COLOR_ORDER.length - 1;
        selectColor(2, LEVEL2_COLOR_ORDER[index]);
    }
}

export function toggleVisibility(
    visibility,
    setVisibility,
    notesElementRef,
    data,
    updateNote,
) {
    const newVisibility = visibility === "hidden" ? "transparent" : "hidden";
    setVisibility(newVisibility);

    if (notesElementRef.current) {
        for (const note of notesElementRef.current.children) {
            const noteId = note.id;
            const noteData = data[noteId] || {};
            const currentVisibility = noteData.visibility;

            // 只更新非visible和selected的note
            if (
                currentVisibility !== "visible" &&
                currentVisibility !== "selected"
            ) {
                updateNote(note, data, { visibility: newVisibility });
            }
        }
    }

    // 更新data中的visibility
    // 注意：这里需要返回新的data，但为了保持函数签名一致，我们通过setData在外部处理
}

export function toggleEnharmonic(enharmonic, setEnharmonic) {
    setEnharmonic((prev) => (prev + 1) % 2);
}

// 替换所有异色note为新颜色对应浓度的异色
export function replaceAllTintNotes(
    targetColorName,
    data,
    setData,
    notesElementRef,
    updateNote,
    generateTintVariants,
    getLevel1FillColor,
    getLevel2Color,
) {
    if (!targetColorName || targetColorName === "trans") {
        return; // 不包括透明色
    }

    const targetBaseColor = getLevel1FillColor(targetColorName);
    const targetVariants = generateTintVariants(targetBaseColor);

    // 遍历所有note，找到异色note并替换
    const newData = { ...data };
    let hasChanges = false;

    for (const [noteId, noteData] of Object.entries(newData)) {
        if (noteId.startsWith("conn-")) continue; // 跳过连线数据

        const currentColor = noteData.color;
        const currentColor2 = noteData.color2;
        let updateColor = null;
        let updateColor2 = null;

        // 处理第一层颜色的异色
        if (
            currentColor &&
            typeof currentColor === "object" &&
            currentColor.custom
        ) {
            const originalColorName = currentColor.name;
            const originalBaseColor = getLevel1FillColor(originalColorName);
            const originalVariants = generateTintVariants(originalBaseColor);

            // 找到当前异色在原色变体中的索引
            const currentTintValue = currentColor.custom;
            const tintIndex = originalVariants.findIndex(
                (variant) => variant === currentTintValue,
            );

            if (tintIndex !== -1) {
                // 找到对应浓度的新颜色异色
                const newTintValue = targetVariants[tintIndex];
                updateColor = {
                    name: targetColorName,
                    custom: newTintValue,
                };
                hasChanges = true;
            }
        }

        // 处理第二层颜色的异色
        if (
            currentColor2 &&
            typeof currentColor2 === "object" &&
            currentColor2.custom
        ) {
            const originalColor2Name = currentColor2.name;
            // 判断是第二层颜色还是第一层颜色
            let originalBaseColor;
            if (originalColor2Name in LEVEL2_COLORS) {
                // 是第二层颜色，使用 getLevel2Color
                originalBaseColor = getLevel2Color(originalColor2Name);
            } else {
                // 是第一层颜色，使用 getLevel1FillColor
                originalBaseColor = getLevel1FillColor(originalColor2Name);
            }
            const originalVariants = generateTintVariants(originalBaseColor);

            // 找到当前异色在原色变体中的索引
            const currentTintValue = currentColor2.custom;
            const tintIndex = originalVariants.findIndex(
                (variant) => variant === currentTintValue,
            );

            if (tintIndex !== -1) {
                // 对于第二层颜色，也使用第一层颜色的异色变体（因为右键的是第一层颜色）
                const newTintValue = targetVariants[tintIndex];
                updateColor2 = {
                    name: targetColorName,
                    custom: newTintValue,
                };
                hasChanges = true;
            }
        }

        // 如果有更新，更新note数据
        if (updateColor || updateColor2) {
            const update = {};
            if (updateColor) update.color = updateColor;
            if (updateColor2) update.color2 = updateColor2;

            newData[noteId] = {
                ...noteData,
                ...update,
            };

            // 更新DOM元素
            if (notesElementRef.current) {
                const noteElement = notesElementRef.current.querySelector(
                    `#${noteId}`,
                );
                if (noteElement) {
                    updateNote(noteElement, data, update);
                }
            }
        }
    }

    if (hasChanges) {
        setData(newData);
    }
}

export function reset(
    visibility,
    setData,
    setSelected,
    notesElementRef,
    data,
    updateNote,
    setStartFret,
    setEndFret,
    setDisplayMode,
    setRootNote,
    setEnharmonic,
) {
    // 重置点的颜色、visibility和noteText，清除所有自定义设置
    setData((prevData) => {
        const newData = {};
        // 重置所有note的属性，清除noteText让系统根据displayMode重新生成
        Object.keys(prevData).forEach((key) => {
            if (key.startsWith("conn-")) {
                // 删除所有连线
                return;
            }
            const noteData = prevData[key];
            if (noteData && noteData.type === "note") {
                // 清除noteText，重置其他属性，让系统根据displayMode重新生成显示名称
                newData[key] = {
                    type: "note",
                    color: "white",
                    color2: null,
                    visibility: visibility,
                };
            }
        });
        return newData;
    });

    // 更新DOM中的note样式
    if (notesElementRef.current) {
        for (const note of notesElementRef.current.children) {
            updateNote(note, data, {
                type: "note",
                color: "white",
                color2: null,
                visibility: visibility,
            });
        }
    }
    setSelected(null);

    // 还原指板长度到默认值
    if (setStartFret) {
        setStartFret(0);
    }
    if (setEndFret) {
        // 还原为默认值 15
        setEndFret(15);
    }

    // displayMode 和 rootNote 保持不变，不重置
    // setDisplayMode 和 setRootNote 不调用，保持当前状态

    if (setEnharmonic) {
        setEnharmonic(1);
    }
}


export function setFretWindow(
    fretWindow,
    startFret,
    endFret,
    selected,
    setSelected,
    data,
    setData,
    updateNote,
    setErrorMessage,
    setStartFret,
    setEndFret,
) {
    const start = fretWindow.start !== undefined ? fretWindow.start : startFret;
    const end = fretWindow.end !== undefined ? fretWindow.end : endFret;

    if (selected) {
        const noteElement =
            selected.element || document.getElementById(selected.id);
        if (noteElement) {
            updateNote(noteElement, data, { visibility: "visible" });
            setData((prevData) => {
                const newData = { ...prevData };
                if (selected.id in newData) {
                    newData[selected.id] = {
                        ...newData[selected.id],
                        visibility: "visible",
                    };
                }
                return newData;
            });
        }
        setSelected(null);
    }

    setErrorMessage("");

    if (isNaN(start) || isNaN(end)) {
        return;
    }

    if (start < 0 || start > 22 || end < 1 || end > 22) {
        setErrorMessage("Invalid fret value(s)!");
        setStartFret(start);
        setEndFret(end);
        return;
    }
    if (end <= start) {
        setErrorMessage("End fret must not be smaller than start fret!");
        setStartFret(start);
        setEndFret(end);
        return;
    }
    // if (end - start > 16) {
    // 	setErrorMessage(
    // 		"Maximal number of displayable frets is 16, e.g., 1st to 16th or 4th to 19th!"
    // 	);
    // 	setStartFret(start);
    // 	setEndFret(end);
    // 	return;
    // }

    setStartFret(start);
    setEndFret(end);
}
