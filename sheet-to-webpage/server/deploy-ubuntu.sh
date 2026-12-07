#!/usr/bin/env bash
set -euo pipefail

# 一键部署到腾讯云 Ubuntu 24.04 轻量应用服务器（纯公网 IP 直接访问 80 端口，不强制域名跳转！）
# 用法（在服务器上执行）：
#   sudo ADMIN_KEY="你自己的强密码" bash /opt/catalog-hub/deploy-ubuntu.sh
# 以后买好域名再把 PORT=80 改回 PORT=3088 并配 Caddyfile 即可无缝升级 HTTPS。

APP_DIR="${APP_DIR:-/opt/catalog-hub}"
PORT="${PORT:-80}"
ADMIN_KEY="${ADMIN_KEY:-change_me_2026}"
PUBLIC_BASE_URL="${PUBLIC_BASE_URL:-}"

echo "[1/3] 检查并安装 Node.js 20+..."
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo "[2/3] 配置 systemd 常驻服务（直接监听 ${PORT} 端口，无域名跳转）..."
sudo tee /etc/systemd/system/catalog-hub.service >/dev/null <<EOF
[Unit]
Description=Catalog Hub Multi-Merchant Storefront Server
After=network.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
Environment=PORT=${PORT}
Environment=HOST=0.0.0.0
Environment=ADMIN_KEY=${ADMIN_KEY}
Environment=PUBLIC_BASE_URL=${PUBLIC_BASE_URL}
ExecStart=/usr/bin/node ${APP_DIR}/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

echo "[3/3] 启动服务并做健康检查..."
sudo systemctl daemon-reload
sudo systemctl enable --now catalog-hub
sleep 1
curl -s "http://127.0.0.1:${PORT}/api/health" && echo ""
PUB_IP=$(curl -s --max-time 3 https://ifconfig.me || hostname -I | awk '{print $1}')
echo "=================================================="
echo "✅ 部署成功！外网直接访问（无需域名）："
echo "   选货页预览：http://${PUB_IP}/s/daydream"
echo "   模板目录API：http://${PUB_IP}/api/templates"
echo "   发码管理台：http://${PUB_IP}/admin"
echo "=================================================="
