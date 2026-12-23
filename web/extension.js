// 🌸 Flower Multiline Prompt Selector V30: 終極穩定、間距優化與手動 JSON 同步版
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
// 確保在腳本頂部能存取到 ComfyWidgets (通常在擴充功能的 beforeRegisterNodeDef 裡)
import { ComfyWidgets } from "../../scripts/widgets.js";

console.log("🌸🌸🌸 Flower Multiline Prompt Selector: The Final Solution V31 🌸🌸🌸");

(function () {
    const TARGET_KEY = "FlowerMultilinePromptSelector";

    const setupNode = (nodeType, nodeName) => {
        if (nodeType.__flower_setup_done) return;
        nodeType.__flower_setup_done = true;

        // --- 核心排序函數 (優先英文，後中文) ---
        const asciiSort = (a, b) => {
            const na = (typeof a === 'string' ? a : a.name) || "";
            const nb = (typeof b === 'string' ? b : b.name) || "";

            // 檢查是否以 ASCII 字元 (如英文、數字) 開頭
            const aFirst = na.charCodeAt(0) || 0;
            const bFirst = nb.charCodeAt(0) || 0;

            const isAAscii = aFirst < 128;
            const isBAscii = bFirst < 128;

            if (isAAscii && !isBAscii) return -1;
            if (!isAAscii && isBAscii) return 1;

            return na.localeCompare(nb, undefined, { numeric: true, sensitivity: 'base' });
        };

        const rebuildFileButtons = function (node, filesFromApi) {
            if (!node.widgets) return;

            // 1. 固定保留前面的基底元件，清除其他產生的檔案按鈕
            for (let i = node.widgets.length - 1; i >= 0; i--) {
                const w = node.widgets[i];
                if (!w.is_base_widget) {
                    if (w.inputEl) w.inputEl.remove();
                    node.widgets.splice(i, 1);
                }
            }

            // 2. 確定數據來源 (API 優先，但保持 ASCII)
            let displayList = [];
            if (filesFromApi) {
                displayList = filesFromApi.sort(asciiSort);
            } else {
                displayList = Object.keys(node.fileConfigs || {}).sort(asciiSort).map(n => ({
                    name: n,
                    count: node.fileConfigs[n].count || "?"
                }));
            }

            // 🌸 關鍵修復：這裡我們將這由 asciiSort 排好序的清單「依序」存回 node.fileConfigs 🌸
            // Python 後端只要照著 configs.keys() 的順序解析，就絕對會和 Frontend 完全相同的順序執行。
            // 🌸 補強：被 filter 過濾掉而未出現於 displayList 的舊 configs 仍保留，避免切換 filter 時遺失設定 🌸
            if (Object.keys(node.fileConfigs || {}).length > 0) {
                const orderedConfigs = {};
                const visibleNames = new Set();
                for (const file of displayList) {
                    visibleNames.add(file.name);
                    if (node.fileConfigs[file.name]) {
                        orderedConfigs[file.name] = node.fileConfigs[file.name];
                    } else {
                        orderedConfigs[file.name] = { status: "disabled", count: file.count || "?" };
                    }
                }
                // 將不在當前顯示範圍但已存於 fileConfigs 的項目補回（保留隱藏設定）
                for (const [name, cfg] of Object.entries(node.fileConfigs)) {
                    if (!visibleNames.has(name)) {
                        orderedConfigs[name] = cfg;
                    }
                }
                node.fileConfigs = orderedConfigs;

                const cfw = node.widgets.find(w => w.name === "file_configs");
                if (cfw) cfw.value = JSON.stringify(node.fileConfigs, null, 2);
            }

            // 3. 依序重新加入這堆按鈕，確保維持間距
            for (const file of displayList) {
                const widget = node.addWidget("button", file.name, null, () => {
                    node.showSelectionPopup(file.name);
                });
                widget.type = "button";
                widget.serialize = false;
                widget.is_base_widget = false;
                widget.last_count = file.count || "?";

                // 設定高度 30 (30橫條 + 5間隔)
                widget.computeSize = (w) => [220, 26];

                widget.draw = function (ctx, node, width, y, height) {
                    const config = node.fileConfigs?.[this.name] || { status: "disabled" };
                    const status = config.status;

                    // 繪製 35px 高的橫條，保留 5px 間隙
                    ctx.fillStyle = "#121212";
                    ctx.beginPath();
                    ctx.roundRect(20, y, width - 40, 28, 8);
                    ctx.fill();
                    ctx.strokeStyle = "#444";
                    ctx.lineWidth = 1.5;
                    ctx.stroke();

                    let sc, st;
                    switch (status) {
                        case "random": sc = "#3498db"; st = "RANDOM"; break;
                        case "ordered": sc = "#9b59b6"; st = "ORDERED"; break;
                        case "selected": sc = "#27ae60"; st = "PICKED"; break;
                        default: sc = "#444"; st = "OFF"; break;
                    }

                    ctx.fillStyle = sc; ctx.beginPath(); ctx.roundRect(25, y + 3, 80, 22, 4); ctx.fill();
                    ctx.fillStyle = "#fff"; ctx.font = "bold 16px Arial"; ctx.textAlign = "center";
                    ctx.fillText(st, 65, y + 20);

                    ctx.textAlign = "left"; ctx.font = "18px Arial";
                    ctx.fillText(this.name, 120, y + 20);

                    ctx.textAlign = "right";
                    ctx.fillText(`[${this.last_count}]`, width - 35, y + 20);

                    if (status === "selected" && config.selected_line) {
                        ctx.fillStyle = "#fff"; ctx.font = "italic 16px Arial";
                        // 多行單位只顯示第一行作為預覽，避免換行字元破壞版面
                        let pr = config.selected_line.split('\n')[0];
                        if (ctx.measureText(pr).width > width - 450) pr = pr.substring(0, 30) + "...";
                        ctx.fillText(pr, width - 110, y + 23);
                    }
                };
            }
            node.setDirtyCanvas(true);
        };

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            onNodeCreated?.apply(this, arguments);
            this.size = [800, 550]; // 預設給大一點，確保存活
            this.fileConfigs = {};

            // 標記來自 Python 的原生 Widgets
            if (this.widgets) {
                for (const w of this.widgets) {
                    w.is_base_widget = true;
                }
            }

            // --- 🌸 建立核心地基 (索引順序守護) 🌸 ---
            // 4. Result (result_dialog) - 改用 ComfyUI 標準元件寫法。
            if (!this.widgets.find(w => w.name === "result_dialog")) {
                // 使用 ComfyUI 官方的多行文本元件建立方式
                const res = ComfyWidgets["STRING"](this, "result_dialog", ["STRING", { multiline: true }], app).widget;

                res.label = "Final Selection";
                res.value = "";
                res.serialize = false;

                // 設定高度
                res.computeSize = (w) => [220, 150];
                res.is_base_widget = true;

                this.resultWidget = res;
            }

            // 5. Refresh (內部同步版)
            if (!this.widgets.find(w => w.name === "refresh_btn")) {
                const btn = this.addWidget("button", "Refresh Files (點擊同步目錄並更新設定)", null, async () => {
                    // 🌸 第一步：從介面的文字框回讀 JSON 🌸
                    const cfw = this.widgets.find(w => w.name === "file_configs");
                    if (cfw && cfw.value) {
                        try { this.fileConfigs = JSON.parse(cfw.value); } catch (e) { console.error("JSON Read Error"); }
                    }

                    const dir = (this.widgets.find(w => w.name === "directory")?.value || "").trim();
                    const fkw = (this.widgets.find(w => w.name === "filter_keyword")?.value || "").trim();
                    const nkw = (this.widgets.find(w => w.name === "negativeKeyword")?.value || "").trim();
                    const exA = !!(this.widgets.find(w => w.name === "exclude_ascii_only")?.value);
                    try {
                        const qs = new URLSearchParams({
                            directory: dir,
                            filter_keyword: fkw,
                            negativeKeyword: nkw,
                            exclude_ascii_only: exA ? "true" : "false",
                        });
                        const response = await api.fetchApi(`/flower-tools/list-files?${qs.toString()}`);
                        if (!response.ok) {
                            console.warn("Directory not found or API error, keeping current configs.");
                            const errorMsg = `Directory [ ${dir} ] 並不存在，請檢查並重新輸入。`;
                            console.warn(errorMsg);
                            window.alert(errorMsg);
                            return;
                        }
                        const data = await response.json();
                        if (data && data.files && data.files.length > 0) {
                            // 🌸 重新構建 fileConfigs，只保留當前目錄有的檔案，避免不同目錄檔案混雜 (Fix Task 1) 🌸
                            const newConfigs = {};
                            data.files.forEach(f => {
                                if (this.fileConfigs[f.name]) {
                                    newConfigs[f.name] = this.fileConfigs[f.name];
                                    newConfigs[f.name].count = f.count;
                                } else {
                                    newConfigs[f.name] = { status: "disabled", count: f.count };
                                }
                            });
                            this.fileConfigs = newConfigs;

                            // 反饋回 JSON 框，使用多行格式 (Fix Task 2)
                            if (cfw) cfw.value = JSON.stringify(this.fileConfigs, null, 2);
                            rebuildFileButtons(this, data.files);
                            // 🌸 Refresh 完成後立即向後端計算並顯示預覽，讓使用者了解目前設定的輸出結果
                            this._updateResultPreview();
                        } else if (data && data.files && data.files.length === 0) {
                            // 如果目錄存在但真的是空的，可以選擇清空或保持。這裡選擇清空，因為 API 成功回傳了空陣列。
                            this.fileConfigs = {};
                            if (cfw) cfw.value = "{}";
                            rebuildFileButtons(this, []);
                        }
                    } catch (e) {
                        console.error("Refresh failed:", e);
                        // 發生錯誤（如網路問題或 Python 端報錯）時，保持原樣不變
                    }
                });
                btn.label = btn.name;   // 畫面顯示的文字（沒有 label 時按鈕會直接顯示 name）
                btn.name = "refresh_btn";
                btn.serialize = false;
                btn.is_base_widget = true;
            }

            // 🌸 批次設定按鈕：全部 OFF / Random / Ordered 🌸
            // 對目前 fileConfigs 中所有檔案統一設定狀態，並同步寫回 file_configs JSON widget
            const setAllStatus = (status) => {
                if (!this.fileConfigs) this.fileConfigs = {};
                for (const k of Object.keys(this.fileConfigs)) {
                    this.fileConfigs[k] = { ...this.fileConfigs[k], status };
                    if (status !== "selected") {
                        delete this.fileConfigs[k].selected_line;
                    }
                }
                const cfw = this.widgets.find(w => w.name === "file_configs");
                if (cfw) cfw.value = JSON.stringify(this.fileConfigs, null, 2);
                this.setDirtyCanvas(true);
                this._updateResultPreview?.();
            };

            const addBatchBtn = (label, name, status) => {
                if (this.widgets.find(w => w.name === name)) return;
                const b = this.addWidget("button", label, null, () => setAllStatus(status));
                b.label = label;   // 畫面顯示的文字（沒有 label 時按鈕會直接顯示 name）
                b.name = name;
                b.serialize = false;
                b.is_base_widget = true;
            };
            addBatchBtn("⏹ 全部 OFF (All Disable)", "all_off_btn", "disabled");
            addBatchBtn("🎲 全部 Random (All Random)", "all_random_btn", "random");
            addBatchBtn("🔢 全部 Ordered (All Ordered)", "all_ordered_btn", "ordered");

            // 我們不再使用 reorder，因為重排序會打亂 ComfyUI Widget 陣列索引，導致讀檔時數值對錯欄位！
            return undefined;
        };

        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (config) {
            onConfigure?.apply(this, arguments);
            const fw = this.widgets.find(w => w.name === "file_configs");
            if (fw && fw.value) {
                try {
                    this.fileConfigs = JSON.parse(fw.value);
                    rebuildFileButtons(this, null);
                } catch (e) { }
            }
        };

        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            onExecuted?.apply(this, arguments);
            if (message.text) {
                // 使用全新的 result_dialog 名稱進行同步
                const res = this.widgets.find(w => w.name === "result_dialog");
                if (res) {
                    res.value = message.text[0];
                    if (res.inputEl) res.inputEl.value = res.value;
                    this.setDirtyCanvas(true);
                }
            }
        };

        nodeType.prototype.showSelectionPopup = async function (fileName) {
            const dir = (this.widgets.find(w => w.name === "directory")?.value || "").trim();
            const resp = await api.fetchApi(`/flower-tools/get-file-content?directory=${encodeURIComponent(dir)}&filename=${encodeURIComponent(fileName)}`);
            const data = await resp.json();
            const lines = data.lines || [];

            const overlay = document.createElement('div');
            Object.assign(overlay.style, { position: 'fixed', top: '0', left: '0', width: '100%', height: '100%', backgroundColor: 'rgba(0,0,0,0.85)', zIndex: '10000', display: 'flex', justifyContent: 'center', alignItems: 'center', backdropFilter: 'blur(6px)' });
            const dialog = document.createElement('div');
            Object.assign(dialog.style, { width: '1200px', height: '85%', backgroundColor: '#181818', color: '#eee', borderRadius: '20px', display: 'flex', flexDirection: 'column', boxShadow: '0 30px 60px rgba(0,0,0,0.8)', border: '2px solid #333', overflow: 'hidden' });

            const header = document.createElement('div');
            header.innerHTML = `<div style="padding:25px; border-bottom:2px solid #333; background:#222; font-size:24px; font-weight:bold; color:#fff;">🌸 ${fileName}</div>`;
            dialog.appendChild(header);

            const updateCfg = (cfg) => {
                this.fileConfigs[fileName] = { ...this.fileConfigs[fileName], ...cfg };
                const cfw = this.widgets.find(w => w.name === "file_configs");
                if (cfw) { cfw.value = JSON.stringify(this.fileConfigs, null, 2); this.triggerSlotElementChange?.(); }
                this.setDirtyCanvas(true);
            };

            const modes = document.createElement('div');
            Object.assign(modes.style, { padding: '20px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '15px' });
            const btnTpl = (l, bg, s) => {
                const b = document.createElement('button'); b.textContent = l;
                Object.assign(b.style, { padding: '15px', fontSize: '18px', fontWeight: 'bold', border: 'none', borderRadius: '10px', backgroundColor: bg, color: '#fff', cursor: 'pointer' });
                b.onclick = () => { updateCfg({ status: s }); document.body.removeChild(overlay); }; return b;
            };
            modes.appendChild(btnTpl("❌ Disable", "#444", "disabled"));
            modes.appendChild(btnTpl("🎲 Random", "#007acc", "random"));
            modes.appendChild(btnTpl("🔢 Ordered", "#8e44ad", "ordered"));
            dialog.appendChild(modes);

            const searchInput = document.createElement('input');
            Object.assign(searchInput.style, { width: 'calc(100% - 40px)', margin: '0 20px 20px 20px', padding: '15px', backgroundColor: '#000', color: '#fff', border: '2px solid #444', borderRadius: '10px', fontSize: '18px' });
            dialog.appendChild(searchInput);

            const listDiv = document.createElement('div');
            Object.assign(listDiv.style, { flex: '1', overflowY: 'auto', padding: '0 10px 20px 10px' });
            dialog.appendChild(listDiv);

            const render = (f) => {
                listDiv.innerHTML = "";
                lines.filter(l => l.toLowerCase().includes(f.toLowerCase())).forEach(line => {
                    const item = document.createElement('div');
                    item.textContent = line; Object.assign(item.style, { padding: '15px', cursor: 'pointer', borderRadius: '8px', fontSize: '18px', whiteSpace: 'pre-wrap' });
                    item.onmouseover = () => item.style.backgroundColor = "#333"; item.onmouseout = () => item.style.backgroundColor = "transparent";
                    item.onclick = () => { updateCfg({ status: "selected", selected_line: line }); document.body.removeChild(overlay); };
                    listDiv.appendChild(item);
                });
            };
            searchInput.oninput = (e) => render(e.target.value);
            render(""); overlay.appendChild(dialog);
            overlay.onclick = (e) => { if (e.target === overlay) document.body.removeChild(overlay); };
            document.body.appendChild(overlay); searchInput.focus();
        };

        // 🌸 向後端呼叫 preview-selection 端點，取得目前設定的輸出預覽並更新 result_dialog 🌸
        // 顯示含原始 /* */ 註解的文字，與節點執行後的 ui 預覽行為完全一致。
        nodeType.prototype._updateResultPreview = async function () {
            const dirW = this.widgets.find(w => w.name === "directory");
            const fkW = this.widgets.find(w => w.name === "filter_keyword");
            const nkW = this.widgets.find(w => w.name === "negativeKeyword");
            const exW = this.widgets.find(w => w.name === "exclude_ascii_only");
            const seedW = this.widgets.find(w => w.name === "seed");
            const cpW = this.widgets.find(w => w.name === "continuous_processing");
            const omW = this.widgets.find(w => w.name === "output_mode");
            const cfW = this.widgets.find(w => w.name === "file_configs");
            const resW = this.widgets.find(w => w.name === "result_dialog");
            if (!resW) return;

            try {
                const resp = await api.fetchApi("/flower-tools/preview-selection", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        directory: dirW?.value || "",
                        filter_keyword: fkW?.value || "",
                        negativeKeyword: nkW?.value || "",
                        exclude_ascii_only: !!exW?.value,
                        seed: seedW?.value || 0,
                        continuous_processing: cpW?.value || 1,
                        // output_mode 是下拉式字串（組合 / 循序 / 整個文字檔），Python 端會 normalize
                        output_mode: omW?.value ?? "",
                        file_configs: cfW?.value || "{}",
                    })
                });
                if (!resp.ok) return;
                const data = await resp.json();
                if (data.result !== undefined) {
                    resW.value = data.result;
                    if (resW.inputEl) resW.inputEl.value = resW.value;
                    this.setDirtyCanvas(true);
                }
            } catch (e) {
                console.warn("[FlowerMultilinePromptSelector] preview-selection 失敗：", e);
            }
        };
    };

    const setupStringComparison = (nodeType, nodeName) => {
        if (nodeType.__flower_comparison_setup_done) return;
        nodeType.__flower_comparison_setup_done = true;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreated) onNodeCreated.apply(this, arguments);

            // 字串A、字串B 均為 Python 原生 widget，完全交給 ComfyUI 原生系統管理高度，
            // 不自訂 computeSize / onResize，避免觸發 LiteGraph 的自動增高迴圈。
            this.size = [400, 350];
        };
    };

    const setupKeywordReplacer = (nodeType, nodeName) => {
        if (nodeType.__flower_replacer_setup_done) return;
        nodeType.__flower_replacer_setup_done = true;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreated) onNodeCreated.apply(this, arguments);

            // 尋找主輸入文字框 "text"
            const mainText = this.widgets.find(w => w.name === "text");
            if (mainText) {
                // ComfyUI 預設多行文本高度通常是 80 左右
                // 我們將其設為 120 (約 6 行高度) 以符合用戶「目前的1.5倍高度」與「至少 3 行」
                mainText.computeSize = (w) => [220, 120];
            }

            // 調整節點寬度以容納多組輸入
            this.size[0] = 440;
        };
    };

    const setupTCSCConverter = (nodeType, nodeName) => {
        if (nodeType.__flower_tcsc_setup_done) return;
        nodeType.__flower_tcsc_setup_done = true;

        // Message constants
        const MESSAGES = {
            INSTALLED: "✅ OpenCC is already installed! (OpenCC 已安裝)\n\nLocation info is printed in the server console.",
            CONFIRM_INSTALL: "⚠️ OpenCC not found. Install now? (這可能需要一點時間)\n\n未檢測到 OpenCC。是否立即安裝？\n\n檢查後台黑色視窗(Console)可看到即時進度。\nCheck your ComfyUI console for live progress.",
            INSTALLING: "⏳ Installing... Please wait.\n\nCheck the console window for live progress.\n正在安裝... 請稍候。請查看後台黑色視窗以獲取即時進度。",
            SUCCESS: "✅ Installation Successful! Please RESTART ComfyUI.\n\n安裝成功！請重新啟動 ComfyUI 以生效。\n\n",
            SUCCESS_ALERT: "✅ Installation Successful! Please RESTART ComfyUI.",
            FAILED: "❌ Installation Failed.\n\n安裝失敗。\n\n",
            FAILED_ALERT: "❌ Installation Failed. See details in the result box."
        };

        // Helper function to update result widget with text
        const updateResultWidget = (widget, text) => {
            if (!widget) return;
            widget.value = text;
            if (widget.inputEl) {
                widget.inputEl.value = text;
            }
        };

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreated) onNodeCreated.apply(this, arguments);

            // 1. Create read-only result widget
            if (ComfyWidgets && ComfyWidgets["STRING"]) {
                if (!this.widgets.find(w => w.name === "result_dialog")) {
                    const res = ComfyWidgets["STRING"](this, "result_dialog", ["STRING", { multiline: true }], app).widget;
                    res.label = "Conversion Result";
                    res.value = "";
                    res.serialize = false;

                    // Set to read-only style
                    if (res.inputEl) {
                        res.inputEl.readOnly = true;
                        res.inputEl.style.opacity = "0.7";
                    }

                    res.computeSize = (w) => [220, 100];
                    this.resultWidget = res;
                }
            }

            // 2. Create auto-install button
            if (!this.widgets.find(w => w.name === "install_btn")) {
                const btn = this.addWidget("button", "自動偵測並安裝 OPENCC", null, async () => {
                    try {
                        // Check if OpenCC is already installed
                        const checkResp = await api.fetchApi("/flower-tools/check-opencc");
                        const checkData = await checkResp.json();
                        const resWidget = this.widgets.find(w => w.name === "result_dialog");

                        if (checkData.installed) {
                            const locationMsg = checkData.location ? `\n\n安裝位置 / Installed at:\n${checkData.location}` : "";
                            const msg = `✅ OpenCC is already installed! (OpenCC 已安裝)${locationMsg}`;
                            window.alert(msg);
                            updateResultWidget(resWidget, msg);
                            return;
                        }

                        // Confirm installation
                        if (!window.confirm(MESSAGES.CONFIRM_INSTALL)) return;

                        // Show installing message
                        updateResultWidget(resWidget, MESSAGES.INSTALLING);

                        // Execute installation
                        const installResp = await api.fetchApi("/flower-tools/install-opencc", { method: "POST" });
                        const installData = await installResp.json();

                        // Handle result
                        if (installData.success) {
                            window.alert(MESSAGES.SUCCESS_ALERT);
                            updateResultWidget(resWidget, MESSAGES.SUCCESS + installData.log);
                        } else {
                            window.alert(MESSAGES.FAILED_ALERT);
                            updateResultWidget(resWidget, MESSAGES.FAILED + installData.log);
                        }
                        this.setDirtyCanvas(true);

                    } catch (e) {
                        window.alert("Error checking/installing OpenCC: " + e);
                    }
                });
                btn.label = btn.name;   // 畫面顯示的文字（沒有 label 時按鈕會直接顯示 name）
                btn.name = "install_btn";
                btn.serialize = false;
            }

            // Set default node size
            this.size[0] = 400;
        };

        // Handle execution results
        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            if (onExecuted) onExecuted.apply(this, arguments);
            if (message.text) {
                const res = this.widgets.find(w => w.name === "result_dialog");
                if (res) {
                    res.value = message.text[0];
                    if (res.inputEl) res.inputEl.value = res.value;
                    this.setDirtyCanvas(true);
                }
            }
        };
    };
    // ── 長篇文字彈窗 ─────────────────────────────────────────────────────────────
    // Chrome 的 alert() 只顯示大約 20 行，多出的部分會被截掉，所以長篇說明改用自製彈窗：
    // 半透明遮罩 + 置中視窗，內容超過視窗高度時可以捲動；按「關閉」、Esc 或點視窗外側都能關閉。
    const showTextDialog = (title, text) => {
        const DIALOG_ID = "flower-text-dialog";
        document.getElementById(DIALOG_ID)?.remove();   // 同時只保留一個
        const previousFocus = document.activeElement;    // 關閉後把鍵盤焦點還回去

        // 建立元素並套用樣式的小工具
        const make = (tag, css) => {
            const el = document.createElement(tag);
            el.style.cssText = css;
            return el;
        };
        const BORDER = "1px solid var(--border-color, #4e4e4e)";
        const overlay = make("div", "position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.6);");
        const box = make("div", `display:flex;flex-direction:column;width:min(780px, 92vw);max-height:85vh;background:var(--comfy-menu-bg, #202020);color:var(--input-text, #ddd);border:${BORDER};border-radius:8px;box-shadow:0 8px 32px rgba(0,0,0,0.5);font-family:sans-serif;text-align:left;`);
        const header = make("div", `padding:12px 16px;font-size:16px;font-weight:bold;border-bottom:${BORDER};`);
        const body = make("div", "overflow-y:auto;overscroll-behavior:contain;padding:12px 16px;white-space:pre-wrap;font-size:14px;line-height:1.7;user-select:text;");
        const footer = make("div", `padding:10px 16px;text-align:right;border-top:${BORDER};`);
        const closeBtn = make("button", `padding:6px 20px;cursor:pointer;background:var(--comfy-input-bg, #333);color:var(--input-text, #ddd);border:${BORDER};border-radius:4px;`);

        overlay.id = DIALOG_ID;
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-label", title);
        box.tabIndex = -1;           // 點到視窗任何地方焦點都留在彈窗內，Esc 才收得到
        header.textContent = title;
        body.textContent = text;     // 純文字顯示，不解析 HTML
        body.tabIndex = 0;           // 可用方向鍵 / PageDown 捲動
        closeBtn.type = "button";
        closeBtn.textContent = "關閉 (Close)";

        const close = () => {
            overlay.remove();
            previousFocus?.focus?.();
        };
        closeBtn.addEventListener("click", close);
        overlay.addEventListener("pointerdown", (e) => {
            if (e.target === overlay) close();   // 只有點到遮罩（視窗外側）才關閉
        });
        overlay.addEventListener("keydown", (e) => {
            e.stopPropagation();     // 彈窗開著時，按鍵不要觸發 ComfyUI 的快捷鍵
            if (e.key === "Escape") close();
        });

        footer.appendChild(closeBtn);
        box.append(header, body, footer);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        body.focus();
    };

    // ── 節點上的「❓ 說明 (Help)」按鈕 ─────────────────────────────────────────
    // 包住節點的 onNodeCreated：等節點自己的欄位 / 按鈕都建立完，才把說明按鈕接在最後面。
    // 放最後面是為了不讓舊工作流程已儲存的欄位值錯位（工作流程是依欄位順序存值的）。
    // 說明文字集中在下方的 NODE_HELP。
    const HELP_BUTTON = "flower_help_btn";
    const addHelpButton = (nodeType, help) => {
        if (nodeType.__flower_help_setup_done) return;
        nodeType.__flower_help_setup_done = true;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated?.apply(this, arguments);
            if (this.widgets?.find(w => w.name === HELP_BUTTON)) return r;

            const heightBefore = this.size[1];
            const btn = this.addWidget("button", HELP_BUTTON, null,
                () => showTextDialog(help.title, help.text), { serialize: false });
            btn.label = "❓ 說明 (Help)";   // 按鈕優先顯示 label；不設的話會顯示上面的 name
            btn.serialize = false;          // 不儲存到工作流程 JSON
            // 標記成節點的基本欄位：Prompt Selector 重建檔案按鈕時才不會把它一起刪掉
            btn.is_base_widget = true;
            // 節點加高一列，避免多行文字框被壓縮
            this.setSize([this.size[0], Math.max(this.size[1], heightBefore + 28)]);
            return r;
        };
    };

    // 🌸Flower Load Text From Folder「❓ 說明 (Help)」按鈕彈窗顯示的文字（純文字）。
    // 欄位增減或行為改變時，記得同步更新這裡。
    const LTFF_HELP_TEXT = [
        "■ 這個節點在做什麼",
        "從資料夾裡依序讀取 .txt 文字檔，每次執行輸出「一個檔案」或「一個分段」的文字。",
        "常用來把長篇小說／文章逐段送給 AI 語音（TTS）朗讀。",
        "",
        "■ 基本使用步驟",
        "1. 在 directory 填入存放 .txt 的資料夾路徑。",
        "2. 按下「🔄 Refresh File List」：下方「檔案清單」會列出所有檔案（或分段），",
        "   「檔案內容」會顯示 seed 對應的那一項，不必執行整個工作流程。",
        "3. seed 就是清單的編號：seed = 3 就輸出清單第 3 項。",
        "   把 seed 的「生成後控制（control after generate）」設為 increment，",
        "   每執行一次就自動換下一項。",
        "",
        "■ 欄位說明",
        "[directory]",
        "  存放 .txt 的資料夾絕對路徑（例：D:/小說/老子）。只讀取該資料夾內副檔名為 .txt 的檔案，",
        "  不含子資料夾。檔案請存成 UTF-8 編碼。",
        "[filter_keyword]（篩選關鍵字）",
        "  只保留檔名含有關鍵字的檔案（不分大小寫）。空白＝不篩選。",
        "  「|」代表 OR、「&」代表 AND。例：A&B|C → 檔名含 A 且含 B，或是含 C。",
        "[negativeKeyword]（排除關鍵字）",
        "  從篩選結果中，再排除檔名符合的檔案。語法與 filter_keyword 相同。",
        "[seed]",
        "  要輸出第幾項，從 1 開始，對應下方清單的編號。超過總項數時會從頭循環。",
        "[continuous_processing]（連續處理次數）",
        "  同一項連續處理幾次，預設 1。設為 k 時：seed 1~k 輸出第 1 項、seed k+1~2k 輸出第 2 項，依此類推。",
        "[sort_mode]（排序方式）",
        "  字母排序：依檔名字母排列（不分大小寫）。",
        "  自然排序：數字依大小排列，例如 file2 會排在 file10 之前。",
        "[max_chars_per_segment]（每段字數上限）",
        "  100 以上：啟用分段，每一段都不會超過這個字數（硬性上限）。",
        "  小於 100（含 -1）：不分段，一個檔案就是一項，輸出整個檔案內容（此時章節相關欄位不作用）。",
        "[split_symbols]（分段符號）",
        "  分段時優先在這些符號「之後」切斷，預設 ,.?!;:，。？！；：",
        "  成對括號「」『』［］【】〔〕｛｝＜＞〈〉《》（）內的文字會盡量放在同一段，不會從括號中間切開",
        "  （除非括號本身比字數上限還長）。",
        "[split_by_chapter]（章節分段模式，分段不會跨章）",
        "  無：不分章，整個檔案依字數上限分段，檔名不加章名（有填特殊符號分章時，仍會依符號分章）。",
        "  根據章編號分章輸出(第一章)：依文中的「第X章」切章（預設），章內再依字數分段。",
        "  根據字數自編章節輸出(4000字合成一章)：文章沒有章標題時使用，",
        "    依 chars_per_auto_chapter 的字數自動分成「第一章、第二章…」，並在換行處切斷。",
        "  「第X章」的判斷規則（章編號模式）：",
        "    ‧ 必須單獨一行，只寫「第X章」（X 可為中文數字或阿拉伯數字，如 第三章、第十二章、第123章），",
        "      前後可有空白（含全形空白）或括號，例如【第三章】。",
        "    ‧ 後面接了任何其他文字都不算章標題，例如「第五章是將…」、「第一章 道可道」、「第三章：標題」。",
        "      這樣正文中引用「第X章」的句子才不會被誤認成新的一章。",
        "    ‧ 第一個章標題之前的文字會獨立成「前言」，不會和第一章混在一起。",
        "    ‧ 檔名格式：檔名-編號章名-段落號-結尾字元位置，例：老子-000前言-0001-8、老子-001第一章-0002-17",
        "[chars_per_auto_chapter]（自編章節字數）",
        "  只用於「根據字數自編章節輸出」模式：每一章大約幾個字，預設 4000。其他模式不作用。",
        "[replace_fullwidth_space]（以半形空白取代全形空白）",
        "  勾選：輸出文字與預覽中的全形空白（　）換成半形空白。有些 AI 語音無法正常處理全形空白。",
        "[append_fullwidth_period]（輸出文字末端增加全形句點）",
        "  勾選：輸出文字的最後一個字若不是分段符號，就補上「。」，避免 AI 語音把最後一個字的尾音吃掉。",
        "[strip_line_leading_space]（刪除行首空白字元）",
        "  勾選：刪除每一行行首的空白（全形、半形都算），避免 AI 語音唸到行首空白時產生顫音。",
        "[remove_blank_lines]（刪除空白行）",
        "  勾選：沒有任何字（或只有空白）的行整行刪除，輸出的結尾也不留空行。",
        "[chapter_heading_symbols]（特殊符號分章）",
        "  預設空白＝不額外分章。有些文章除了「第X章」之外，還用符號標示小標題，可以填在這裡。",
        "  填入「兩個字一組」的符號：第 1 個字是開頭符號、第 2 個字是結尾符號。",
        "  例：填「【】＜＞」，整行以「【」或「＜」開頭、並以「】」或「＞」結尾的行，就會當成新的一章。",
        "    ‧ 該行必須單純：符號中間至少有一個字，且中間不能再出現這些符號。",
        "      例如「【註一】說明文字【註二】」不會被當成標題。",
        "  split_by_chapter 三種模式都有作用，章名依模式而定：",
        "    ‧ 根據章編號分章輸出：章名為「第X章_001【標題】」。001 是該章內的流水號，每章重新從 001 起算；",
        "      出現在第一個「第X章」之前的符號標題，章名前綴是「前言」。",
        "    ‧ 根據字數自編章節輸出：同樣是「第X章_001【標題】」，第X章是按字數自編的章號。",
        "      若字數分界剛好落在標題與內文之間，會改在標題之前分章，讓標題跟著內文走。",
        "    ‧ 無（以及章編號模式但全文沒有任何「第X章」時）：每個標題自己就是一章，章名就是標題，",
        "      例如 001【標題】、002【標題】；第一個標題之前的文字是「前言」。",
        "  不分段（max_chars_per_segment 小於 100）時，這個欄位不作用。",
        "",
        "■ 輸出說明",
        "text：目前這一項的文字內容（已套用上面的勾選選項）。",
        "full_path / file_name / file_name_no_ext：不分段時是原檔案的路徑與檔名；",
        "  分段時是「虛擬」的檔名（含章名、段落號、結尾字元位置），可用來替語音檔命名。",
        "",
        "■ 節點上的其他元件",
        "🔄 Refresh File List：依目前設定即時預覽，顯示完整清單與 seed 對應的完整內容。",
        "檔案內容 (Content Preview)：唯讀，顯示目前這一項的文字。",
        "檔案清單 (File List)：唯讀，每行格式為「序號- 檔名-章名-段落號-結尾字元位置」。",
        "  執行節點後，清單超過 60 項時只列出目前項目附近的項目（完整清單請按 Refresh）；",
        "  內容預覽最多顯示 5000 字，但 text 輸出永遠是完整內容。",
    ].join("\n");

    const setupLoadTextFromFolder = (nodeType, nodeName) => {
        if (nodeType.__flower_ltff_setup_done) return;
        nodeType.__flower_ltff_setup_done = true;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreated) onNodeCreated.apply(this, arguments);

            if (!ComfyWidgets || !ComfyWidgets["STRING"]) return;

            // 檔案內容預覽欄（唯讀）
            if (!this.widgets.find(w => w.name === "content_preview")) {
                const cp = ComfyWidgets["STRING"](this, "content_preview", ["STRING", { multiline: true }], app).widget;
                cp.label = "檔案內容 (Content Preview)";
                cp.value = "";
                cp.serialize = false;                // 不儲存到工作流程 JSON
                // 上面那行只管「存檔」；「執行」時送給伺服器的資料要另外用 options.serialize 排除。
                // 沒排除的話，框裡的文字會被當成節點輸入送出，並跟著每一次的執行紀錄累積在伺服器上
                // （按過 Refresh 後框裡是完整內容與完整清單，可能有上百萬字，會讓 ComfyUI 越跑越慢）
                (cp.options ??= {}).serialize = false;
                if (cp.inputEl) {
                    cp.inputEl.readOnly = true;
                    cp.inputEl.style.opacity = "0.7";
                }
            }

            // 檔案清單顯示欄（唯讀）
            if (!this.widgets.find(w => w.name === "file_list_display")) {
                const fl = ComfyWidgets["STRING"](this, "file_list_display", ["STRING", { multiline: true }], app).widget;
                fl.label = "檔案清單 (File List)";
                fl.value = "";
                fl.serialize = false;                // 不儲存到工作流程 JSON
                (fl.options ??= {}).serialize = false;  // 執行時也不送給伺服器（原因同上方 content_preview）
                if (fl.inputEl) {
                    fl.inputEl.readOnly = true;
                    fl.inputEl.style.opacity = "0.7";
                }
            }

            // Refresh 按鈕：不需執行節點即可立即預覽目錄中的文字檔清單
            if (!this.widgets.find(w => w.name === "ltff_refresh_btn")) {
                const rfBtn = this.addWidget("button", "🔄 Refresh File List (重新整理檔案清單)", null, async () => {
                    // 收集所有與輸出相關的 widget 值，呼叫後端執行完整節點邏輯以取得預覽
                    const wv = (n, d = "") => {
                        const w = this.widgets.find(w => w.name === n);
                        return w && w.value != null ? String(w.value) : d;
                    };
                    const cp = this.widgets.find(w => w.name === "content_preview");
                    const fl = this.widgets.find(w => w.name === "file_list_display");

                    const params = new URLSearchParams({
                        directory: wv("directory", "").trim(),
                        filter_keyword: wv("filter_keyword", "").trim(),
                        negativeKeyword: wv("negativeKeyword", "").trim(),
                        seed: wv("seed", "1"),
                        continuous_processing: wv("continuous_processing", "1"),
                        sort_mode: wv("sort_mode", "字母排序(Alphabetical)"),
                        max_chars_per_segment: wv("max_chars_per_segment", "100"),
                        split_symbols: wv("split_symbols", ",.?!;:，。？！；："),
                        split_by_chapter: wv("split_by_chapter", "根據章編號分章輸出(第一章)"),
                        chars_per_auto_chapter: wv("chars_per_auto_chapter", "4000"),
                        // 勾選時預覽框也會把全形空白換成半形空白（與節點輸出一致）；BOOLEAN widget 的值為 true / false
                        replace_fullwidth_space: wv("replace_fullwidth_space", "true"),
                        // 勾選時預覽框的文字結尾若不是分段符號，也會補上全形句點（與節點輸出一致）
                        append_fullwidth_period: wv("append_fullwidth_period", "true"),
                        // 勾選時預覽框也會刪除每一行行首的空白字元（與節點輸出一致）
                        strip_line_leading_space: wv("strip_line_leading_space", "true"),
                        // 勾選時預覽框也會刪除空白行（與節點輸出一致）
                        remove_blank_lines: wv("remove_blank_lines", "true"),
                        // 特殊符號分章（例如「【】＜＞」）：預覽的章節切分要與節點輸出一致；空白＝不額外分章
                        chapter_heading_symbols: wv("chapter_heading_symbols", "").trim(),
                    });

                    try {
                        const resp = await api.fetchApi(
                            `/flower-tools/preview-text-segments?${params.toString()}`
                        );
                        if (!resp.ok) {
                            const errMsg = `預覽失敗（HTTP ${resp.status}）`;
                            if (cp) { cp.value = errMsg; if (cp.inputEl) cp.inputEl.value = cp.value; }
                            if (fl) { fl.value = errMsg; if (fl.inputEl) fl.inputEl.value = fl.value; }
                            this.setDirtyCanvas(true);
                            return;
                        }
                        const data = await resp.json();
                        if (cp) {
                            cp.value = data.text || "";
                            if (cp.inputEl) cp.inputEl.value = cp.value;
                        }
                        if (fl) {
                            fl.value = data.file_list || "";
                            if (fl.inputEl) fl.inputEl.value = fl.value;
                        }
                        this.setDirtyCanvas(true);
                    } catch (e) {
                        console.error("[FlowerLoadTextFromFolder] Refresh 失敗：", e);
                        if (cp) { cp.value = `預覽失敗：${e}`; if (cp.inputEl) cp.inputEl.value = cp.value; }
                    }
                });
                rfBtn.label = rfBtn.name;   // 畫面顯示的文字（沒有 label 時按鈕會直接顯示 name）
                rfBtn.name = "ltff_refresh_btn";
                rfBtn.serialize = false;
            }

            // 不自訂 computeSize 也不攔截 onResize——完全交給 ComfyUI 原生系統管理，
            // 就像 setupTCSCConverter 一樣，拖曳時節點高度自然伸縮，不會產生迴圈。
            // 初始高度加大以確保 Refresh 按鈕在所有 widget 之後仍可見（說明按鈕由 addHelpButton 接在其下方）
            this.size = [500, 720];
        };

        // 從已儲存的工作流程載入後回填顯示值（由 onExecuted 在重新執行時更新，無需額外處理）
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (config) {
            if (onConfigure) onConfigure.apply(this, arguments);

            // seed 改為從 1 開始（對應下方清單編號）。舊工作流程存的可能是 0，而後端的最小值是 1，
            // 不修正的話執行時會被後端擋下（value smaller than min），所以載入後把小於 1 的值改成 1。
            // onConfigure 呼叫時，儲存的 widget 值已經套用完畢。
            const seedWidget = this.widgets?.find(w => w.name === "seed");
            if (seedWidget && Number(seedWidget.value) < 1) seedWidget.value = 1;
        };

        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            if (onExecuted) onExecuted.apply(this, arguments);

            if (message.text) {
                const cp = this.widgets.find(w => w.name === "content_preview");
                if (cp) {
                    cp.value = message.text[0];
                    if (cp.inputEl) cp.inputEl.value = cp.value;
                }
            }
            if (message.file_list) {
                const fl = this.widgets.find(w => w.name === "file_list_display");
                if (fl) {
                    fl.value = message.file_list[0];
                    if (fl.inputEl) fl.inputEl.value = fl.value;
                }
            }
            this.setDirtyCanvas(true);
        };
    };

    // 🌸Flower Load Images：唯讀的圖片清單框 + Refresh 按鈕
    // 這些欄位決定「目前是哪一張圖片」，任何一個變動就要重新載入清單與預覽圖
    const LI_INPUTS = ["directory", "file_type", "sort_mode", "seed", "continuous_processing"];

    // 把文字放進清單框
    const liShowList = (node, text) => {
        const fl = node.widgets?.find(w => w.name === "file_list_display");
        if (!fl) return;
        fl.value = text;
        if (fl.inputEl) fl.inputEl.value = text;
        node.setDirtyCanvas(true);
    };

    // 在節點最下方顯示指定的圖片；不給檔名則清空
    const liShowImage = (node, directory, fileName) => {
        const view = node.__flowerImageView;
        if (!view) return;
        const { img, caption } = view;
        if (!fileName) {
            img.removeAttribute("src");
            img.style.display = "none";
            caption.textContent = "（沒有可顯示的圖片）";
            return;
        }
        img.style.display = "";
        caption.textContent = fileName;
        img.onload = () => { caption.textContent = `${fileName}　${img.naturalWidth} × ${img.naturalHeight}`; };
        img.onerror = () => { caption.textContent = `${fileName}（無法顯示）`; };
        // t 參數讓瀏覽器每次都重新抓圖：圖片被覆蓋後才不會看到舊的快取
        const params = new URLSearchParams({ directory, file_name: fileName, t: Date.now() });
        img.src = api.apiURL(`/flower-tools/view-image?${params.toString()}`);
    };

    // 依節點目前的欄位值，向後端取得完整清單與對應的圖片
    const liLoad = async (node) => {
        // 欄位由其他節點接線輸入時，節點上看到的值不是實際值，等執行後由 onExecuted 顯示
        if (node.inputs?.some(i => LI_INPUTS.includes(i.name) && i.link != null)) return;

        const params = new URLSearchParams();
        for (const name of LI_INPUTS) {
            params.set(name, String(node.widgets.find(w => w.name === name)?.value ?? "").trim());
        }
        // 連續切換 seed 時，較早送出的請求可能較晚回來，只採用最後一次的結果
        const seq = node.__flowerImageSeq = (node.__flowerImageSeq ?? 0) + 1;
        try {
            const resp = await api.fetchApi(`/flower-tools/list-images?${params.toString()}`);
            const data = await resp.json();
            if (seq !== node.__flowerImageSeq) return;
            liShowList(node, resp.ok ? data.file_list : data.error);
            liShowImage(node, params.get("directory"), resp.ok ? data.file_name : null);
        } catch (e) {
            console.error("[FlowerLoadImages] 讀取清單失敗：", e);
            liShowList(node, `讀取清單失敗：${e}`);
        }
    };

    // 欄位變動後稍等一下再載入，打字輸入路徑時才不會每個字都送一次請求
    const liScheduleLoad = (node) => {
        clearTimeout(node.__flowerImageTimer);
        node.__flowerImageTimer = setTimeout(() => liLoad(node), 300);
    };

    const setupLoadImages = (nodeType, nodeName) => {
        if (nodeType.__flower_li_setup_done) return;
        nodeType.__flower_li_setup_done = true;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreated) onNodeCreated.apply(this, arguments);

            if (!ComfyWidgets || !ComfyWidgets["STRING"]) return;

            // 圖片清單顯示欄（唯讀）
            if (!this.widgets.find(w => w.name === "file_list_display")) {
                const fl = ComfyWidgets["STRING"](this, "file_list_display", ["STRING", { multiline: true }], app).widget;
                fl.label = "圖片清單 (File List)";
                fl.value = "";
                fl.serialize = false;                   // 不儲存到工作流程 JSON
                (fl.options ??= {}).serialize = false;  // 執行時也不送給伺服器，清單才不會累積在執行紀錄中
                if (fl.inputEl) {
                    fl.inputEl.readOnly = true;
                    fl.inputEl.placeholder = "圖片清單 (File List)：輸入 directory 後顯示";
                    fl.inputEl.style.opacity = "0.7";
                }
            }

            // Refresh 按鈕：資料夾裡的檔案有增減或被覆蓋時，手動重新載入清單與預覽圖
            if (!this.widgets.find(w => w.name === "li_refresh_btn")) {
                const rfBtn = this.addWidget("button", "li_refresh_btn", null,
                    () => liLoad(this), { serialize: false });   // 按鈕的值不需送給伺服器
                rfBtn.label = "🔄 Refresh File List (重新整理檔案清單)";
                rfBtn.serialize = false;
            }

            // 欄位一變動就自動載入（保留原本的 callback）
            for (const name of LI_INPUTS) {
                const widget = this.widgets.find(w => w.name === name);
                if (!widget) continue;
                const callback = widget.callback;
                const node = this;
                widget.callback = function () {
                    const r = callback?.apply(this, arguments);
                    liScheduleLoad(node);
                    return r;
                };
            }

            // 只設初始大小，之後交給 ComfyUI 原生系統管理高度
            this.size = [420, 460];
        };

        // 開啟已儲存的工作流程（或複製貼上節點）時，欄位值是直接套用的，不會觸發上面的 callback
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            if (onConfigure) onConfigure.apply(this, arguments);
            if (this.widgets?.find(w => w.name === "directory")?.value) liScheduleLoad(this);
        };

        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            if (onExecuted) onExecuted.apply(this, arguments);
            // 執行後顯示目前項目附近的清單
            if (message.file_list) liShowList(this, message.file_list[0]);
            // 欄位由其他節點接線輸入時，預覽圖以這次實際取用的圖片為準
            const linked = this.inputs?.some(i => LI_INPUTS.includes(i.name) && i.link != null);
            if (linked && message.li_preview) liShowImage(this, ...message.li_preview);
        };
    };

    // Load Images 節點最下方的預覽圖。要在說明按鈕加完之後才加，才會排在節點的最底部
    const addImagePreview = (nodeType) => {
        if (nodeType.__flower_li_preview_setup_done) return;
        nodeType.__flower_li_preview_setup_done = true;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated?.apply(this, arguments);
            if (this.widgets?.find(w => w.name === "image_preview")) return r;

            const root = document.createElement("div");
            root.style.cssText = "display:flex;flex-direction:column;width:100%;height:100%;overflow:hidden;";
            const img = document.createElement("img");
            img.style.cssText = "flex:1;min-height:0;width:100%;object-fit:contain;display:none;";
            const caption = document.createElement("div");
            caption.style.cssText = "flex:none;text-align:center;font-size:12px;line-height:18px;color:var(--input-text, #ddd);opacity:0.7;";
            caption.textContent = "（沒有可顯示的圖片）";
            root.append(img, caption);
            this.__flowerImageView = { img, caption };

            // 只給最小高度：節點拉大時，預覽圖跟著原生系統一起變大（不自訂 computeSize）
            const widget = this.addDOMWidget("image_preview", "flower_image_preview", root, {
                serialize: false,
                hideOnZoom: false,
                getMinHeight: () => 240,
            });
            widget.serialize = false;
            this.setSize([this.size[0], Math.max(this.size[1], 740)]);
            return r;
        };
    };

    const setupAudioMerge = (nodeType, nodeName) => {
        // 防重複初始化
        if (nodeType.__flower_am_setup_done) return;
        nodeType.__flower_am_setup_done = true;

        // ── 顯示 / 隱藏音檔清單列表 ──────────────────────────────────────────────
        // 隱藏只是「把音檔按鈕從節點上移出」，勾選狀態（node.audioConfigs / fileConfigs）完全不動，
        // 所以不影響合併功能，再次顯示時 ON/OFF 也會維持原樣。
        // 完整的按鈕清單記在 node._audioButtons（plain 物件，尚未是實體 widget）；
        // 隱藏狀態記在 node.properties，會隨工作流程一起儲存，載入後維持隱藏（預設為顯示）。
        const LIST_HIDDEN_PROP = "flower_audio_list_hidden";

        // 依 node._audioListHidden 決定音檔按鈕是否放在節點上。
        // 一律用「單一次 splice」同時完成移出與放入（原因見 rebuildAudioButtons 的效能說明）
        const _applyAudioListVisibility = (node) => {
            if (!node.widgets) return;
            const keptWidgets = node.widgets.filter(w => !w._is_audio_file_btn);
            const shownButtons = node._audioListHidden ? [] : (node._audioButtons || []);
            node.widgets.splice(0, node.widgets.length, ...keptWidgets, ...shownButtons);
        };

        const _setAudioListHidden = (node, hidden) => {
            node._audioListHidden = !!hidden;
            // 記在 node.properties 隨工作流程儲存；顯示（預設）時直接移除，讓舊工作流程維持原樣
            if (!node.properties) node.properties = {};
            if (node._audioListHidden) node.properties[LIST_HIDDEN_PROP] = true;
            else delete node.properties[LIST_HIDDEN_PROP];

            _applyAudioListVisibility(node);
            // 隱藏 → 節點高度縮短；顯示 → 節點高度放大到容納所有按鈕（與 Refresh 後的高度處理相同）
            _fitTextWidgetHeights(node);
        };

        // ── 重新建立音檔勾選按鈕清單 ────────────────────────────────────────────
        // 移除舊的音檔按鈕，依新的 files 陣列重新產生，並同步 audioConfigs / fileConfigs widget
        // （新舊按鈕的「移除 + 加入」會在函式最後合併成一次 splice，原因見下方「一次性替換」的說明）
        const rebuildAudioButtons = (node, files) => {
            if (!node.widgets) return;

            // 固定字母排序，與 Python 後端保持一致，避免清單順序混亂
            const sortedFiles = [...files].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));

            // 同步 audioConfigs：保留既有勾選狀態，移除不在目錄的舊項目
            const newConfigs = {};
            for (const f of sortedFiles) {
                newConfigs[f] = node.audioConfigs?.[f] || { enabled: false };
            }
            node.audioConfigs = newConfigs;

            // 寫回 fileConfigs widget（供工作流程儲存時保存勾選狀態）
            const cfw = node.widgets.find(w => w.name === "fileConfigs");
            if (cfw) cfw.value = JSON.stringify(node.audioConfigs, null, 2);

            // 依排序後的清單「建立」音檔切換按鈕物件（此時還不加入節點，最後一次性加入）。
            // 物件欄位與 node.addWidget("button", ...) 產生的相同，加入節點時前端會自動轉成實體按鈕 widget
            const makeButtonWidget = (name, callback) => ({ type: "button", name, value: null, y: 0, options: {}, callback });
            const newButtons = [];
            for (const filename of sortedFiles) {
                const btn = makeButtonWidget(filename, () => {
                    // 切換該檔案的勾選狀態
                    if (!node.audioConfigs) node.audioConfigs = {};
                    const prev = node.audioConfigs[filename]?.enabled || false;
                    node.audioConfigs[filename] = { enabled: !prev };

                    // 更新 fileConfigs widget
                    const cfw = node.widgets.find(w => w.name === "fileConfigs");
                    if (cfw) cfw.value = JSON.stringify(node.audioConfigs, null, 2);

                    // 同步 result_dialog 顯示最新已選清單
                    _syncResultDialog(node);
                    node.setDirtyCanvas(true);
                });
                btn._is_audio_file_btn = true;
                btn.serialize = false;
                // 固定每個按鈕高度（35px 橫條 + 5px 間距）
                btn.computeSize = () => [220, 40];

                // 自訂繪製：左側 ON/OFF 狀態標籤 + 右側檔名
                btn.draw = function (ctx, node, width, y, height) {
                    const enabled = node.audioConfigs?.[this.name]?.enabled || false;

                    // 背景橫條
                    ctx.fillStyle = "#121212";
                    ctx.beginPath();
                    ctx.roundRect(20, y, width - 40, 35, 6);
                    ctx.fill();
                    ctx.strokeStyle = enabled ? "#27ae60" : "#444";
                    ctx.lineWidth = enabled ? 2 : 1;
                    ctx.stroke();

                    // ON / OFF 狀態標籤（左側）
                    ctx.fillStyle = enabled ? "#27ae60" : "#555";
                    ctx.beginPath();
                    ctx.roundRect(25, y + 3, 65, 29, 4);
                    ctx.fill();
                    ctx.fillStyle = "#fff";
                    ctx.font = "bold 14px Arial";
                    ctx.textAlign = "center";
                    ctx.fillText(enabled ? "✓ ON" : "OFF", 57, y + 22);

                    // 檔名（過長時截斷並加省略號）
                    ctx.textAlign = "left";
                    ctx.font = "16px Arial";
                    ctx.fillStyle = enabled ? "#ddd" : "#777";
                    let displayName = this.name;
                    const maxW = width - 130;
                    while (ctx.measureText(displayName).width > maxW && displayName.length > 4) {
                        displayName = displayName.slice(0, -4) + "...";
                    }
                    ctx.fillText(displayName, 100, y + 22);
                };
                newButtons.push(btn);
            }

            // ── 一次性替換節點上的音檔按鈕（移除全部舊按鈕 + 加入全部新按鈕 = 只做一次 splice）──
            // 效能關鍵：ComfyUI 前端（1.57.x）在每次 node.widgets 被 push / splice 之後，
            // 都會對「目前全部」widget 重新整理一次（轉成實體 widget、重名檢查、重新登記），
            // 單次成本大約與 widget 數量的平方成正比（450 個 widget 時單次約 120 ms）。
            // 舊寫法逐一 addWidget 與逐一 splice，N 個檔案就整理 2N 次，總成本約 N 的三次方：
            // 450 個檔案時「加入」與「移除」各要約 25 秒，瀏覽器完全沒有回應。
            // 合併成單一次 splice 後只整理一次（450 個約 0.15 秒）。
            // 注意：請勿改回在迴圈中逐一 addWidget / splice。
            for (const w of node.widgets) {
                if (w._is_audio_file_btn && w.inputEl) w.inputEl.remove();
            }
            // 記住完整的新按鈕清單，再依「顯示 / 隱藏」狀態放上節點：
            // 清單目前是隱藏時，新按鈕只先記下、不放上節點（Refresh 後仍維持隱藏）
            node._audioButtons = newButtons;
            _applyAudioListVisibility(node);

            // 原本每次 addWidget 內部都會呼叫 expandToFitContent()（只放大、不縮小）；
            // 改為一次加入後，這裡補一次同樣的效果，載入工作流程時節點高度仍足以容納所有按鈕
            const needSize = node.computeSize();
            node.setSize([Math.max(node.size[0], needSize[0]), Math.max(node.size[1], needSize[1])]);

            // 重新整理後同步 result_dialog
            _syncResultDialog(node);
            node.setDirtyCanvas(true);
        };

        // ── 同步 result_dialog：即時顯示已勾選的音檔清單 ───────────────────────
        const _syncResultDialog = (node) => {
            const enabled = Object.entries(node.audioConfigs || {})
                .filter(([_, cfg]) => cfg.enabled)
                .map(([f]) => f)
                .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
            const res = node.widgets.find(w => w.name === "result_dialog");
            if (res) {
                res.value = enabled.join("\n");
                if (res.inputEl) res.inputEl.value = res.value;
            }
        };

        // ── Refresh 後重新調整高度（一次性，不攔截 onResize / computeSize）──────
        // 問題：目錄曾有數百個音檔時，節點高度會被撐得很高；之後 Refresh 成只有 10 個檔案，
        //      LiteGraph 不會自動縮小節點，多出來的空間會全部分給可伸縮的多行文字框
        //      （fileConfigs 與 result_dialog），導致這兩個欄位被拉得非常長。
        // 做法：
        //   1. 以 widget.options.getMinHeight / getMaxHeight 設定文字框高度範圍：
        //      下限依內容行數決定（至少 3 行），上限固定 10 行（超出內容以捲軸瀏覽）。
        //      這兩個函式由前端的 DOM widget 排版邏輯讀取，不是自訂 widget.computeSize。
        //   2. 再呼叫一次 node.computeSize() 取得剛好容納所有 widget 的高度，並縮放節點。
        const MIN_TEXT_ROWS = 3;
        const MAX_TEXT_ROWS = 10;
        const _fitTextWidgetHeights = (node) => {
            if (!node.widgets) return;
            for (const name of ["fileConfigs", "result_dialog"]) {
                const w = node.widgets.find(x => x.name === name);
                if (!w || !w.options) continue;

                // 每行像素高度：優先取 textarea 的 line-height，"normal" 時以字級 × 1.3 估算
                const el = w.element || w.inputEl;
                const cs = el ? getComputedStyle(el) : null;
                const lineH = (cs && (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3)) || 13;
                const rowsToPx = (rows) => Math.ceil(rows * lineH + 12); // +12 為 padding 與邊界

                // 依目前內容行數決定高度，限制在 3 ~ 10 行
                const lines = String(w.value ?? "").split("\n").length;
                const rows = Math.min(MAX_TEXT_ROWS, Math.max(MIN_TEXT_ROWS, lines));
                w.options.getMinHeight = () => rowsToPx(rows);
                w.options.getMaxHeight = () => rowsToPx(MAX_TEXT_ROWS);
            }

            // 一次性縮放節點高度（寬度維持不變）
            node.setSize([node.size[0], node.computeSize()[1]]);
            node.setDirtyCanvas(true, true);
        };

        // ── onNodeCreated：建立 JS 動態 widget ──────────────────────────────────
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreated) onNodeCreated.apply(this, arguments);

            // 初始化音檔設定快取（用於在 JS 端存儲各檔案的勾選狀態）
            this.audioConfigs = {};
            // 音檔清單列表預設為顯示；_audioButtons 為完整按鈕清單（隱藏時按鈕不在節點上，靠它還原）
            this._audioListHidden = false;
            this._audioButtons = [];

            // 標記 Python 定義的基礎 widget，防止被 rebuildAudioButtons 誤刪
            if (this.widgets) {
                for (const w of this.widgets) {
                    w._is_base_widget = true;
                }
            }

            // 建立唯讀結果預覽欄（顯示已勾選音檔清單，執行後由 onExecuted 更新）
            // 不設 computeSize，完全交給 ComfyUI 原生高度系統（防止自動增高迴圈）
            if (ComfyWidgets && ComfyWidgets["STRING"]) {
                if (!this.widgets.find(w => w.name === "result_dialog")) {
                    const res = ComfyWidgets["STRING"](this, "result_dialog",
                        ["STRING", { multiline: true }], app).widget;
                    res.label = "已選音檔 (Selected Files)";
                    res.value = "";
                    res.serialize = false;
                    res._is_base_widget = true;
                    if (res.inputEl) {
                        res.inputEl.readOnly = true;
                        res.inputEl.style.opacity = "0.7";
                    }
                }
            }

            // 建立 Refresh 按鈕：呼叫 API 重新整理音檔清單
            if (!this.widgets.find(w => w.name === "refresh_btn")) {
                const rfBtn = this.addWidget("button", "🔄 Refresh Files (重新整理音檔清單)", null, async () => {
                    // 先從 fileConfigs widget 讀回最新 JSON，確保勾選狀態不因 refresh 而遺失
                    const cfw = this.widgets.find(w => w.name === "fileConfigs");
                    if (cfw?.value) {
                        try { this.audioConfigs = JSON.parse(cfw.value); } catch (e) { }
                    }

                    const dir = (this.widgets.find(w => w.name === "directory")?.value || "").trim();
                    const fmt = this.widgets.find(w => w.name === "inputFormatSelector")?.value || "ALL";
                    const kw = (this.widgets.find(w => w.name === "filterKeyword")?.value || "").trim();
                    const nkw = (this.widgets.find(w => w.name === "negativeKeyword")?.value || "").trim();

                    try {
                        const resp = await api.fetchApi(
                            `/flower-tools/list-audio-files` +
                            `?directory=${encodeURIComponent(dir)}` +
                            `&format=${encodeURIComponent(fmt)}` +
                            `&keyword=${encodeURIComponent(kw)}` +
                            `&negativeKeyword=${encodeURIComponent(nkw)}`
                        );
                        if (!resp.ok) {
                            window.alert(`目錄不存在或無法存取：\n${dir}`);
                            return;
                        }
                        const data = await resp.json();
                        rebuildAudioButtons(this, data.files || []);
                        // 清單重建完成後，重新調整文字框（最高 10 行）與節點整體高度
                        _fitTextWidgetHeights(this);
                    } catch (e) {
                        console.error("[FlowerAudioMerge] Refresh 失敗：", e);
                    }
                });
                rfBtn.label = rfBtn.name;   // 畫面顯示的文字（沒有 label 時按鈕會直接顯示 name）
                rfBtn.name = "refresh_btn";
                rfBtn.serialize = false;
                rfBtn._is_base_widget = true;
            }

            // 建立全選 / 全不選 / 反選 / 顯示（隱藏）清單 四連按鈕
            // 使用 widgets.push() 直接推入自訂物件，完全掌控 draw 與 mouse 行為
            if (!this.widgets.find(w => w.name === "select_buttons")) {
                // 四顆按鈕「最近一次實際畫出來」的每顆寬度（含左右各 2px 間隙）。
                // draw() 每次畫完就更新，mouse() 用它判斷點到哪一顆——畫的和點的永遠是同一份幾何。
                //
                // 為什麼不能在 mouse() 裡用 node.size[0] 重新算：前端傳給 draw() 的 width 與節點寬度
                // 並不保證相同（見下方 draw() 的說明）。兩邊寬度不同時，節點越寬，偵測區就越偏離畫出來的按鈕。
                // draw() 與 mouse() 的座標系也一定一致：一般模式是以節點左上角為原點，
                // Vue 節點模式是以該 widget 的畫布元素左上角為原點，兩種模式 draw 與 mouse 用的都是同一個原點。
                const btnGeo = { segW: 0 };
                this.widgets.push({
                    name: "select_buttons",
                    type: "custom_triselect",   // 自訂 type，避免 LiteGraph 標準 button 渲染覆蓋
                    serialize: false,
                    value: null,
                    _is_base_widget: true,
                    computeSize: () => [220, 40],

                    // 繪製四個並排按鈕（全選 / 全不選 / 反選 / 顯示或隱藏清單）
                    // 第四個按鈕的文字依目前狀態顯示「點下去會發生的事」：清單顯示中 → 「隱藏清單」，已隱藏 → 「顯示清單」
                    draw(ctx, node, width, y, height) {
                        // 前端呼叫 draw() 時傳入的 width 是 `widget.width || 節點寬度`，
                        // 而且前端判斷「點到哪個 widget」時也用同一個值（點擊必須落在 widget.width 範圍內才會進到 mouse）。
                        // widget.width 只有「Vue 節點模式」的元件會寫入（每次重繪都設成該畫布元素的寬度）。
                        // 曾經開過 Vue 節點模式、又切回一般模式時，這個舊值會殘留在 widget 上，
                        // 結果：按鈕寬度卡在舊值、不再跟著節點變寬，節點右側也點不到按鈕。
                        // 所以在一般（litegraph 畫布）模式下，發現殘留的舊值就清掉，改用節點目前的寬度。
                        // （Vue 節點模式的 ctx 是該 widget 自己的畫布，不是主畫布，不能清，否則會被每次重繪蓋回去。）
                        if (this.width && ctx.canvas === app.canvas?.canvas) {
                            this.width = undefined;
                            width = node.renderingSize?.[0] ?? node.size[0];
                        }
                        const listHidden = !!node._audioListHidden;
                        const labels = ["全選", "全不選", "反選", listHidden ? "顯示清單" : "隱藏清單"];
                        const segW = Math.floor((width - 40) / 4);
                        btnGeo.segW = segW;   // 記下這次實際畫出來的幾何，給 mouse() 用
                        ctx.save();
                        for (let i = 0; i < 4; i++) {
                            const bx = 20 + i * segW + 2;
                            const bw = segW - 4;
                            // 按鈕背景（中灰，在深色主題下清晰可見）；清單隱藏中時第四顆改用藍色提示目前狀態
                            ctx.fillStyle = (i === 3 && listHidden) ? "#2f6f9f" : "#555";
                            ctx.fillRect(bx, y + 3, bw, 33);
                            // 按鈕外框
                            ctx.strokeStyle = "#999";
                            ctx.lineWidth = 1;
                            ctx.strokeRect(bx, y + 3, bw, 33);
                            // 按鈕文字（白色，高對比）
                            ctx.fillStyle = "#fff";
                            ctx.font = "bold 14px Arial";
                            ctx.textAlign = "center";
                            ctx.textBaseline = "middle";
                            ctx.fillText(labels[i], bx + bw / 2, y + 20);
                        }
                        ctx.restore();
                    },

                    // 滑鼠點擊處理：依 x 座標判斷點擊的是哪一段
                    mouse(event, pos, node) {
                        // 在 pointerdown 或 mousedown 時立即回應
                        if (event.type !== "pointerdown" && event.type !== "mousedown") return false;
                        if (!node.audioConfigs) return false;

                        // 用 draw() 最近一次實際畫出來的幾何判斷（見 btnGeo 的說明），不用 node.size[0]。
                        // 還沒畫過（理論上點得到就一定畫過）才退回用節點寬度估算。
                        const segW = btnGeo.segW > 0 ? btnGeo.segW : Math.floor((node.size[0] - 40) / 4);
                        if (!(segW > 0)) return false;
                        const totalW = segW * 4;
                        const relX = pos[0] - 20;
                        if (relX < 0 || relX >= totalW) return false;
                        const seg = Math.floor(relX / segW);

                        // 第四顆：顯示 / 隱藏清單列表（只切換介面，不動任何勾選狀態）
                        if (seg === 3) {
                            _setAudioListHidden(node, !node._audioListHidden);
                            return true;
                        }

                        if (seg === 0) {
                            for (const k in node.audioConfigs) node.audioConfigs[k].enabled = true;
                        } else if (seg === 1) {
                            for (const k in node.audioConfigs) node.audioConfigs[k].enabled = false;
                        } else if (seg === 2) {
                            for (const k in node.audioConfigs) {
                                node.audioConfigs[k].enabled = !node.audioConfigs[k].enabled;
                            }
                        } else {
                            return false;
                        }

                        const cfw = node.widgets.find(w => w.name === "fileConfigs");
                        if (cfw) cfw.value = JSON.stringify(node.audioConfigs, null, 2);
                        _syncResultDialog(node);
                        node.setDirtyCanvas(true);
                        return true;
                    }
                });
            }

            // 建立 torchaudio 安裝按鈕（首次使用若環境未安裝可一鍵處理）
            if (!this.widgets.find(w => w.name === "install_torchaudio_btn")) {
                const ibtn = this.addWidget("button", "⚙️ 安裝 torchaudio (Install torchaudio)", null, async () => {
                    try {
                        const checkResp = await api.fetchApi("/flower-tools/check-torchaudio");
                        const checkData = await checkResp.json();
                        if (checkData.installed) {
                            window.alert(`✅ torchaudio 已安裝（v${checkData.version}）\ntorchaudio is already installed.`);
                            return;
                        }
                        const confirmed = window.confirm(
                            "⚠️ 未偵測到 torchaudio，是否立即安裝？\n\n" +
                            "torchaudio not found. Install now?\n" +
                            "安裝期間請查看 ComfyUI 後台輸出視窗以確認進度。"
                        );
                        if (!confirmed) return;
                        const resp = await api.fetchApi("/flower-tools/install-torchaudio", { method: "POST" });
                        const data = await resp.json();
                        if (data.success) {
                            window.alert("✅ 安裝成功！請重新啟動 ComfyUI。\nInstall successful! Please restart ComfyUI.");
                        } else {
                            window.alert("❌ 安裝失敗，請查看 ComfyUI 後台輸出視窗。\n\n" + data.log.slice(0, 600));
                        }
                    } catch (e) {
                        window.alert("Error: " + e);
                    }
                });
                ibtn.label = ibtn.name;   // 畫面顯示的文字（沒有 label 時按鈕會直接顯示 name）
                ibtn.name = "install_torchaudio_btn";
                ibtn.serialize = false;
                ibtn._is_base_widget = true;
            }

            // 設定初始節點尺寸
            this.size = [600, 400];
        };

        // ── onConfigure：從已儲存工作流程還原音檔按鈕與勾選狀態 ─────────────────
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (config) {
            if (onConfigure) onConfigure.apply(this, arguments);
            // 還原「清單列表是否隱藏」（存在 node.properties；舊工作流程沒有這個欄位 → 預設顯示）。
            // 必須在重建按鈕之前設定，重建時才知道要不要把按鈕放上節點
            this._audioListHidden = !!this.properties?.[LIST_HIDDEN_PROP];
            const cfw = this.widgets.find(w => w.name === "fileConfigs");
            if (cfw?.value) {
                try {
                    this.audioConfigs = JSON.parse(cfw.value);
                    // 以 audioConfigs 的 key 作為檔案清單，重建按鈕並還原勾選狀態
                    rebuildAudioButtons(this, Object.keys(this.audioConfigs));
                } catch (e) {
                    console.warn("[FlowerAudioMerge] 無法解析 fileConfigs：", e);
                }
            }
        };

        // ── onExecuted：執行後更新 result_dialog 顯示實際合併的音檔清單 ─────────
        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            if (onExecuted) onExecuted.apply(this, arguments);
            if (message.text) {
                const res = this.widgets.find(w => w.name === "result_dialog");
                if (res) {
                    res.value = message.text[0];
                    if (res.inputEl) res.inputEl.value = res.value;
                }
            }
            this.setDirtyCanvas(true);
        };
    };

    // ── 🌸 Flower Cut Silence：裁切結果試聽播放器 ───────────────────────────────
    // 後端執行後會把裁切結果存成暫存 WAV，並在 ui 中回傳 flower_audio_preview，
    // 這裡用 <audio controls> 搭配 ComfyUI 的 /view 端點播放（做法與 IndexTTS2 Save Audio 相同）。
    const setupCutSilence = (nodeType, nodeName) => {
        if (nodeType.__flower_cs_setup_done) return;
        nodeType.__flower_cs_setup_done = true;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreated) onNodeCreated.apply(this, arguments);

            // 建立播放器 DOM widget（不序列化，不寫入工作流程 JSON）
            if (!this.widgets.find(w => w.name === "result_player")) {
                const audioEl = document.createElement("audio");
                audioEl.controls = true;
                audioEl.style.width = "100%";

                // 播放器控制列高度固定約 54px，限制 min/max 避免被節點多餘高度拉伸
                const pw = this.addDOMWidget("result_player", "flower_audio_player", audioEl, {
                    serialize: false,
                    getMinHeight: () => 54,
                    getMaxHeight: () => 54,
                });
                pw.serialize = false;
                this._flowerAudioEl = audioEl;
            }

            // 初始大小：寬度加大以容納播放器，高度取剛好容納所有 widget 的值（僅此一次）
            this.size = [360, this.computeSize()[1]];
        };

        // 執行完成：把後端回傳的暫存檔指到播放器（不自動播放，由使用者按播放）
        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            if (onExecuted) onExecuted.apply(this, arguments);
            const clip = message?.flower_audio_preview?.[0];
            const el = this._flowerAudioEl;
            if (clip && el) {
                const params = new URLSearchParams({
                    filename: clip.filename,
                    subfolder: clip.subfolder || "",
                    type: clip.type || "temp",
                });
                // rand 參數避免瀏覽器快取到舊的試聽檔
                const rand = app.getRandParam ? app.getRandParam() : `&rand=${Math.random()}`;
                el.src = api.apiURL(`/view?${params.toString()}${rand}`);
                el.load();
            }
            this.setDirtyCanvas(true);
        };

        // 刪除節點時停止播放：被移出 DOM 的 <audio> 仍會繼續出聲，必須主動暫停
        const onRemoved = nodeType.prototype.onRemoved;
        nodeType.prototype.onRemoved = function () {
            const el = this._flowerAudioEl;
            if (el) {
                el.pause();
                el.removeAttribute("src");
                el.load();
            }
            if (onRemoved) onRemoved.apply(this, arguments);
        };
    };

    const setupSplitSentences = (nodeType, nodeName) => {
        if (nodeType.__flower_split_setup_done) return;
        nodeType.__flower_split_setup_done = true;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreated) onNodeCreated.apply(this, arguments);

            // text 為 Python 原生 widget，不干預其高度。
            // result_dialog 為唯讀預覽，不設 computeSize，完全交給 ComfyUI 原生系統管理。
            if (ComfyWidgets && ComfyWidgets["STRING"]) {
                if (!this.widgets.find(w => w.name === "result_dialog")) {
                    const res = ComfyWidgets["STRING"](this, "result_dialog", ["STRING", { multiline: true }], app).widget;
                    res.label = "Output Preview (輸出預覽)";
                    res.value = "";
                    res.serialize = false;
                    if (res.inputEl) {
                        res.inputEl.readOnly = true;
                        res.inputEl.style.opacity = "0.7";
                    }
                    // ⚠️ 不設 computeSize，不攔截 onResize——完全交給 ComfyUI 原生系統管理
                    this.resultWidget = res;
                }
            }

            this.size = [400, 250];
        };

        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            if (onExecuted) onExecuted.apply(this, arguments);
            if (message.text) {
                const res = this.widgets.find(w => w.name === "result_dialog");
                if (res) {
                    res.value = message.text[0];
                    if (res.inputEl) res.inputEl.value = res.value;
                    this.setDirtyCanvas(true);
                }
            }
        };
    };

    // ── 🌸Flower Int From Lines：自動顯示多行文字的總行數 ─────────────────────
    // 行數的算法與後端 _parse_int_lines 一致：空白行不算，所以這個數字就是 seed 可以選到的行數
    // （seed 從 0 開始，有效範圍是 0 ~ 行數-1，等於行數時繞回第一行）。
    // 分行符號的集合比照 Python 的 str.splitlines()。
    const countTextLines = (text) =>
        String(text ?? "")
            .split(/\r\n|[\r\n\v\f\u001c-\u001e\u0085\u2028\u2029]/)
            .filter(line => line.trim() !== "").length;

    const setupIntFromLines = (nodeType, nodeName) => {
        if (nodeType.__flower_ifl_setup_done) return;
        nodeType.__flower_ifl_setup_done = true;

        const COUNT_WIDGET = "line_count";

        const setLineCount = (node, count) => {
            const countWidget = node.widgets?.find(w => w.name === COUNT_WIDGET);
            if (!countWidget || countWidget.value === count) return;
            countWidget.value = count;
            node.setDirtyCanvas(true, true);
            // Vue 節點模式下，自繪 widget 畫在自己的畫布上，值變了不會自動重畫，要呼叫前端提供的 triggerDraw
            countWidget.triggerDraw?.();
        };

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreated) onNodeCreated.apply(this, arguments);

            const node = this;
            const textWidget = this.widgets?.find(w => w.name === "text");
            if (!textWidget) return;

            if (!this.widgets.find(w => w.name === COUNT_WIDGET)) {
                // 唯讀的整數欄位（自己繪製）。
                // 為什麼不用內建的數字欄位加 disabled：前端在停用狀態下只畫名稱、不畫數值，看不到行數。
                // 這個欄位沒有 mouse() 處理，使用者無法點擊、拖曳或輸入。
                // serialize = false：不存進工作流程（載入時由文字內容重新計算）；
                // 放在最後面，不會讓工作流程的其他欄位錯位
                this.widgets.push({
                    name: COUNT_WIDGET,
                    type: "custom_flower_readonly",
                    value: 0,
                    serialize: false,
                    computeSize: () => [220, 24],
                    draw(ctx, node, width, y) {
                        // 一般模式下清掉「開過 Vue 節點模式後殘留的舊 widget.width」（原因同 Audio Merge 的四連按鈕）
                        if (this.width && ctx.canvas === app.canvas?.canvas) {
                            this.width = undefined;
                            width = node.renderingSize?.[0] ?? node.size[0];
                        }
                        const margin = 15, h = 20;   // 左右留白與高度比照內建欄位
                        ctx.save();
                        ctx.beginPath();
                        ctx.roundRect(margin, y, width - margin * 2, h, h / 2);
                        ctx.fillStyle = "#1b1b1b";
                        ctx.fill();
                        ctx.strokeStyle = "#555";
                        ctx.lineWidth = 1;
                        ctx.stroke();
                        ctx.font = "12px Arial";
                        ctx.textBaseline = "middle";
                        ctx.textAlign = "left";
                        ctx.fillStyle = "#999";
                        ctx.fillText("總行數 (Line Count)", margin * 2, y + h / 2 + 1);
                        ctx.textAlign = "right";
                        ctx.fillStyle = "#fff";
                        ctx.fillText(String(this.value), width - margin * 2, y + h / 2 + 1);
                        ctx.restore();
                    },
                });
                // widgets.push 不會自動調整節點大小：一次性把節點加高到放得下（只增不減，不覆寫 computeSize / onResize）
                const needSize = this.computeSize();
                this.setSize([Math.max(this.size[0], needSize[0]), Math.max(this.size[1], needSize[1])]);
            }

            // 文字內容一有變更就重新計算。兩條路徑都接上：
            //  1) widget.callback：前端更新 widget 值時呼叫
            //  2) 文字框的 input 事件：打字、貼上、剪下、拖放文字的當下
            const originalCallback = textWidget.callback;
            textWidget.callback = function (value) {
                const result = originalCallback?.apply(this, arguments);
                setLineCount(node, countTextLines(value));
                return result;
            };
            textWidget.inputEl?.addEventListener("input", () => {
                setLineCount(node, countTextLines(textWidget.inputEl.value));
            });

            setLineCount(node, countTextLines(textWidget.value));
        };

        // 載入工作流程、貼上節點、復原（Ctrl+Z）時：儲存的文字已套用完畢，重新計算一次
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            if (onConfigure) onConfigure.apply(this, arguments);
            const textWidget = this.widgets?.find(w => w.name === "text");
            if (textWidget) setLineCount(this, countTextLines(textWidget.value));
        };

        // text 的接線被拔掉時，節點改回使用自己文字框的內容，計數也要跟著重算
        // （否則會停在接線時最後一次執行回傳的行數）
        const onConnectionsChange = nodeType.prototype.onConnectionsChange;
        nodeType.prototype.onConnectionsChange = function (type, index, isConnected) {
            if (onConnectionsChange) onConnectionsChange.apply(this, arguments);
            if (!isConnected && type === LiteGraph.INPUT && this.inputs?.[index]?.name === "text") {
                const textWidget = this.widgets?.find(w => w.name === "text");
                if (textWidget) setLineCount(this, countTextLines(textWidget.value));
            }
        };

        // 執行後以後端實際讀到的行數為準。text 由其他節點接線傳入時，
        // 前端看不到接進來的內容，只能靠這裡更新
        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            if (onExecuted) onExecuted.apply(this, arguments);
            if (message?.line_count) setLineCount(this, message.line_count[0]);
        };
    };

    // ── 各節點「❓ 說明 (Help)」彈窗的文字（純文字；反斜線要寫成 \\）───────────────
    // 欄位增減或行為改變時，記得同步更新這裡。
    const NODE_HELP = {
        [TARGET_KEY]: {
            title: "🌸Flower Multiline Prompt Selector 使用說明",
            text: `■ 這個節點在做什麼
從資料夾裡的文字檔（.txt / .md）挑選提示詞（prompt），組合成一段文字輸出。
常用來做「萬用字元（wildcards）」：人物、服裝、背景各放一個檔案，每次自動搭配出不同的提示詞。

■ 文字檔怎麼寫
- 一行就是一個「單位」（一個可被抽中的選項），空白行忽略。
- 要讓多行算成同一個單位：某一行以 { 開頭，到某一行以 } 結尾（} 後面可再加逗號），
  中間全部算一個單位；最外層的 { } 不會輸出。
- /* 這裡是註解 */ 是否從輸出中刪除，由 remove_comments 決定。
  跨行的註解請寫在 { } 區塊裡面；單獨一行的註解也會被當成一個單位（抽中時輸出是空的）。
- 檔案請用 UTF-8 編碼；副檔名要用小寫（.txt、.md）。

■ 基本使用步驟
1. 在 directory 填入資料夾路徑（留空＝節點資料夾內的 wildcards 資料夾）。
2. 按「Refresh Files」：下方會列出按鈕，一個檔案一個。
3. 點檔案按鈕，選擇啟用方式（Disable / Random / Ordered，或直接點某一行指定它）。
   新出現的檔案一律是 OFF；全部都是 OFF 時輸出是空的。
4. 執行工作流程。seed 的「生成後控制」設為 increment，每次就換下一組。

■ 欄位說明
[directory]
  絕對路徑直接使用；相對路徑以節點資料夾內的 wildcards 為起點。
[filter_keyword]
  只列出檔名含有關鍵字的檔案。| 表示「或」，& 表示「且」，
  例如 A&B|C ＝（A 且 B）或 C。不分大小寫。
[negativeKeyword]
  排除檔名含有關鍵字的檔案，寫法同上。
[exclude_ascii_only]
  打開後排除「檔名全是英文、數字、半形符號」的檔案。預設關閉。
[seed]
  決定取哪一個單位。seed 和設定相同，結果就相同。
[control after generate]
  每次執行後 seed 要不要改變：fixed / increment / decrement / randomize。
[continuous_processing]
  同一個結果連續用幾次。實際索引＝seed ÷ continuous_processing（取整數），
  例如填 4，seed 0～3 的結果相同。
[output_mode]
  組合模式 Combination：每個啟用的檔案各取一個單位，用「, 」串起來（順序同按鈕由上到下）。
  循序模式 Sequential：把所有啟用檔案的單位排成一個大清單，每次取一個。
  依序輸出整個文字檔 Whole File：每次輸出一個啟用檔案的完整內容
    （只分啟用與 OFF，Random / Ordered / 指定行沒有差別）。
[remove_comments]
  開（預設）：輸出時刪除 /* */ 註解。節點上的預覽框仍顯示原文。
[file_configs]
  節點自動記錄各檔案的啟用狀態（JSON），一般不用改。手動改過後要按 Refresh 才會反映到按鈕上。

■ 按鈕
Refresh Files：重新讀取資料夾，更新清單與單位數量，並預覽目前設定的輸出。
全部 OFF / 全部 Random / 全部 Ordered：一次設定所有檔案。
檔案按鈕：左邊是目前狀態，右邊 [數字] 是單位數量。點擊開啟選擇視窗，搜尋框可過濾內容。
  OFF      不使用這個檔案
  RANDOM   依 seed 隨機抽一個
  ORDERED  依 seed 由上到下依序取
  PICKED   固定使用你點選的那一個單位

■ 輸出
Final Selection：唯讀預覽（保留註解原文）。
text（輸出接點）：實際送出的文字。`,
        },

        FlowerStringComparison: {
            title: "🌸Flower 字串比對 使用說明",
            text: `■ 這個節點在做什麼
在「字串A」裡尋找「字串B」出現的位置。常用來判斷檔名或提示詞裡有沒有某個關鍵字。

■ 欄位說明
[字串A] 被搜尋的文字（可以很長、多行）。
[字串B] 要找的文字。請不要留空（空白時回報的結果沒有意義）。
[比對模式]
  從前面開始比對：由開頭往後找。
  從後面開始比對：由結尾往前找。
[比對次數] 要找第幾個出現的地方。1＝第一個（從後面比對時就是最後一個）。
[區分大小寫] 開（預設）：Cat 和 cat 不同；關：視為相同。

■ 輸出
位置（INT）：字串B 開頭在字串A 中的位置。第 1 個字元是 0，
  不論從哪一邊找，位置都是從開頭起算。找不到是 -1。
是否有找到（BOOLEAN）：true / false。

■ 範例（字串A＝banana，字串B＝na）
從前面、第 1 次 → 2
從前面、第 2 次 → 4
從後面、第 1 次 → 4
從前面、第 3 次 → -1（只出現 2 次）

■ 注意
- 換行也算一個字元。
- 內容重疊時兩個方向的算法不同：在 aaaa 裡找 aa，
  從前面比對可找到位置 0、1、2 三次；從後面比對只找到 2、0 兩次。
- 本節點沒有預覽框，請把輸出接到可顯示數值的節點查看。`,
        },

        FlowerTCSCConverter: {
            title: "🌸Flower TCSC Converter 使用說明",
            text: `■ 這個節點在做什麼
把中文在「繁體（台灣用語）」和「簡體」之間轉換（使用 OpenCC）。
不只轉換字形，常用詞彙也會一起轉，例如 軟體 ↔ 软件、滑鼠 ↔ 鼠标。

■ 第一次使用
需要 OpenCC 套件。按「自動偵測並安裝 OPENCC」：
  已安裝 → 顯示安裝位置。
  未安裝 → 詢問是否安裝，確認後自動下載安裝（需要網路，進度看 ComfyUI 後台視窗）。
安裝完成後請重新啟動 ComfyUI。

■ 欄位說明
[text_input] 要轉換的文字（也可以由其他節點接線傳入）。
[conversion_mode]
  Traditional (TW) -> Simplified：台灣繁體轉簡體（預設）。
  Simplified -> Traditional (TW)：簡體轉台灣繁體。

■ 輸出
Conversion Result：執行後顯示轉換結果（唯讀）。
text_output（輸出接點）：轉換後的文字。
OpenCC 未安裝時，輸出會是錯誤訊息 Error: opencc missing。`,
        },

        FlowerRemoveCommentedText: {
            title: "🌸Flower Remove Commented Text 使用說明",
            text: `■ 這個節點在做什麼
把文字裡的註解刪掉後輸出。可以在提示詞裡寫備註，送給 AI 之前自動移除。

■ 欄位說明
[text] 要處理的原文（多行）。
[starting_line_comment] 單行註解的開頭符號，預設 //。從這個符號起到該行結尾全部刪除。
[enclosed_comment_start] 區塊註解的開始符號，預設 /*。
[enclosed_comment_end] 區塊註解的結束符號，預設 */。
  開始到結束之間（可跨行）連同符號一起刪除。

某一欄留空＝不使用那一種註解（區塊註解的開始、結束缺一個就不處理）。

■ 範例
原文：
  一隻貓 // 這是備註
  /* 這段
  不要 */在草地上
輸出：
  一隻貓
  在草地上

■ 注意
- 單行註解符號出現在一行的任何位置都會生效，所以網址 http://abc 會被切成 http:。
  文字裡有網址時，請把 starting_line_comment 改成別的符號或清空。
- 只有開始符號、沒有結束符號時，從開始符號到全文結尾都會被刪除。
- 區塊註解不能巢狀（註解裡面再包註解）。
- 刪除後留下的空白和空白行不會自動清除。

■ 輸出
text（輸出接點）：刪除註解後的文字。`,
        },

        FlowerSplitSentences: {
            title: "🌸Flower Split Sentences 使用說明",
            text: `■ 這個節點在做什麼
在指定的標點符號後面換行，把一整段文字拆成一句一行。常用在語音合成（TTS）或字幕的前置處理。

■ 欄位說明
[text] 要分割的原文。
[split_symbols] 要在哪些符號「後面」換行。每一個字元各自算一個符號，直接連著寫。
  預設：,.?!;:，。？！；：

■ 處理規則
1. 在每個分割符號後面換行（符號留在前一行）。
2. 原本就有的換行照樣保留。
3. 每一行前後的空白去掉，空白行刪除。

■ 範例
原文：今天天氣很好，我們去公園。你要來嗎？
輸出：
  今天天氣很好，
  我們去公園。
  你要來嗎？

■ 輸出
Output Preview (輸出預覽)：執行後顯示結果。
split_text（輸出接點）：分割後的文字。

■ 注意
- 預設含有半形的 . 和 :，所以 3.14 會拆成「3.」「14」，12:30 會拆成「12:」「30」。
  文字裡有小數、時間或網址時，請把這兩個符號從 split_symbols 拿掉。
- 連續的符號（例如 ！！）會讓第二個符號單獨成一行。
- 句尾的下引號會被分到下一行（例如「好。」會變成兩行：「好。 和 」）。`,
        },

        FlowerAudioMerge: {
            title: "🌸Flower Audio Merge 使用說明",
            text: `■ 這個節點在做什麼
把資料夾裡的多個音檔（WAV / MP3 / FLAC）接成一段音訊。
常用來把 AI 語音逐段產生的檔案合併成整章。

■ 基本使用步驟
1. 在 directory 填入音檔資料夾的完整路徑。
2. 按「🔄 Refresh Files」列出音檔。
3. 勾選要合併的檔案（ON），或改用「強制自動」模式讓節點自動挑選。
4. 把 audio 接到 Save Audio 類節點後執行（本節點只合併，不會自己存檔）。

■ 欄位說明
[directory] 音檔資料夾的絕對路徑。
[filterKeyword] 只列出檔名含關鍵字的音檔。| 表示「或」，& 表示「且」，
  例如 台灣&人物|日本。不分大小寫。
[negativeKeyword] 排除檔名含關鍵字的音檔，寫法同上。
[inputFormatSelector] 只列出某種格式：ALL / WAV / MP3 / FLAC。
[appendOutputName] 加在 fileName 輸出後面的文字，預設 _Merge。
[fileConfigs] 節點自動記錄勾選狀態（JSON），一般不用改。
[autoOutputMode]
  無強制自動輸出：合併你勾選（ON）的音檔。
  強制自動依章節分段輸出：依檔名中的「第X章」分組，seed 決定輸出哪一章。
    檔名沒有「第X章」的音檔（例如前言）歸成一組排在最後。
  強制自動依檔案數量分段輸出：每 autoSegmentCount 個檔案一批，seed 決定輸出哪一批。
  兩種強制模式都不看 ON/OFF，直接使用資料夾裡符合格式與關鍵字的全部音檔。
[seed] 強制模式的章節／批次編號，從 0 開始；超過總數會繞回第一個。
[control after generate] 設為 increment，每次執行就自動換下一章／下一批。
[autoSegmentCount] 每批幾個檔案（只在「依檔案數量」模式使用），預設 4。
[remove_long_silence] 開（預設）：合併前先刪掉每個音檔裡過長的靜音（常見於 AI 語音的瑕疵）。
[threshold_db] 音量低於此值視為靜音（0 dB 是最大音量），預設 -20。
  小聲的語音被剪掉時，把數值調低（例如 -35）。
[min_silence_sec] 靜音至少持續幾秒才剪，預設 2.0。
[keep_sec] 剪掉靜音時，前後各保留幾秒（靜音在開頭或結尾時只保留靠語音那一側），預設 0.3。

■ 按鈕
🔄 Refresh Files：重新讀取清單（已勾選的狀態會保留）。
全選 / 全不選 / 反選：一次改變所有勾選。
隱藏清單 / 顯示清單：只收起或展開檔案按鈕，不影響勾選。
⚙️ 安裝 torchaudio：環境缺少 torchaudio 時使用，裝完要重新啟動 ComfyUI。
檔案按鈕：點一下切換 ON / OFF。

■ 合併規則
- 依檔名的字母順序合併，編號請補零（001、002…010），否則 10 會排在 2 前面。
- 統一轉成 48000 Hz。全部是單聲道就輸出單聲道；只要有一個雙聲道就輸出雙聲道。

■ 輸出
audio：合併後的音訊。
count：成功合併的檔案數。
length：總長度（秒）。
fileName：第一個音檔的檔名（不含副檔名）＋ appendOutputName；
  依章節模式會在中間加上 -第X章。
已選音檔框：顯示勾選的檔案；執行後顯示實際合併的檔案。`,
        },

        FlowerCutSilence: {
            title: "🌸Flower Cut Silence 使用說明",
            text: `■ 這個節點在做什麼
找出音訊中持續太久的靜音並剪掉，讓語音更緊湊（類似 Audacity 的「截斷靜音」）。

■ 基本使用步驟
1. 把音訊接到 audio 輸入（例如 Load Audio 節點）。
2. 執行工作流程。
3. 在節點上的播放器按播放，試聽結果；不滿意就調整參數再執行。
4. 要存檔請把 audio 輸出接到 Save Audio 類節點（播放器用的是暫存檔）。

■ 欄位說明
[audio] 要處理的音訊。
[threshold_db] 臨界值：音量低於此值視為靜音。0 dB 是最大音量，
  數字越小代表要越安靜才算靜音。預設 -20。
[min_silence_sec] 靜音至少持續幾秒才剪，預設 2.0 秒。
[keep_sec] 剪掉靜音時前後各保留幾秒，讓停頓保持自然，預設 0.3 秒。

■ 範例
用預設值時，兩句話中間有 5 秒靜音：保留前 0.3 秒和後 0.3 秒，剪掉中間 4.4 秒。
靜音在音訊最開頭或最結尾時，只保留靠語音那一側的 0.3 秒。

■ 調整建議
小聲的語音被剪掉 → 把 threshold_db 調低（例如 -35）。
該剪的停頓沒被剪（有底噪）→ 把 threshold_db 調高（例如 -15）。
停頓較短、沒達到秒數 → 把 min_silence_sec 調小。

■ 輸出
audio：裁切後的音訊。

■ 注意
- 整段都低於臨界值時，為避免輸出空音訊，會原樣輸出。
- 一次輸入多段音訊（batch）時，播放器只播第一段。`,
        },

        FlowerIntFromLines: {
            title: "🌸Flower Int From Lines 使用說明",
            text: `■ 這個節點在做什麼
在文字框裡列出多個整數（一行一個），每次依 seed 取出其中一個，輸出成 INT。
常用來依序切換尺寸、步數等數值。

■ 欄位說明
[text] 一行一個整數；行尾的逗號可有可無（半形或全形）；可以是負數；空白行忽略。
  任何一行不是整數（例如 abc、3.5、一行放兩個數字）會顯示錯誤並指出第幾行。
[seed] 要取第幾個，從 0 開始（0＝第一個）；超過行數會繞回第一個。
[control after generate] 設為 increment，每次執行就自動換下一個。
[continuous_processing] 同一個數字連續用幾次。
  實際索引＝seed ÷ continuous_processing（取整數）。
總行數 (Line Count)：唯讀，目前有幾個有效行。text 由其他節點接線傳入時，執行後才更新。

■ 範例
text：
  100,
  200,
  300
continuous_processing＝2 時：seed 0、1 → 100；2、3 → 200；4、5 → 300；6 → 100。

■ 輸出
int：取出的整數。`,
        },

        FlowerFileNameCombination: {
            title: "🌸Flower File Name Combination 使用說明",
            text: `■ 這個節點在做什麼
用資料夾名稱、檔名、後綴字和日期時間，組出存檔用的路徑與檔名，
再接到存檔節點的 filename_prefix 之類的欄位。

■ 欄位說明
[MainFolderName] 主資料夾，可用 / 分成多層。
[SubFolderName] 子資料夾。
[same_as_subfolder] 開（預設）：檔名直接使用 SubFolderName，FileName 欄位鎖定。
[FileName] 檔名（same_as_subfolder 關閉時才使用）。
[Suffix] 後綴字，例如 Take2。
[DATE_format] 日期格式，預設 %Y-%m-%d → 2026-12-14
[TIME_format] 時間格式，預設 %H-%M-%S → 15-30-05
[DATETIME_format] 日期時間格式，預設 %Y%m%d-%H%M%S → 20261214-153005
  格式代碼：%Y 年、%m 月、%d 日、%H 時、%M 分、%S 秒。
[FullNameFormat] 組成 FullNameOut 的樣板。
[PathNameFormat] 組成 PathNameOut 的樣板。
[FileNameFormat] 組成 FileNameOut 的樣板。

■ 樣板可用的標籤（大小寫要完全一樣）
%MainFolderName  主資料夾
%SubFolderName   子資料夾
%FileName        檔名
%Suffix          後綴字
%DATE            日期
%TIME            時間
%DATETIME        日期時間

■ 輸出範例（其他欄位用預設值）
FullNameOut：
  WildcardsTest/Z-Image-Turbo/2026-12-14-ArtStyle_Test/ArtStyle_Test-20261214-153005-Take2
PathNameOut：
  WildcardsTest/Z-Image-Turbo/2026-12-14-ArtStyle_Test/
FileNameOut：
  ArtStyle_Test-20261214-153005-Take2

■ 注意
- 輸出中的反斜線 \\ 會統一換成 /。
- 名稱欄位輸入 : * ? " < > | 會自動刪除；
  SubFolderName、FileName、Suffix 連 / 和 \\ 也會刪除。
- 要指定磁碟機（例如 D:/），請直接寫在 FullNameFormat / PathNameFormat 的開頭。
- FileNameOut 一律不含資料夾分隔符號。
- 每次執行都會重新取得目前時間。`,
        },

        FlowerLoadImages: {
            title: "🌸Flower Load Images 使用說明",
            text: `■ 這個節點在做什麼
指定一個圖片資料夾，依檔名排序編號，每次執行輸出清單中的一張圖片。
常用來讓工作流程逐張處理整個資料夾的圖片。

■ 基本使用步驟
1. 在 directory 填入圖片資料夾的絕對路徑。
2. 清單與節點最下方的預覽圖會自動載入。
3. seed 填要取用的編號。要逐張處理，把「生成後控制」設為 increment。

■ 欄位說明
[directory] 圖片資料夾的絕對路徑（例：D:/圖片/素材），不含子資料夾。
[file_type] 檔案格式（副檔名不分大小寫）。
  all（預設）：jpg、jpeg、png、webp。
  jpg：jpg 與 jpeg。　png：只有 png。　webp：只有 webp。
[sort_mode] 排序方式。
  字母排序：依檔名字母排列（不分大小寫）。
  自然排序：數字依大小排列，例如 img2 會排在 img10 之前。
[seed] 要取第幾張，從 1 開始（1＝清單第一張）；超過總數會從頭循環。
[control after generate] 每次執行後 seed 怎麼變：
  fixed 固定、increment 加 1、decrement 減 1、randomize 隨機。
[continuous_processing] 同一張圖片連續處理幾次，預設 1。
  設為 k 時：seed 1~k 取第 1 張、k+1~2k 取第 2 張，依此類推。
圖片清單 (File List)：唯讀，每行「編號：檔名」。執行後超過 60 項時只列出目前項目附近，
  完整清單請按 Refresh。
預覽圖（節點最下方）：顯示 seed 目前指到的圖片。改 directory、seed 等欄位會自動更新；
  資料夾裡的檔案有增減或被覆蓋時，按 Refresh。
  「生成後控制」設為 increment 時，按下執行後 seed 會先跳到下一號，預覽圖也顯示下一張。
  欄位由其他節點接線輸入時，執行後才顯示。

■ 輸出
image：圖片（依照片的 EXIF 方向轉正；透明度不輸出，動畫只取第一格）。
index：這張圖片在清單中的編號（從 1 開始）。
file_name：檔名（含副檔名）。
width / height：圖片的寬度與高度（像素）。

■ 注意
- 資料夾不存在或沒有符合格式的圖片時，執行會停在這個節點並顯示錯誤。
- seed 是依清單位置取圖：資料夾增減檔案後，同一個編號可能對到不同圖片。`,
        },

        FlowerLoadTextFromFolder: {
            title: "🌸Flower Load Text From Folder 使用說明",
            text: LTFF_HELP_TEXT,
        },
    };

    app.registerExtension({
        name: "Flower.MultilinePromptSelector.V31",
        async beforeRegisterNodeDef(nodeType, nodeData, app) {
            if (nodeData.name === TARGET_KEY) {
                setupNode(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerKeywordReplacer") {
                setupKeywordReplacer(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerStringComparison") {
                setupStringComparison(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerTCSCConverter") {
                setupTCSCConverter(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerSplitSentences") {
                setupSplitSentences(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerLoadTextFromFolder") {
                setupLoadTextFromFolder(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerLoadImages") {
                setupLoadImages(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerAudioMerge") {
                setupAudioMerge(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerCutSilence") {
                setupCutSilence(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerIntFromLines") {
                setupIntFromLines(nodeType, nodeData.name);
            } else if (nodeData.name === "FlowerFileNameCombination") {
                // 修改原型以設定預設寬度
                const onNodeCreated = nodeType.prototype.onNodeCreated;
                nodeType.prototype.onNodeCreated = function () {
                    const r = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
                    this.size[0] = 600;
                    return r;
                };
            }

            // 說明按鈕要在上面各節點的設定之後才加，按鈕才會排在該節點所有欄位的最後面
            const help = NODE_HELP[nodeData.name];
            if (help) addHelpButton(nodeType, help);

            // 預覽圖要排在說明按鈕之後（節點最底部）
            if (nodeData.name === "FlowerLoadImages") addImagePreview(nodeType);
        },
        nodeCreated(node, app) {
            if (node.comfyClass === "FlowerFileNameCombination") {
                const illegalCharsAll = /[\\/:*?"<>|]/g;
                const illegalCharsPath = /[:*?"<>|]/g;

                const setupWidget = (name, regex) => {
                    const w = node.widgets.find(x => x.name === name);
                    if (!w) return null;

                    // 覆蓋 callback 進行過濾
                    const oldCallback = w.callback;
                    w.callback = function (v) {
                        const cleaned = typeof v === "string" ? v.replace(regex, "") : v;
                        if (v !== cleaned) {
                            w.value = cleaned;
                            if (w.inputEl) w.inputEl.value = cleaned;
                        }
                        return oldCallback ? oldCallback.apply(this, [w.value]) : undefined;
                    };
                    return w;
                };

                const mainFolderName = setupWidget("MainFolderName", illegalCharsPath);
                const subFolderName = setupWidget("SubFolderName", illegalCharsAll);
                const fileName = setupWidget("FileName", illegalCharsAll);
                const suffix = setupWidget("Suffix", illegalCharsAll);
                const sameAsSub = node.widgets.find(w => w.name === "same_as_subfolder");
                const noteWidget = node.widgets.find(w => w.name === "note");

                // 1. 定義節點整體的「最小尺寸限制」
                // 這是解決「縮小時反應遲鈍/黏住」的關鍵：告訴引擎這節點最少可以縮到多小
                node.computeSize = function () {
                    let minH = 35; // 標題列高度
                    for (const w of this.widgets) {
                        if (w === noteWidget) {
                            minH += 60; // Note 最小只佔 60
                        } else {
                            // 其他元件按標準或自訂高度計算
                            const wh = w.computeSize ? w.computeSize(this.size[0])[1] : 24;
                            minH += wh + 4;
                        }
                    }
                    return [220, minH];
                };

                // 2. 填充邏輯：將 Note 擴展到當前節點所剩的所有空間
                const adjustNoteWidgetHeight = () => {
                    if (!noteWidget) return;
                    let consumedHeight = 30; // 初始偏移
                    for (const w of node.widgets) {
                        if (w === noteWidget) continue;
                        const h = w.computeSize ? w.computeSize(node.size[0])[1] : 24;
                        consumedHeight += h + 4;
                    }

                    // 填滿剩餘高度
                    const footerMargin = 10;
                    const newHeight = Math.max(60, node.size[1] - consumedHeight - footerMargin);

                    if (noteWidget._last_computed_height !== newHeight) {
                        // 更新 computeSize 讓 Note 的 DOM 元素 (textarea) 實際變長
                        noteWidget.computeSize = (w) => [220, newHeight];
                        noteWidget._last_computed_height = newHeight;
                    }
                };

                // 攔截縮放事件
                const oldOnResize = node.onResize;
                node.onResize = function (size) {
                    adjustNoteWidgetHeight();
                    return oldOnResize ? oldOnResize.apply(this, arguments) : undefined;
                };

                // 初始執行一次
                setTimeout(adjustNoteWidgetHeight, 100);

                // 強制執行邏輯
                node.onDrawBackground = function () {
                    if (this.size[0] < 220) this.size[0] = 220;

                    if (sameAsSub && subFolderName && fileName) {
                        const isSame = !!sameAsSub.value;
                        if (isSame) {
                            if (fileName.value !== subFolderName.value) {
                                fileName.value = subFolderName.value;
                            }
                        }

                        // 處理 UI 狀態
                        if (fileName.inputEl) {
                            fileName.inputEl.readOnly = isSame;
                            fileName.inputEl.style.opacity = isSame ? "0.4" : "1.0";
                            fileName.inputEl.style.pointerEvents = isSame ? "none" : "auto";
                        }
                    }

                    // 執行即時過濾 (針對正在輸入的狀況)
                    const filterTargets = [];
                    if (mainFolderName) filterTargets.push({ w: mainFolderName, r: illegalCharsPath });
                    if (subFolderName) filterTargets.push({ w: subFolderName, r: illegalCharsAll });
                    if (fileName) filterTargets.push({ w: fileName, r: illegalCharsAll });
                    if (suffix) filterTargets.push({ w: suffix, r: illegalCharsAll });

                    filterTargets.forEach(item => {
                        if (item.w && item.w.inputEl) {
                            const v = item.w.inputEl.value;
                            const c = v.replace(item.r, "");
                            if (v !== c) {
                                item.w.inputEl.value = c;
                                item.w.value = c;
                            }
                        }
                    });
                };
            }
        }
    });
})();
