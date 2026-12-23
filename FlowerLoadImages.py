# -*- coding: utf-8 -*-
"""
🌸Flower Load Images
指定一個資料夾，依檔名排序後，按 seed 編號取出清單中的一張圖片。
"""
import os

import numpy as np
import torch
from PIL import Image, ImageOps

from server import PromptServer
from aiohttp import web

# 排序方式、seed 換算、清單顯示長度限制沿用 Load Text From Folder，兩個節點的行為一致
from .FlowerLoadTextFromFolder import _get_sort_key, _seed_to_index, _build_list_text

# 下拉選單的檔案格式 → 實際比對的副檔名（不分大小寫）
_FILE_TYPES = {
    "all": (".jpg", ".jpeg", ".png", ".webp"),
    "jpg": (".jpg", ".jpeg"),
    "png": (".png",),
    "webp": (".webp",),
}


def _list_images(directory, file_type, sort_mode):
    """
    列出資料夾（不含子資料夾）中符合格式的圖片檔名，已依 sort_mode 排序。
    目錄不存在或沒有任何圖片時丟出錯誤：這個節點一定要輸出影像，沒有圖片就無法繼續執行。
    """
    base_dir = directory.strip()
    if not base_dir or not os.path.isdir(base_dir):
        raise ValueError(f"錯誤：目錄不存在 [{base_dir}]")

    extensions = _FILE_TYPES.get(file_type, _FILE_TYPES["all"])
    files = [f for f in os.listdir(base_dir)
             if f.lower().endswith(extensions) and os.path.isfile(os.path.join(base_dir, f))]
    if not files:
        raise ValueError(f"錯誤：資料夾中沒有 {' / '.join(extensions)} 圖片 [{base_dir}]")

    files.sort(key=_get_sort_key(sort_mode))
    return files


def _image_list_text(files, current, full_ui):
    """
    組出節點下方「圖片清單」框的文字，每行「編號：檔名」，編號從 1 開始（即對應的 seed）。
    full_ui=False（執行節點時）只列出目前項目附近的行，避免大量檔名累積在 ComfyUI 的執行紀錄中；
    Refresh 按鈕則列出完整清單（見 _build_list_text）。
    """
    return _build_list_text(len(files), current, lambda i: f"{i + 1}：{files[i]}", full_ui)


class FlowerLoadImages:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                # 1. 圖片資料夾的絕對路徑
                "directory": ("STRING", {"default": "", "placeholder": "例：D:/圖片/素材"}),
                # 2. 檔案格式（jpg 包含 jpeg）
                "file_type": (list(_FILE_TYPES), {"default": "all"}),
                # 3. 檔名排序方式（與 Load Text From Folder 相同）
                "sort_mode": (["字母排序(Alphabetical)", "自然排序(Natural)"],),
                # 4. seed：清單編號，從 1 開始（1 = 第一張）；介面會自動附上「生成後控制」
                "seed": ("INT", {"default": 1, "min": 1, "max": 0xffffffffffffffff}),
                # 5. 同一張圖片連續處理幾次（專案規範：有 seed 的節點一律提供）
                "continuous_processing": ("INT", {"default": 1, "min": 1, "max": 9999999}),
            },
        }

    RETURN_TYPES = ("IMAGE", "INT", "STRING", "INT", "INT")
    RETURN_NAMES = ("image", "index", "file_name", "width", "height")
    FUNCTION = "load_image"
    CATEGORY = "flower-tools"
    OUTPUT_NODE = True

    @classmethod
    def IS_CHANGED(cls, directory, file_type, sort_mode, seed, continuous_processing=1):
        # ComfyUI 在輸入欄位沒變時會沿用上次的結果。seed 固定時，若資料夾增減了檔案、
        # 或圖片內容被覆蓋，欄位值並沒有變，所以要另外回報檔案清單與目前圖片的狀態
        try:
            files = _list_images(directory, file_type, sort_mode)
            file_name = files[_seed_to_index(seed, continuous_processing) % len(files)]
            stat = os.stat(os.path.join(directory.strip(), file_name))
            return "|".join([*files, file_name, str(stat.st_mtime_ns), str(stat.st_size)])
        except Exception:
            return float("nan")   # 無法判斷時一律重新執行（NaN 不等於任何值）

    def load_image(self, directory, file_type, sort_mode, seed, continuous_processing=1):
        files = _list_images(directory, file_type, sort_mode)
        # 超過清單總數就從頭循環
        file_idx = _seed_to_index(seed, continuous_processing) % len(files)
        file_name = files[file_idx]

        with Image.open(os.path.join(directory.strip(), file_name)) as source:
            # 手機照片常用 EXIF 記錄拍攝方向，先轉正（寬高以轉正後為準）
            img = ImageOps.exif_transpose(source)
            if img.mode.startswith("I"):
                # 16 位元灰階 PNG：直接轉 RGB 會整片變白，要先縮到 8 位元
                img = img.convert("I").point(lambda v: v * (1 / 256)).convert("L")
            img = img.convert("RGB")   # 動畫圖片只取第一格；透明度不輸出

        width, height = img.size
        # ComfyUI 的 IMAGE 格式：[批次, 高, 寬, 3]，數值 0.0 ~ 1.0
        image = torch.from_numpy(np.array(img).astype(np.float32) / 255.0)[None,]

        return {
            # li_preview：這次實際取用的資料夾與檔名。只有 directory / seed 等欄位是由其他節點接線輸入時，
            # 介面才用它來顯示預覽圖（那種情況下，欄位上看到的值並不是實際使用的值）
            "ui": {"file_list": [_image_list_text(files, file_idx, False)],
                   "li_preview": [directory.strip(), file_name]},
            "result": (image, file_idx + 1, file_name, width, height),
        }


# ── API 端點 ──────────────────────────────────────────────────────────────────

@PromptServer.instance.routes.get("/flower-tools/list-images")
async def list_images(request):
    """
    回傳完整的圖片清單文字，以及目前 seed 對應的檔名。
    節點上的欄位一有變動（或按 Refresh 按鈕）就呼叫它，不必執行工作流程就能更新清單與預覽圖。

    Query params：directory、file_type、sort_mode、seed、continuous_processing（與節點欄位相同）
    """
    q = request.rel_url.query
    try:
        files = _list_images(q.get("directory", ""), q.get("file_type", "all"), q.get("sort_mode", ""))
        file_idx = _seed_to_index(int(q.get("seed", "1")),
                                  int(q.get("continuous_processing", "1"))) % len(files)
    except Exception as e:
        return web.json_response({"error": str(e)}, status=400)
    return web.json_response({"file_list": _image_list_text(files, file_idx, True),
                              "file_name": files[file_idx]})


@PromptServer.instance.routes.get("/flower-tools/view-image")
async def view_image(request):
    """
    回傳一張圖片檔，供節點下方的預覽圖顯示。

    只提供「該資料夾清單中的圖片」：file_name 必須是清單裡的檔名之一，
    所以無法用 ../ 之類的寫法讀到資料夾以外、或不是圖片的檔案。
    """
    q = request.rel_url.query
    directory = q.get("directory", "")
    file_name = q.get("file_name", "")
    try:
        if file_name not in _list_images(directory, "all", ""):
            return web.Response(status=404)
    except Exception:
        return web.Response(status=404)
    return web.FileResponse(os.path.join(directory.strip(), file_name))


NODE_CLASS_MAPPINGS = {"FlowerLoadImages": FlowerLoadImages}
NODE_DISPLAY_NAME_MAPPINGS = {"FlowerLoadImages": "🌸Flower Load Images(seed 從 1 開始)"}
