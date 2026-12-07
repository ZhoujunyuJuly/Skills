# 表格转网页技能（`sheet-to-webpage`）

将任意格式的在线表格 / Excel / CSV（支持腾讯文档导出、WPS 单元格嵌图、Excel 浮动图与网络外链图）按通用规则自动清洗，并通过官方托管服务器 API 一键发布为高颜值移动端商品展示网页。

> 配套多商家托管服务端源码已独立拆分至单独仓库：[`ZhoujunyuJuly/Servers/sheet-to-webpage-server`](https://github.com/ZhoujunyuJuly/Servers/tree/main/sheet-to-webpage-server)，本仓库仅保留纯客户端 Skill，避免 Agent 误将服务端代码部署到临时容器。

## 目录结构

```text
sheet-to-webpage/
├── SKILL.md                           # Agent Skill 主指令规范（含防绕过硬约束 + 4阶段闭环）
├── README.md                          # 使用说明
├── references/
│   ├── api-spec.md                    # 托管服务端对外暴露的 6 大核心 API 契约
│   ├── catalog-schema.json            # 标准发布 JSON Schema
│   ├── data-cleaning-guide.md         # 跨行业通用清洗规则与 5 种图片源处理规范
│   └── frontend-design-guide.md       # 5 套内置高定模板选型、埋点分析与 3 档合规支付指南
└── scripts/
    └── parse_and_deploy.py            # 表格清洗、图片提取压缩 WebP、一键发布与埋点查询脚本
```

## 命令行快速示例

```bash
# 1. 探测表头与图片格式
python3 scripts/parse_and_deploy.py --input catalog.xlsx --inspect

# 2. 动态查看官方服务器支持的展示模板
python3 scripts/parse_and_deploy.py --list-templates

# 3. 凭商家 API Token 一键清洗、压缩上传图片并发布网页
python3 scripts/parse_and_deploy.py \
  --input catalog.xlsx \
  --token <商家专属API_TOKEN> \
  --brand-name "我的选货馆" \
  --headline "冬季精选现货" \
  --wechat-id "<客服微信号>" \
  --template atelier-serif \
  --payment-mode wechat-inquiry

# 4. 查询近 7 天 PV/UV 与爆款转化数据
python3 scripts/parse_and_deploy.py --token <商家专属API_TOKEN> --analytics 7
```
