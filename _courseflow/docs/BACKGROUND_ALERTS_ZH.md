# 关掉网页后怎么收到余位提醒

1. 打开 [CourseFlow](https://wangcb424.github.io/portfolio/courseflow/)，在 **Explore courses** 选择 Banner 已公布的学期（例如 Spring 2027 Semester），输入 CS3100。选好 CRN 后点 **Track this section**。
2. 在 **My watchlist** 点一次 **Enable background alerts**，允许浏览器通知。每台想收到消息的设备都需要设置一次。iPhone / iPad 可以先在 Safari 分享菜单里「添加到主屏幕」，从主屏幕启动后再开启。没有推送能力的浏览器仍然能查询和本机关注。
3. **When seats reach my target**：默认 1。0 → 1 提醒一次，1 → 2 不重复。**Every seat change**：例如 3 → 2、2 → 4 都提醒。新订阅第一次查询只建立服务器基准；本地站内记录也会显示首次已达到目标的班次。
4. **Test display** 仅检查本机能否显示通知，不会验证完整推送链路。点收到的推送会打开 My watchlist。**Pause** 暂停一条，**Remove** 删除一条，**Turn off alerts** 解除设备订阅。离线修改在恢复网络后重试，未同步前旧规则可能仍生效。清除浏览器数据前建议先关掉通知。
5. **Alerts** 显示本机观察到的提醒，不保证包含关闭期间的全部通知。**History** 也仅记录浏览器实际观察到的变化。设备不共享搜索、聊天或本机历史。

## 实际频率

页面可见时每 5 分钟重新检查，恢复在线时也检查关注。学校公开查询最多缓存 60 秒。服务器订阅使用同一公开数据源，按学期和课程合并。有人查询同一课程时也能触发比对。独立定时任务每小时触发一次，按到期顺序每轮最多 4 个不同课程组；同一组每次最多处理 40 个最久没更新的订阅，每轮最多尝试投递 8 条通知。多个批次、学校限流、网络和设备省电会延长间隔。短暂出现又消失的空位可能看不到。最近一次服务器检查指批次执行时间，不是每一门课的采样时间。不是秒级监控。

只有成功获取的记录可更新计数。无效响应、超时、部分结果不能证明某班消失。先前见过的班连续两次在相隔至少一分钟的完整结果中缺席时才发核对提醒；恢复后也会提醒。系统不选课、不读取学校密码、不保证注册资格。

## 代码怎么读

- 从 frontend/src/App.tsx 的 search、track、checkNow 开始。freeApi.ts 只把课程和学期发往课程源，freeStore.ts 保存本机状态和 JSON 备份。
- frontend/src/assistant/filters.ts 与 engine.ts：先验证课程、学期和问题范围，再对同一条上课时间、老师姓氏和新鲜余位筛选。问「2027春季 CS3100 周一下午至少2个空位」或「CS3100 Monday after 1pm with Professor Lee」。设置一个星期条件；按校方当地开课时间筛选。
- frontend/src/BackgroundAlerts.tsx 管理浏览器订阅和随机设备凭证。服务端只保存设备凭证的摘要、推送地址、公钥材料、生效中的课程规则、最后观察值和短期投递队列。重新打开页面会同步有效规则；连续 270 天未续订时清理。关闭后删除该设备及关联规则。凭证和订阅信息不在备份文件里。
- public-query-proxy/service.mjs 是线上路由，worker.mjs 查询学校，monitor.mjs 负责去重、比对、清理与队列，webpush.mjs 使用 VAPID 和加密推送，schema.sql 是 SQLite / D1 迁移。frontend/public/sw.js 显示消息并打开关注页。
- 在 Node 24 下进入 public-query-proxy 运行 npm test。进入 frontend 运行 npm ci、npm run test:assistant-unit、npx playwright install chromium、npm run test:free。进入 assistant-model 执行 node verify.mjs 检查训练可复现性。
- GitHub Actions 构建前端、验证 Java/PostgreSQL、浏览器、公开服务与模型，再部署主分支的页面。学校的数据按查询和后台任务更新，不需要重新发布网页。服务器代码由原有托管项目独立发布；只改 GitHub 镜像不会改变服务端。
