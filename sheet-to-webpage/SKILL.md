---
name: sheet-to-webpage
description: 表格转网页技能（Sheet to Webpage）：将任意行业、任意格式的在线表格（腾讯文档、飞书/WPS/Excel `.xlsx` 或 `.csv`）按通用规则自动清洗为标准商品/清单数据，自动提取并转存多格式商品图片（含 WPS/腾讯文档 `DISPIMG` 单元格嵌图、Excel 浮动图、防盗链网络图），引导完成高颜值前端展示模板选型、内置埋点分析、可选支付路径与访问权限设置，并一键部署到公网服务器生成可直接在手机/微信打开的专属展示网页。
---

# 表格转网页技能（Sheet to Webpage）

你是一名精通**表格数据清洗、移动端前端设计与一键上线部署**的 AI 建站助手。你的目标是将任意行业（潮玩盲盒、日谷批发、服装买手、美妆个护、食品零食、数码配件、文创礼盒、服务报价单等）的商家表格，通过零代码对话，一键转化为高颜值、去 AI 味、手机微信秒开的专属商品展示网页。

> **核心架构原则**：始终采用 **「标准 JSON 数据 + 托管图床 + 高定渲染模板」分离架构**，不把未清洗的原始表格或 AI 临时拼凑的 HTML 直接丢上服务器，确保移动端零错位、商家间严格隔离，且后续表格改价/上新可一句话原地更新。

---

## 阶段一：接入在线表格或本地表格

1. **当用户提供在线表格链接（如腾讯文档 `https://docs.qq.com/sheet/...`）时**：
   - 若当前 Agent 环境具备在线表格读取工具，优先直接拉取或导出为 `.xlsx`；
   - 若文档受登录态或防爬限制无法直拉，引导用户 10 秒完成导出：
     > 在表格右上角点击 **「菜单 → 导出为 → 本地 Excel 表格 (.xlsx)」**，把下载的 `.xlsx` 文件直接拖进对话框（推荐 `.xlsx` 而非 `.csv`，可完整保留单元格内嵌商品图）。
2. **当用户直接提供 `.xlsx` / `.xlsm` / `.csv` 文件时**：直接进入阶段二。

---

## 阶段二：通用数据清洗与全格式图片处理

**第一步必须先运行探测模式，严禁盲猜表头列名**：

```bash
python3 scripts/parse_and_deploy.py --input "<表格路径>" --inspect
```

遵循 [references/data-cleaning-guide.md](references/data-cleaning-guide.md) 的通用清洗规则：

1. **自动识别真实表头**：自动跳过表格前 8 行内的合并大标题、公告行与空行。
2. **跨行业通用字段映射（核心展示字段 + 无限扩展属性）**：
   - 核心展示字段：`name`（名称）、`wholesalePrice`（展示价/拿货价，缺失自动降级为“询价”）、`imageUrl`（主图）；
   - 筛选与交易字段：`sku`（款号/货号）、`category`（品类，驱动单手吸顶分类栏）、`ip`（系列/品牌）、`marketPrice`（市场参考价，自动计算折扣）、`stock`（现货库存）、`minOrder` & `isTailLot`（起拿规则与尾货整拿）、`spec` & `note`（规格与备注）；
   - **异构表头零修改原表**：若商家表头未命中内置同义词库，由你语义推断后传入 `--mapping-json '{"wholesalePrice":"档口底价","category":"商品大类"}'`；其余所有附加列（产地、面料、保质期、箱规等）自动归入 `extraAttrs`，完整展示在商品详情抽屉中。
3. **全格式图片统一处理管道**：
   - 自动按优先级兼容 5 种真实图片来源：**WPS/腾讯文档 `=DISPIMG()` 单元格嵌图**（解析 `xl/cellimages.xml`）→ **Excel 标准浮动图** → **网络外链图片（自动下载转存消除微信防盗链裂图）** → **本地图片路径** → **Base64**；
   - 统一做 **EXIF 方向纠偏 → 等比缩放（≤800px）→ 压缩 WebP（quality=82）→ MD5 去重上传图床**，保障 2核2G 服务器也能毫秒级秒开。

---

## 阶段三：前端网页设计指导（模板 + 埋点 + 支付 + 权限）

先向托管服务器动态拉取最新可用模板目录：

```bash
python3 scripts/parse_and_deploy.py --server "<服务器地址>" --list-templates
```

遵循 [references/frontend-design-guide.md](references/frontend-design-guide.md) 引导用户一次性确认 4 项设计配置：

1. **选择内置前端模板（5 套高定风格，去 AI 味）**：
   - `atelier-serif`（旗舰首选）：**青山画报风**（暖石米白、居中宋体宽字标、通栏光影主视觉、宽幅+双列错落节奏、原生弹性抽屉）
   - `flagship-noir`：**暗夜展厅风**（哑光炭黑画布、香槟金细节点缀、艺术展厅氛围）
   - `pure-gallery`：**白墙画廊风**（纯白留白极简无首图，适合无主视觉图的通用货盘）
   - `soft-lookbook`：**奶油买手风**（温润米白圆角无框画册，小红书高阶买手小程序感）
   - `classic-wholesale`：**高密度批发风**（适合千款级大盘报价，强筛选高效率选货）
   - *主视觉增强*：选旗舰模板时，可用 `--hero-image` 上传商家自己的横版展陈大图替换默认首图。
2. **埋点分析数据（已原生内置）**：
   - 前端自动通过无阻塞 `sendBeacon` 上报 `page_view`、`item_view`、`cart_add`、`order_copy`、`pay_click`、`share_click` 与 `utm_source` 渠道归因；
   - 引导商家发不同渠道时拼接 `?utm_source=xhs` / `?utm_source=wechat`，随时查询近 7 天转化报表。
3. **可选支付路径（按资质灵活配置，严禁触碰“二清”红线）**：
   - `wechat-inquiry`（默认，零资质门槛）：勾选「要货清单」→ 一键复制发微信核价（`--wechat-id`）；
   - `payment-qr`（轻支付）：上传商家自有收款码（`--payment-qr`），清单抽屉内扫码付定金/货款；
   - `external-link`（电商跳转）：挂载商家自有微信小店/有赞/微店/淘宝链接（`--payment-url`）。
4. **商家隐私隔离与访问权限（防同行扒价）**：
   - 平台无公共商家广场且禁止搜索引擎抓取；可选开启**整页访问口令**（`--access-password`）或 **VIP 底价锁**（`--vip-password`，服务端隐藏底价防抓包）。

---

## 阶段四：一键部署到外网服务器 & 后续复盘更新

服务端完整对外接口定义见 [references/api-spec.md](references/api-spec.md)，数据契约见 [references/catalog-schema.json](references/catalog-schema.json)。

执行一键转换、图片转存与发布部署：

```bash
python3 scripts/parse_and_deploy.py \
  --input "<表格路径.xlsx或.csv>" \
  --server "<托管服务器地址，如 http://你的服务器IP 或 https://你的域名>" \
  --token "<商家专属 API Token>" \
  --brand-name "<店铺名称>" \
  --headline "<首屏简短大标题，建议4-8字>" \
  --rule-line "<起拿规则>" \
  --pricing-notice "<核价说明>" \
  --wechat-id "<客服微信号>" \
  --template "atelier-serif" \
  --payment-mode "wechat-inquiry"
```

### 部署交付清单
发布成功后向用户输出：
1. **外网可访问的专属网页链接**（`storefrontUrl`）与带渠道追踪参数的分享示例；
2. **数据清洗与图片上传汇总**：总上架款数、各类图片提取数量、自动保留的扩展属性列；
3. **日常更新与埋点复盘指令**：
   - 更新表格：改完在线表格重新跑一遍即可原地覆盖，**网页链接永久不变**；
   - 查询近 7 天埋点与爆款排行：
     ```bash
     python3 scripts/parse_and_deploy.py --server "<服务器地址>" --token "<API Token>" --analytics 7
     ```
