# 上游关系

## 起点

KeepMemo forked from [blinkospace/blinko](https://github.com/blinkospace/blinko).

```text
origin   https://github.com/geekhuashan/keepmemo.git
upstream https://github.com/blinkospace/blinko.git
```

当前默认分支为 `main`。日常开发在 `main` 上进行，后续同步上游前先检查本地产品改动和上游冲突。

## 保留内容

- GPL-3.0 许可证
- 上游版权和来源说明
- 上游技术栈和数据库兼容性
- 现有 API、插件和数据结构的兼容路径

## 产品层改动

KeepMemo 会逐步增加 Agent 操作、语音转录来源、原始资料保留和可撤销编辑。产品层改动要在文档和提交信息中标明，避免把 KeepMemo 的行为误认为上游 Blinko 已经提供的能力。

桌面客户端的更新地址已经切换到 KeepMemo 自己的 GitHub Releases。发布新版本时，需要同步生成 updater manifest 和签名产物。GitHub 入口已经切换到本仓库。
