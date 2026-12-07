# 表格转网页技能（`sheet-to-webpage`）

将任意格式的在线表格 / Excel / CSV（支持腾讯文档导出、WPS 单元格嵌图、Excel 浮动图与网络外链图）自动清洗并一键发布为高颜值移动端商品展示网页。

## 目录结构

```text
sheet-to-webpage/
├── SKILL.md                           # Agent Skill 主指令规范（YAML Frontmatter + 4阶段闭环）
├── README.md                          # 使用说明
├── references/
│   ├── api-spec.md                    # 托管服务端对外暴露的 6 大核心 API 契约
│   ├── catalog-schema.json            # 标准发布 JSON Schema
│   ├── data-cleaning-guide.md         # 跨行业通用清洗规则与 5 种图片源处理规范
│   └── frontend-design-guide.md       # 5 套内置高定模板选型、埋点分析与 3 档合规支付指南
├── scripts/
│   └── parse_and_deploy.py            # 表格清洗、图片提取压缩 WebP、一键部署与埋点查询脚本
└── server/                            # 配套零依赖 Node.js 多商家托管后端与全套前端模板
    ├── server.js                      # 后端主服务（多租户隔离 / API Token 鉴权 / 埋点统计 / 图床）
    ├── deploy-ubuntu.sh               # Ubuntu 云服务器 80 端口一键 systemd 常驻部署脚本
    ├── Caddyfile.example              # 绑定域名自动免费 HTTPS 配置模板
    └── public/                        # 5 套商品展示模板 + /admin 发码后台 + /dashboard 商家数据看板
```

## 服务端一键部署（Node.js 20+，零第三方依赖）

```bash
# 本地启动测试
node server/server.js

# Ubuntu 服务器一键部署（直接监听 80 端口，开机自启）
sudo ADMIN_KEY="换一个你自己的强密码" bash server/deploy-ubuntu.sh
```

启动后自动提供 3 个入口：
- **商家专属选货页**：`/s/<shopId>`（多商家严格隔离）
- **商家自助数据看板**：`/dashboard`（商家输入自己的 API Token 查看 PV/UV、点击率、加购率、热门商品 Top 10 与 UTM 渠道链接）
- **平台主理人发码台**：`/admin`（管理员凭 `ADMIN_KEY` 创建商家、发放月付/年付 Token、续费延期或暂停）

## 核心能力

- **跨行业通用清洗**：自动跳过合并标题行；支持自定义 `--mapping-json` 兼容任意异构表头；所有未映射附加列自动归入详情页参数表，不改原表、不丢字段。
- **全格式图片通吃**：兼容 WPS/腾讯文档 `=DISPIMG()` 单元格嵌图、Excel 浮动图、网络外链防盗链图下载转存、本地路径与 Base64，统一纠偏压缩为轻量 WebP 上传。
- **5 套去 AI 味内置模板**：`atelier-serif`（青山画报风）、`flagship-noir`（暗夜展厅风）、`pure-gallery`（白墙画廊风）、`soft-lookbook`（奶油买手风）、`classic-wholesale`（高密度批发风），全面适配手机微信浏览。
- **内置埋点与可选支付**：原生埋点追踪 PV/UV、商品点击、加购、要货单复制与 UTM 来源；支持「微信核价 / 商家收款码 / 外部商城链接」3 档合规转化路径，支持整页口令与 VIP 底价锁。

## 命令行快速示例

```bash
# 1. 探测表头与图片格式
python3 scripts/parse_and_deploy.py --input catalog.xlsx --inspect

# 2. 动态查看服务器支持的展示模板
python3 scripts/parse_and_deploy.py --server http://<服务器地址> --list-templates

# 3. 一键清洗、压缩上传图片并发布网页
python3 scripts/parse_and_deploy.py \
  --input catalog.xlsx \
  --server http://<服务器地址> \
  --token <商家专属API_TOKEN> \
  --brand-name "我的选货馆" \
  --headline "冬季精选现货" \
  --wechat-id "<客服微信号>" \
  --template atelier-serif \
  --payment-mode wechat-inquiry

# 4. 查询近 7 天埋点与爆款转化数据
python3 scripts/parse_and_deploy.py \
  --server http://<服务器地址> \
  --token <商家专属API_TOKEN> \
  --analytics 7
```
