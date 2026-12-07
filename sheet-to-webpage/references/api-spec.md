# 选货册托管平台 · 对外暴露 API 接口规范（Skill 接入契约）

本平台采用「**无状态标准 JSON 发布 + 托管图床 + 多模板渲染 + 埋点分析**」架构。所有提供给第三方商家的 Skill（无论运行在 WorkBuddy、扣子 Coze、飞书、还是本地 Agent）均只需对接以下 **6 个核心接口**。

---

## 鉴权说明

- **商家写接口 & 查数据接口**：通过 HTTP 请求头传递订阅发放的专属密钥：
  `Authorization: Bearer <API_TOKEN>`
  *(服务端自动校验 Token 有效性、店铺状态 `active` 及订阅到期日 `expiresAt`，到期自动返回 `HTTP 402`)*
- **公开/前台只读接口**：按 `shopId` 严格隔离；若商家开启访问口令，未通过 `/unlock` 前 `catalog` 接口直接返回 `HTTP 403`，服务端绝不向前端吐出商品与底价。

---

## 一、Skill 调用的核心接口（商户侧）

### 1. 服务连通性检查
- **Endpoint**: `GET /api/health`
- **鉴权**: 无
- **响应**: `{ "ok": true, "time": "2026-12-06T..." }`

### 2. 动态拉取内置展示模板清单（AI 选型入口）
- **Endpoint**: `GET /api/templates`
- **鉴权**: 无
- **用途**: Skill 在引导用户选模板前调用，动态获取所有可用模板 ID、视觉调性、适用行业及是否支持自定义首图。
- **响应示例**:
  ```json
  {
    "templates": [
      {
        "id": "atelier-serif",
        "name": "青山画报风（旗舰首选）",
        "tagline": "观夏 / Kinfolk 静奢展陈...",
        "bestFor": ["潮玩盲盒", "文创买手"],
        "supportsHeroImage": true
      }
    ]
  }
  ```

### 3. 上传商品图 / 主视觉图 / 收款码图
- **Endpoint**: `POST /api/upload-image`
- **鉴权**: `Authorization: Bearer <API_TOKEN>`
- **请求体**:
  ```json
  {
    "filename": "DD-001.webp",
    "contentBase64": "<Base64编码图片字节>"
  }
  ```
- **响应**:
  ```json
  {
    "ok": true,
    "url": "/shops/daydream/images/DD-001_a1b2c3d4e5f6.webp",
    "fullUrl": "http://<公网IP或域名>/shops/daydream/images/DD-001_a1b2c3d4e5f6.webp",
    "bytes": 18420
  }
  ```
- **说明**: 服务端按内容 MD5 去重，单图上限 10MB，建议 Skill 端先压缩为 ≤800px WebP。

### 4. 发布或增量更新选货页（核心部署接口）
- **Endpoint**: `POST /api/publish`
- **鉴权**: `Authorization: Bearer <API_TOKEN>`
- **请求体**: 符合 `references/catalog-schema.json` 的 `{ "site": {...}, "items": [...] }`
- **服务端内置门禁**:
  1. 校验订阅有效期（到期返回 `402 SUBSCRIPTION_EXPIRED`）；
  2. 校验套餐商品数上限（超限返回 `403 ITEM_LIMIT_EXCEEDED`）；
  3. 违禁词安全过滤（命中返回 `422 CONTENT_BLOCKED`）。
- **响应**:
  ```json
  {
    "ok": true,
    "shopId": "daydream",
    "itemCount": 12,
    "templateId": "atelier-serif",
    "storefrontPath": "/s/daydream",
    "storefrontUrl": "http://<公网IP或域名>/s/daydream",
    "updatedAt": "2026-12-06T03:50:00.000Z"
  }
  ```

### 5. 查询店铺埋点与转化分析数据
- **Endpoint**: `GET /api/analytics?days=7`
- **鉴权**: `Authorization: Bearer <API_TOKEN>`
- **响应**:
  ```json
  {
    "shopId": "daydream",
    "windowDays": 7,
    "pv": 186,
    "uv": 74,
    "itemViews": 312,
    "cartAdds": 65,
    "orderCopies": 18,
    "payClicks": 6,
    "shareClicks": 9,
    "topItems": [
      { "itemId": "DD-001", "name": "失重瞌睡熊 哑光搪胶盲盒", "views": 48, "adds": 15 }
    ],
    "sources": { "direct": 120, "xhs": 42, "wechat": 24 },
    "daily": { "2026-12-06": { "pv": 82, "orderCopies": 9 } }
  }
  ```

---

## 二、前台展示页与权限接口（客户浏览侧）

| 接口 | 方法 | 说明 |
| :--- | :--- | :--- |
| `/s/:shopId` | `GET` | 渲染商家专属展示页（支持 `?template=...` 预览、支持 `?utm_source=...` 渠道归因） |
| `/api/shops/:shopId/meta` | `GET` | 获取店铺基础信息、是否到期、是否需要访问口令或 VIP 底价口令（不泄露商品） |
| `/api/shops/:shopId/unlock` | `POST` | 校验访问口令（`mode: "access"`）或 VIP 底价口令（`mode: "vip"`），下发 HttpOnly 签名 Cookie |
| `/api/shops/:shopId/catalog` | `GET` | 获取完整货盘数据（未解锁 VIP 底价时服务端自动剥离 `wholesalePrice`） |
| `/api/shops/:shopId/track` | `POST` | 接收前端 `sendBeacon` 埋点事件（`page_view` / `item_view` / `cart_add` / `order_copy` / `pay_click` / `share_click`） |

---

## 三、平台主理人发码后台接口（订阅管理）

- **鉴权**: `X-Admin-Key: <ADMIN_KEY>`
- `GET /api/admin/merchants` — 查看所有商家、到期时间、商品数与 7 天 PV/转化摘要
- `POST /api/admin/merchants` — 创建新商家并生成专属 `apiToken`（指定 `plan: free|pro` 与 `days: 30|90|365`）
- `PATCH /api/admin/merchants/:shopId` — 续费延期（`extendDays`）、暂停/恢复服务（`status`）、轮换密钥（`rotateToken`）
