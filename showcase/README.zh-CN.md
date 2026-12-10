# 官方展示画布

[English](README.md) · **简体中文**

本目录统一存放由项目维护者挑选、用于公开演示、文档、公告和视频介绍的示例画布 JSON。这里不是普通用户分享或反馈的存储目录。

## 当前固定展示链接

`manifest.json` 指定了每个示例的文件名、标题与固定 `slug`。当前四张展示画布：

| 原始文件 | 标题 | 展示链接 |
| --- | --- | --- |
| `霸王鹦养殖.json` | 霸王鹦养殖 | <https://onicanvas.com/c/raptor> |
| `5调谐火山.json` | 五调谐火山 | <https://onicanvas.com/c/volcano> |
| `原油裂化.json` | 原油裂化 | <https://onicanvas.com/c/oil> |
| `汉堡星舰.json` | 汉堡星舰 | <https://onicanvas.com/c/burger> |

展示链接（`/c/<slug>`）不自动过期，由维护者更新内容；普通用户的 `/s/` 分享仍保留 180 天。打开任何一种链接都只导入访客的本地副本，不会修改服务器存档。

## 如何放置与更新

1. 在缺氧计算画布中准备好示例，使用「保存」导出完整 JSON 存档。
2. 将导出的 `.json` 文件放到本目录，与本 README 同级。
3. 新增示例建议使用简短、稳定的英文小写文件名（连字符分词），例如 `oxygen-production.json`、`heat-and-power.json`。更新已有展示画布时保持原文件名不变，以便维持固定展示地址。
4. 不要新建空 JSON 或手动修改存档版本号，应始终使用应用实际导出的完整文件。
5. 大版本更新后重新打开这些画布，确认能够正常加载且求解正确，再导出当前版本存档。
6. 本目录中的文件会提交到公开仓库，请勿放入私人信息、密钥或未经允许公开的他人画布。

## 维护者发布流程

放入文件**不会自动上传**。

1. 先在项目根目录运行：
   ```sh
   pnpm exec tsx scripts/prepare-showcases.ts
   ```
   该命令通过应用真实的导入、求解与导出流程迁移旧存档，检查所有示例均有确定结果且节点/连线未丢失，并对导出结果重新导入校验。全部通过后写入 `output/showcase-prepared/`，不改动原始 JSON。待配置的运输方向或未完成的计算会阻止发布。

2. 将经过验证的生成文件传到服务器后运行（以霸王鹦为例）：
   ```sh
   node server/publish-showcase.mjs \
     --dir /var/lib/oni-canvas/feedback/showcases \
     --file /path/to/prepared/raptor.json \
     --slug raptor --title '霸王鹦养殖'
   ```

发布说明：

- 发布目录应与应用的 `SHOWCASE_DATA_DIR` 一致（默认是 `FEEDBACK_DATA_DIR/showcases`）。公开接口仅允许读取，只有具备服务器写权限的维护者可以发布，无需开放额外公网端口。
- 更新时保留 `slug`，链接不会改变。相同内容重复发布不会产生新版本；更改内容或标题时会保留不可变历史快照（`revisions/*.json`），再原子切换 `current.json`。若发布中断留下 `.publish-lock`，应先确认无运行中的发布进程再清理。
- 回退时，从对应 `revisions/*.json` 中取出 `archive` 保存为 JSON，再用相同 `slug` 发布即可。旧快照不会被普通分享的过期清理删除；整个展示目录应与反馈、分享数据一同备份。
- “不自动过期”不等于跨版本永远兼容；后续存档格式变动时仍需重新验证并更新示例。
- 本目录不在 `public/` 下，不会仅因前端构建就成为可直接访问的静态资源。
