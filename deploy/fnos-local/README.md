# fnOS 本地验证部署

这个目录用于在 fnOS 上运行 KeepMemo 的开发验收实例。部署目录约定为 `/vol1/1000/Docker/keepmemo/`。

```text
/vol1/1000/Docker/keepmemo/
├── docker-compose.yml
├── .env
├── source/      # KeepMemo 源码快照，用于构建镜像
├── data/        # KeepMemo 附件和应用数据
└── postgres/    # PostgreSQL 数据库
```

`.env` 只保留在 fnOS，不提交到 Git。`data/` 和 `postgres/` 是部署数据，备份时需要一起保存。

## 启动

```sh
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 keepmemo
```

fnOS 局域网访问地址是 `http://192.168.1.10:1111`。第一次打开时创建 KeepMemo 账户。

## 更新

更新前先备份 `data/` 和 `postgres/`，然后把新的源码快照同步到 `source/`，再执行：

```sh
docker compose up -d --build
docker compose ps
```

后续迁移到 VPS 时，保留同一份 Compose 配置和环境变量结构，改写公开地址与反向代理设置即可。

## fnOS 本地语音转录

fnOS 验收可以启用 `local-asr` profile，把已有的 whisper.cpp Vulkan 环境接成 KeepMemo 的 OpenAI 兼容语音接口。该 profile 依赖 fnOS 上已有的 `whisper-vulkan:local` 镜像、whisper.cpp 构建目录和模型文件，不会把模型文件提交到仓库。

```sh
docker compose --profile local-asr up -d asr
docker compose ps
```

在 KeepMemo 的 AI 设置中新增一个 `custom` Provider，地址填写 `http://keepmemo-asr-local:9000/v1`，API Key 填一个本地占位值。新增一个启用 `Audio` 能力的模型，并在默认模型中选择它作为 `Voice Model`。转录服务只需要 Voice Model，主聊天模型可以稍后单独配置。
