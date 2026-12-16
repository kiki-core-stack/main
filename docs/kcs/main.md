# KCS 跨 repo 架構

## 範本與依賴鏈

- 範本以各 repo 的 `fetch-and-merge.sh` 逐層 git merge 往下游傳：bun-template → auto-hono → base-backend → management-backend；bun-template → ops-workers-ts；nuxt-template → admin-frontend；ts-package-template → pack；rs-crate-template → pack-rs、ws.io-server。共用的改動改在擁有它的最上層，再逐層合併。
- `repos/*` 以 git commit pin 依賴 pack（TS）與 pack-rs（Rust），由 `update-pack-sha.sh` 改 pin。
- ws.io 事件名稱定義在 pack；pack-rs 的常數由 pack 的 pre-commit 重產，pack-rs 沒 commit 前擋下 pack 的 commit。
- KCS 上游 repo 與 auto-hono 的 `fetch-and-merge.sh` 本機改成抓範本，並設 `skip-worktree`，`git status` 看不到；要改 commit 版或它擋下合併時，先 `git update-index --no-skip-worktree`。
- 文件依擁有者放 `docs/<擁有者>/`，各層只新增自己目錄的檔：範本用範本名、KCS 用 `docs/kcs/`（檔名用 repo 名）、下游用 `docs/<專案名>/`。TODO 只放 main 的 `docs/<擁有者>/todo/`。

## ws.io 驗證

- 使用者連線：ws.io-server 以 management-backend 的 `/api/internal/ws-io/*`（introspection token）驗證 session，並定期重新驗證。
- 工作階段被踢除：management-backend 送事件給 ws.io-server，由它通知該 session 的連線強制登出。
- 後端服務各以自己的 auth key 連到同名 namespace。backend、services-backend 的 namespace 與 key 是留給下游的；KCS 沒有這兩個服務，ws.io-server 啟動時仍要求它們的 key。

## 改 pack／pack-rs

依本流程時 pack／pack-rs 可直接 push。

- 預設：pack commit、push → `update-pack-sha.sh` → `install-all-dependencies.sh` → 下游需要時接著改、驗收後 commit。
- 跨多個 repo，或 pack 要邊驗證邊改：先 `update-pack-sha.sh --local` → `install-all-dependencies.sh` → 改到驗收，再走預設流程。

## 決策

- DB 索引：只建 unique 或正確性需要的索引，其餘上線後依查詢分析再加；審查不把缺索引列為重大問題。每次請求全量計算、無上限 `$lookup` 等資料模型問題照常提出。
