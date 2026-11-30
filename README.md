# 微博批量取消关注脚本

脚本文件: `weibo-unfollow-all.js`

## 思路

不模拟鼠标点击, 直接在当前微博页面调用站内接口:

1. `GET /ajax/friendships/friends?page=N&uid=<uid>` 分页读取关注列表
2. `POST /ajax/friendships/destory` 提交 `uid=<uid>` 取消关注
3. 请求自动带上页面登录态和 `XSRF-TOKEN`
4. 默认每个账号间隔 600ms, 失败重试 2 次
5. 结束后查询剩余关注数, 输出成功/失败明细

## 使用方法

1. Chrome 打开自己的微博关注列表页面, 并确认已登录
2. 按 F12 打开 DevTools, 切到 Console
3. 粘贴 `weibo-unfollow-all.js` 的全部内容并回车
4. 查看 `window.__weiboUnfollowResult` 获取结果

如果 Console 提示禁止粘贴, 按提示输入 `allow pasting` 后回车即可.

## 配置

编辑脚本顶部 `CONFIG`:

- `dryRun: true` 只读取列表, 不执行取关
- `delayMs` 每次取关间隔, 默认 600ms
- `maxRetries` 单次请求重试次数
- `maxPages` 最大分页数

运行中可执行 `window.__weiboUnfollowStop = true` 提前停止.

## 已知限制

微博会把部分账号标记为 `异常账号 / 博主自保护策略` 并隐藏.
这些账号只会出现在总数中, 接口不会返回其 uid, 页面显示"暂无内容".
因此脚本无法对这部分账号自动取关, 需要在微博 App 或联系微博客服处理.