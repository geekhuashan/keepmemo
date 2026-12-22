# Docker 自部署

KeepMemo 使用一个应用容器和一个 PostgreSQL 容器。应用容器会在启动时执行 Prisma migration，再运行兼容性 seed，最后启动 Web、tRPC、文件上传、MCP 和 Agent 接口。

## 首次启动

```bash
cp .env.example .env
```

在 `.env` 中替换 `POSTGRES_PASSWORD` 和 `NEXTAUTH_SECRET`。两个值都应使用随机长字符串。然后构建并启动：

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f keepmemo
```

默认入口是 `http://localhost:1111`。应用健康检查使用 `/health`，数据库健康检查使用 `pg_isready`。

## 数据保存位置

- `keepmemo-data` 保存 `/app/.blinko`，包含上传文件、向量数据和备份文件
- `keepmemo-postgres` 保存 PostgreSQL 数据目录

迁移或备份时先停止写入，再按 Docker volume 的方式备份这两个卷。删除容器不会删除命名卷，使用 `docker compose down -v` 才会删除数据。

## 反向代理

公开部署时将以下变量设置为同一个外部地址：

```dotenv
NEXTAUTH_URL=https://memo.example.com
NEXT_PUBLIC_BASE_URL=https://memo.example.com
TRUST_PROXY=1
```

反向代理需要把请求转发到容器的 1111 端口，并保留 `Host`、`X-Forwarded-Proto` 和 WebSocket 相关请求头。

## 预构建镜像

`docker-compose.prod.yml` 默认使用 `keepmemo:latest`。可以把它替换成你自己的镜像地址：

```bash
KEEPMEMO_IMAGE=registry.example.com/keepmemo:latest docker compose -f docker-compose.prod.yml up -d
```

生产 compose 仍然会创建 PostgreSQL 容器和两个持久化卷，不依赖局域网中的外部数据库地址。
