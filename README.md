# Skills

精选可复用的 AI Agent Skills 仓库，支持 WorkBuddy、扣子（Coze）、Claude Code、OpenClaw 等兼容 `SKILL.md` 规范的智能体平台。

## 技能目录

| Skill 名称 | 目录 | 简介 |
| :--- | :--- | :--- |
| **表格转网页技能（Sheet to Webpage）** | [`sheet-to-webpage/`](./sheet-to-webpage/) | 将在线表格（腾讯文档 / Excel / CSV，含内嵌或外链商品图）按通用规则自动清洗，提供 5 套高定移动端展示模板、内置埋点统计、3 档可选支付路径与口令权限锁，一键部署生成外网可访问的商品展示页。 |

---

## 快速使用（以 `sheet-to-webpage` 为例）

1. **安装到你的 Agent**：将 `sheet-to-webpage/` 目录复制到你的 Agent Skills 目录（或打包上传至 WorkBuddy / Coze 技能商店）。
2. **准备环境依赖**（Python 3.9+）：
   ```bash
   pip install openpyxl pillow
   ```
3. **对话触发示例**：
   > “使用 `sheet-to-webpage` 技能，把这份货盘表转换成青山画报风的选货网页，开启微信核价并部署到我的服务器。”

详细接口规范、清洗规则与前端设计指南见 [`sheet-to-webpage/README.md`](./sheet-to-webpage/README.md)。
