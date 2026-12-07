#!/usr/bin/env python3
"""
通用货盘表清洗、全格式图片处理（DISPIMG单元格嵌图 + Excel浮动图 + 网络防盗链图 + 本地/Base64）
与一键部署/埋点查询脚本（供 WorkBuddy / Coze / 通用 Agent Skill 调用）。
"""

import argparse
import base64
import csv
import io
import json
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    import openpyxl
except ImportError:
    openpyxl = None

try:
    from PIL import Image, ImageOps
except ImportError:
    Image = None
    ImageOps = None


HEADER_SYNONYMS: Dict[str, List[str]] = {
    "sku": ["款号", "货号", "sku", "编号", "商品编号", "条码", "型号", "code"],
    "name": ["商品全称", "商品名称", "品名", "名称", "商品标题", "标题", "商品名", "产品名", "货品", "款名", "name", "title"],
    "ip": ["系列ip", "ip系列", "ip", "系列", "品牌", "作品", "作品名", "主题", "风格", "brand", "series"],
    "category": ["品类", "分类", "类目", "大类", "类型", "商品分类", "category", "type"],
    "spec": ["端盒/规格", "规格参数", "规格", "尺码", "颜色", "净含量", "尺寸", "材质", "款式规格", "spec"],
    "marketPrice": ["市场零售价", "市场参考价", "市场价", "参考价", "原价", "零售价", "吊牌价", "专柜价", "market_price"],
    "wholesalePrice": ["拿货底价", "拿货价", "批发价", "供货价", "底价", "代理价", "团购价", "到手价", "价格", "单价", "price"],
    "stock": ["实时库存", "现货库存", "库存", "余量", "可售库存", "可售数", "数量", "stock"],
    "minOrder": ["起拿件数", "起拿规则", "起拿", "起订量", "最小起订", "起批", "min_order", "moq"],
    "isTailLot": ["是否尾货", "尾货整拿", "尾货", "整拿", "清仓", "特价尾单", "tail_lot"],
    "note": ["买手备注", "商家备注", "备注", "说明", "卖点", "发货时间", "note"],
    "image": ["实物图", "商品图", "实物图路径", "商品图路径", "图片", "主图", "图片链接", "image", "img", "photo"],
}


def normalize_header(text: Any) -> str:
    return re.sub(r"\s+", "", str(text or "")).strip().lower()


def parse_number(val: Any) -> Optional[float]:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip()
    if not s:
        return None
    m = re.search(r"(\d+(?:\.\d+)?)", s.replace(",", ""))
    return float(m.group(1)) if m else None


def parse_int(val: Any, default: int = 0) -> int:
    n = parse_number(val)
    return int(round(n)) if n is not None else default


def parse_bool(val: Any) -> bool:
    s = str(val or "").strip().lower()
    return s in {"是", "true", "1", "yes", "y", "尾货", "整拿", "清仓"}


def detect_header_row(rows: List[List[Any]]) -> int:
    """自动跳过腾讯文档常见的合并大标题、公告行与空行，定位真实表头行。"""
    best_idx = 0
    best_score = -1
    all_keys = {k for syns in HEADER_SYNONYMS.values() for k in syns}
    for idx, row in enumerate(rows[:8]):
        non_empty = [normalize_header(c) for c in row if str(c or "").strip()]
        if len(non_empty) < 2:
            continue
        hits = sum(1 for cell in non_empty if any(k in cell for k in all_keys))
        score = hits * 10 + len(non_empty)
        if score > best_score:
            best_score = score
            best_idx = idx
    return best_idx


def build_column_map(headers: List[str], custom_mapping: Dict[str, str]) -> Tuple[Dict[str, int], List[int]]:
    col_map: Dict[str, int] = {}
    norm_headers = [normalize_header(h) for h in headers]

    for field, col_name in custom_mapping.items():
        target = normalize_header(col_name)
        for idx, h in enumerate(norm_headers):
            if h == target or target in h:
                col_map[field] = idx
                break

    for field, synonyms in HEADER_SYNONYMS.items():
        if field in col_map:
            continue
        for syn in synonyms:
            found = None
            for idx, h in enumerate(norm_headers):
                if idx in col_map.values():
                    continue
                if h == syn or syn in h:
                    found = idx
                    break
            if found is not None:
                col_map[field] = found
                break

    mapped_indices = set(col_map.values())
    extra_indices = [i for i, h in enumerate(headers) if i not in mapped_indices and str(h or "").strip()]
    return col_map, extra_indices


def extract_dispimg_map(xlsx_path: Path) -> Dict[str, bytes]:
    """解析 WPS / 腾讯文档特有的 =DISPIMG("ID_xxx", 1) 单元格内嵌图片。"""
    result: Dict[str, bytes] = {}
    try:
        with zipfile.ZipFile(xlsx_path, "r") as zf:
            names = set(zf.namelist())
            if "xl/cellimages.xml" not in names or "xl/_rels/cellimages.xml.rels" not in names:
                return result
            rels_xml = ET.fromstring(zf.read("xl/_rels/cellimages.xml.rels"))
            rid_to_target: Dict[str, str] = {}
            for rel in rels_xml:
                rid = rel.attrib.get("Id", "")
                target = rel.attrib.get("Target", "")
                if rid and target:
                    target_norm = target.lstrip("/")
                    if not target_norm.startswith("xl/"):
                        target_norm = "xl/" + target_norm
                    rid_to_target[rid] = target_norm

            ci_xml = ET.fromstring(zf.read("xl/cellimages.xml"))
            for elem in ci_xml.iter():
                if elem.tag.endswith("cellImage"):
                    img_id = ""
                    embed_rid = ""
                    for sub in elem.iter():
                        if sub.tag.endswith("cNvPr") and sub.attrib.get("name"):
                            img_id = sub.attrib["name"]
                        for k, v in sub.attrib.items():
                            if k.endswith("embed") and v:
                                embed_rid = v
                    if img_id and embed_rid and embed_rid in rid_to_target:
                        media_path = rid_to_target[embed_rid]
                        if media_path in names:
                            result[img_id] = zf.read(media_path)
    except Exception:
        pass
    return result


def extract_xlsx(filepath: Path) -> Tuple[List[str], List[Dict[str, Any]], Dict[int, bytes], Dict[str, bytes]]:
    if openpyxl is None:
        raise RuntimeError("缺少 openpyxl 库，请运行: pip install openpyxl pillow")

    dispimg_map = extract_dispimg_map(filepath)
    wb_val = openpyxl.load_workbook(str(filepath), data_only=True)
    ws_val = wb_val.active
    raw_rows = [list(r) for r in ws_val.iter_rows(values_only=True)]
    if not raw_rows:
        raise ValueError("表格为空，未读取到任何数据")

    # Also inspect formulas in case cells use =DISPIMG("ID_xxx", 1)
    wb_frm = openpyxl.load_workbook(str(filepath), data_only=False)
    ws_frm = wb_frm.active
    formula_rows = [list(r) for r in ws_frm.iter_rows(values_only=True)]

    header_row_idx = detect_header_row(raw_rows)
    headers = [str(c or "").strip() for c in raw_rows[header_row_idx]]

    # 1. Floating DrawingML images anchored by row
    row_images: Dict[int, bytes] = {}
    for img in getattr(ws_val, "_images", []):
        anchor = getattr(img, "anchor", None)
        row_0 = None
        if hasattr(anchor, "_from") and hasattr(anchor._from, "row"):
            row_0 = int(anchor._from.row)
        elif hasattr(anchor, "row"):
            row_0 = int(anchor.row)
        if row_0 is not None and row_0 > header_row_idx:
            data_idx = row_0 - (header_row_idx + 1)
            try:
                row_images[data_idx] = img._data()
            except Exception:
                pass

    records: List[Dict[str, Any]] = []
    for data_idx, row in enumerate(raw_rows[header_row_idx + 1 :]):
        f_row = formula_rows[header_row_idx + 1 + data_idx] if header_row_idx + 1 + data_idx < len(formula_rows) else []
        if not any(str(c or "").strip() for c in row) and not any(str(c or "").strip() for c in f_row):
            continue
        # Detect DISPIMG id on this row
        disp_id = None
        for cell_val in f_row:
            m = re.search(r'DISPIMG\(\s*"([^"]+)"', str(cell_val or ""))
            if m:
                disp_id = m.group(1)
                break
        records.append({"row_index": data_idx, "cells": list(row), "disp_id": disp_id})

    return headers, records, row_images, dispimg_map


def extract_csv(filepath: Path) -> Tuple[List[str], List[Dict[str, Any]], Dict[int, bytes], Dict[str, bytes]]:
    with open(filepath, "r", encoding="utf-8-sig", newline="") as f:
        raw_rows = list(csv.reader(f))
    if not raw_rows:
        raise ValueError("CSV 文件为空")
    header_row_idx = detect_header_row(raw_rows)
    headers = [str(c or "").strip() for c in raw_rows[header_row_idx]]
    records = []
    for data_idx, row in enumerate(raw_rows[header_row_idx + 1 :]):
        if not any(str(c or "").strip() for c in row):
            continue
        records.append({"row_index": data_idx, "cells": list(row), "disp_id": None})
    return headers, records, {}, {}


def download_remote_image(url: str) -> Optional[bytes]:
    try:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
                "Accept": "image/webp,image/apng,image/*,*/*;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = resp.read()
            if len(data) > 100:
                return data
    except Exception:
        return None
    return None


def compress_to_webp(raw_bytes: bytes, max_side: int = 800) -> Tuple[bytes, str]:
    if Image is None:
        return raw_bytes, ".png"
    im = Image.open(io.BytesIO(raw_bytes))
    if ImageOps is not None:
        im = ImageOps.exif_transpose(im)
    if im.mode not in ("RGB", "RGBA"):
        im = im.convert("RGB")
    im.thumbnail((max_side, max_side))
    out = io.BytesIO()
    im.save(out, format="WEBP", quality=82, method=4)
    return out.getvalue(), ".webp"


def http_json(method: str, url: str, payload: Optional[Dict[str, Any]] = None, token: str = "") -> Dict[str, Any]:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"服务器返回 HTTP {e.code}: {err_body}") from e


def upload_single_asset(server_base: str, token: str, src: str, prefix: str, max_side: int = 1400) -> str:
    if not src:
        return ""
    if src.startswith("/"):
        return src
    raw: Optional[bytes] = None
    if src.startswith(("http://", "https://")):
        raw = download_remote_image(src)
        if raw is None:
            return src
    else:
        p = Path(src).expanduser().resolve()
        if not p.exists():
            raise RuntimeError(f"找不到图片文件：{p}")
        raw = p.read_bytes()
    webp_bytes, ext = compress_to_webp(raw, max_side=max_side)
    res = http_json(
        "POST",
        f"{server_base}/api/upload-image",
        {"filename": f"{prefix}{ext}", "contentBase64": base64.b64encode(webp_bytes).decode("ascii")},
        token=token,
    )
    return res.get("url", "")


def main():
    parser = argparse.ArgumentParser(description="通用货盘表清洗、图片转存、模板发布与埋点分析 CLI")
    parser.add_argument("--input", default="", help="输入的 .xlsx 或 .csv 货盘表路径")
    parser.add_argument("--tencent-doc-url", default="", help="腾讯文档在线链接（如无法直拉将给出导出指引）")
    parser.add_argument("--inspect", action="store_true", help="仅探测表头、图片模式与前 3 条样例")
    parser.add_argument("--dry-run", action="store_true", help="完整解析并输出标准 JSON 预览，不上传")
    parser.add_argument("--list-templates", action="store_true", help="从服务器动态拉取可用前端展示模板清单")
    parser.add_argument("--analytics", type=int, default=0, help="查询近 N 天埋点与转化分析数据（需 --server 与 --token）")
    parser.add_argument("--mapping-json", default="{}", help="自定义表头映射 JSON，如 '{\"wholesalePrice\":\"档口底价\"}'")

    parser.add_argument("--server", default="http://110.42.208.167", help="官方托管服务器地址（默认 http://110.42.208.167，可按需覆盖为正式域名）")
    parser.add_argument("--token", default="", help="商家专属 API Token")

    parser.add_argument("--brand-name", default="白日梦局")
    parser.add_argument("--brand-badge", default="")
    parser.add_argument("--subtitle", default="现货选货志")
    parser.add_argument("--eyebrow", default="现货直供 · 满五混批")
    parser.add_argument("--headline", default="冬季潮玩选物")
    parser.add_argument("--hero-image", default="", help="自定义首屏主视觉图片（本地路径或URL）")
    parser.add_argument("--rule-line", default="满 5 件支持混批，不足 5 件的尾货款可直接整拿。")
    parser.add_argument("--pricing-notice-title", default="核价说明")
    parser.add_argument("--pricing-notice", default="页面展示当日参考底价，勾选要货单后发送微信核对最终库存与成交价。")
    parser.add_argument("--pricing-notice-foot", default="上海现货仓 48 小时内发出，售出非质量问题不退换。")
    parser.add_argument(
        "--template",
        default="atelier-serif",
        choices=["atelier-serif", "flagship-noir", "pure-gallery", "soft-lookbook", "classic-wholesale", "obsidian-drop", "editorial-select", "gallery-blindbox"],
    )
    parser.add_argument("--payment-mode", default="wechat-inquiry", choices=["wechat-inquiry", "payment-qr", "external-link"])
    parser.add_argument("--wechat-id", default="")
    parser.add_argument("--payment-url", default="")
    parser.add_argument("--payment-qr", default="", help="商家自有收款码图片（本地路径或URL）")
    parser.add_argument("--access-password", default="")
    parser.add_argument("--access-hint", default="此货盘仅向合作客户开放，请联系微信获取查看口令")
    parser.add_argument("--vip-password", default="")

    args = parser.parse_args()
    server_base = args.server.rstrip("/")

    # Utility mode 1: List templates dynamically from server
    if args.list_templates:
        if not server_base:
            print("请提供 --server 地址", file=sys.stderr)
            sys.exit(1)
        print(json.dumps(http_json("GET", f"{server_base}/api/templates"), ensure_ascii=False, indent=2))
        return

    # Utility mode 2: Query shop analytics
    if args.analytics > 0:
        if not server_base or not args.token:
            print("查询埋点数据需提供 --server 和 --token", file=sys.stderr)
            sys.exit(1)
        print(json.dumps(http_json("GET", f"{server_base}/api/analytics?days={args.analytics}", token=args.token), ensure_ascii=False, indent=2))
        return

    # Handle Tencent Docs online URL notice if no local input provided
    if args.tencent_doc_url and not args.input:
        print(
            json.dumps(
                {
                    "ok": False,
                    "actionRequired": "EXPORT_XLSX_FROM_TENCENT_DOCS",
                    "url": args.tencent_doc_url,
                    "guide": "腾讯文档在线表格通常受登录态与防爬保护，请在腾讯文档右上角点击「菜单 -> 导出为 -> 本地 Excel 表格 (.xlsx)」下载后传入 --input，可完整保留单元格内嵌图片。",
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return

    if not args.input:
        print("错误：请通过 --input 提供货盘表路径（.xlsx 或 .csv）", file=sys.stderr)
        sys.exit(1)

    input_path = Path(args.input).expanduser().resolve()
    if not input_path.exists():
        print(f"错误：找不到输入文件 {input_path}", file=sys.stderr)
        sys.exit(1)

    custom_mapping = json.loads(args.mapping_json or "{}")
    if input_path.suffix.lower() in (".xlsx", ".xlsm"):
        headers, records, row_images, dispimg_map = extract_xlsx(input_path)
    else:
        headers, records, row_images, dispimg_map = extract_csv(input_path)

    col_map, extra_indices = build_column_map(headers, custom_mapping)

    if args.inspect:
        summary = {
            "file": str(input_path),
            "totalRows": len(records),
            "floatingImagesCount": len(row_images),
            "dispimgCellImagesCount": len(dispimg_map),
            "detectedHeaders": headers,
            "mappedFields": {k: headers[v] for k, v in col_map.items()},
            "unmappedExtraColumns": [headers[i] for i in extra_indices],
            "sampleRows": [
                {headers[i]: r["cells"][i] for i in range(min(len(headers), len(r["cells"])))}
                for r in records[:3]
            ],
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return

    uploaded_stats = {"dispimg": 0, "floating": 0, "remote": 0, "local": 0, "base64": 0}
    missing_img_count = 0
    items: List[Dict[str, Any]] = []

    def cell(cells: List[Any], field: str) -> Any:
        idx = col_map.get(field)
        if idx is None or idx >= len(cells):
            return None
        return cells[idx]

    for order_idx, rec in enumerate(records, start=1):
        cells = rec["cells"]
        r_idx = rec["row_index"]
        sku = str(cell(cells, "sku") or f"SKU-{order_idx:04d}").strip()
        name = str(cell(cells, "name") or "").strip()
        if not name:
            continue

        ip = str(cell(cells, "ip") or "精选系列").strip()
        category = str(cell(cells, "category") or "精选现货").strip()
        spec = str(cell(cells, "spec") or "").strip()
        market_price = parse_number(cell(cells, "marketPrice"))
        wholesale_price = parse_number(cell(cells, "wholesalePrice"))
        stock = parse_int(cell(cells, "stock"), default=10)
        min_order_raw = cell(cells, "minOrder")
        is_tail = parse_bool(cell(cells, "isTailLot")) or ("整拿" in str(min_order_raw or ""))
        min_order = stock if is_tail and stock > 0 else max(1, parse_int(min_order_raw, default=1))
        note = str(cell(cells, "note") or "").strip()

        discount_label = ""
        if wholesale_price and market_price and market_price > 0:
            ratio = (wholesale_price / market_price) * 10
            if 0.5 <= ratio <= 9.8:
                discount_label = f"{ratio:.1f}折"

        extra_attrs = {}
        for ei in extra_indices:
            if ei < len(cells) and str(cells[ei] or "").strip():
                extra_attrs[headers[ei]] = str(cells[ei]).strip()

        # Universal image waterfall: DISPIMG > Excel floating > Remote URL > Base64 > Local path
        image_url = ""
        raw_img_bytes: Optional[bytes] = None
        img_source = None
        img_cell_val = str(cell(cells, "image") or "").strip()

        if rec.get("disp_id") and rec["disp_id"] in dispimg_map:
            raw_img_bytes = dispimg_map[rec["disp_id"]]
            img_source = "dispimg"
        elif r_idx in row_images:
            raw_img_bytes = row_images[r_idx]
            img_source = "floating"
        elif img_cell_val.startswith("data:image/"):
            b64 = img_cell_val.split(",", 1)[-1]
            raw_img_bytes = base64.b64decode(b64)
            img_source = "base64"
        elif img_cell_val.startswith(("http://", "https://")):
            if not args.dry_run:
                raw_img_bytes = download_remote_image(img_cell_val)
                img_source = "remote" if raw_img_bytes else None
            if raw_img_bytes is None:
                image_url = img_cell_val
        elif img_cell_val.startswith("/"):
            image_url = img_cell_val
        elif img_cell_val:
            local_img = (input_path.parent / img_cell_val).resolve()
            if local_img.exists():
                raw_img_bytes = local_img.read_bytes()
                img_source = "local"

        if raw_img_bytes is not None and not args.dry_run:
            if not server_base or not args.token:
                raise RuntimeError("上传图片需要提供 --server 和 --token")
            webp_bytes, ext = compress_to_webp(raw_img_bytes, max_side=800)
            upload_res = http_json(
                "POST",
                f"{server_base}/api/upload-image",
                {"filename": f"{sku}{ext}", "contentBase64": base64.b64encode(webp_bytes).decode("ascii")},
                token=args.token,
            )
            image_url = upload_res.get("url", "")
            if img_source:
                uploaded_stats[img_source] += 1
        elif not image_url:
            missing_img_count += 1

        items.append(
            {
                "id": sku,
                "order": order_idx,
                "sku": sku,
                "name": name,
                "ip": ip,
                "category": category,
                "spec": spec,
                "imageUrl": image_url,
                "wholesalePrice": wholesale_price,
                "marketPrice": market_price,
                "discountLabel": discount_label,
                "stock": stock,
                "minOrder": min_order,
                "step": 1 if not is_tail else min_order,
                "isTailLot": is_tail,
                "note": note,
                "extraAttrs": extra_attrs,
            }
        )

    hero_url = ""
    pay_qr_url = ""
    if not args.dry_run and server_base and args.token:
        if args.hero_image:
            hero_url = upload_single_asset(server_base, args.token, args.hero_image, "hero", max_side=1600)
        if args.payment_qr:
            pay_qr_url = upload_single_asset(server_base, args.token, args.payment_qr, "payqr", max_side=600)

    payload = {
        "site": {
            "brandName": args.brand_name,
            "brandBadge": args.brand_badge or args.brand_name[0],
            "subtitle": args.subtitle,
            "eyebrow": args.eyebrow,
            "headline": args.headline,
            "heroImageUrl": hero_url,
            "ruleLine": args.rule_line,
            "pricingNoticeTitle": args.pricing_notice_title,
            "pricingNotice": args.pricing_notice,
            "pricingNoticeFoot": args.pricing_notice_foot,
            "templateId": args.template,
            "paymentMode": args.payment_mode,
            "wechatId": args.wechat_id,
            "paymentUrl": args.payment_url,
            "paymentQrUrl": pay_qr_url,
            "accessPassword": args.access_password,
            "accessHint": args.access_hint,
            "vipPricePassword": args.vip_password,
        },
        "items": items,
    }

    if args.dry_run:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return

    if not server_base or not args.token:
        raise RuntimeError("正式部署需要提供 --server 和 --token")

    publish_res = http_json("POST", f"{server_base}/api/publish", payload, token=args.token)
    result = {
        "ok": True,
        "itemCount": publish_res.get("itemCount"),
        "imagesUploaded": uploaded_stats,
        "missingImageCount": missing_img_count,
        "templateId": publish_res.get("templateId"),
        "storefrontUrl": publish_res.get("storefrontUrl"),
        "utmExamples": {
            "wechat": f"{publish_res.get('storefrontUrl')}?utm_source=wechat",
            "xiaohongshu": f"{publish_res.get('storefrontUrl')}?utm_source=xhs",
        },
        "updatedAt": publish_res.get("updatedAt"),
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
