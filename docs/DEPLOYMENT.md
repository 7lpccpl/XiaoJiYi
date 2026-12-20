# 小记忆 轻量服务器部署

本文件描述旧的 0.1 本地数据部署流程。0.2.0 已增加私有账号与同步数据库，不能直接照搬旧版上线步骤；上线前请先完成 [0.2.0 账号与同步检查](ACCOUNT-SYNC-0.2.md)。

## 1. 服务器准备

在 Ubuntu 24.04 上安装 Docker 与 Compose：

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo docker version
sudo docker compose version
```

阿里云安全组首次验证只需开放 TCP 22 和 80。完成域名配置后再开放 TCP 443。不要向公网开放 8000 或数据库端口。

## 2. 本机生成并上传部署包

在项目根目录的 PowerShell 中运行：

```powershell
& .\scripts\package-deployment.ps1
scp E:\WORK\Alice\dist\xiaojiyi-deploy.tar.gz root@你的服务器IP:/opt/
```

部署包不会包含 `.git`、依赖缓存、Python 虚拟环境或本地 `.env`。

## 3. 服务器解包与启动

```bash
sudo mkdir -p /opt/alice
sudo tar -xzf /opt/xiaojiyi-deploy.tar.gz -C /opt/alice
cd /opt/alice
sudo cp deploy/production.env.example deploy/.env.production
sudo docker compose --env-file deploy/.env.production -f compose.production.yaml up -d --build
```

第一次构建需要下载 Node、Python 和 Caddy 镜像，在国内网络环境下可能较慢。查看状态与日志：

```bash
sudo docker compose --env-file deploy/.env.production -f compose.production.yaml ps
sudo docker compose --env-file deploy/.env.production -f compose.production.yaml logs --tail=100
curl http://127.0.0.1/api/v1/health
```

随后用浏览器打开 `http://服务器公网IP`。HTTP 仅用于 Mock 模式的首次验证，不要在明文 HTTP 下填写中转站 API 密钥。

## 4. 域名与 HTTPS

完成域名解析与中国内地服务器所需备案后，修改 `deploy/.env.production`：

```dotenv
ALICE_SITE_ADDRESS=alice.example.com
```

确认安全组已开放 TCP 80 和 443，然后重新加载：

```bash
cd /opt/alice
sudo docker compose --env-file deploy/.env.production -f compose.production.yaml up -d
```

Caddy 会自动申请和续期 HTTPS 证书。只有 HTTPS 生效后，才应在设置页填写中转站密钥并验证完整 PWA 能力。

## 5. 更新与停止

上传新部署包并覆盖解包后执行：

```bash
cd /opt/alice
sudo docker compose --env-file deploy/.env.production -f compose.production.yaml up -d --build
```

停止服务但保留 Caddy 数据卷：

```bash
sudo docker compose --env-file deploy/.env.production -f compose.production.yaml down
```
