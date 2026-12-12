# KCS 待辦

各 repo 自己的待辦：[management-backend](management-backend.md)、[admin-frontend](admin-frontend.md)。本頁放跨 repo 或不屬於單一 repo 的項目。

## 以工具取代提示：lint、檢查腳本與驗證證據

方向：每次糾正都變成 lint 規則或檢查，而不是再寫一條記憶或文件；規則的錯誤訊息直接寫原因與改法，在出錯當下就是指示。人審查證據（截圖、錄影、測試結果），不逐行審程式碼。

參考：Lauren Tan〈All Code Is Slop (Except Mine)〉（https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine）、OpenTeams〈Your AI Agent Ignored AGENTS.md. Your Linter Won't Let It.〉（https://openteams.com/lint-rules-for-ai-agents/）。

### 規則放哪一層

每條規則只有一個家，不複製 linter。

| 層 | 位置 | 內容 |
| --- | --- | --- |
| 通用 | `@kikiutils/eslint-config`、`rs-dylint-rules` | 排版、匯入順序、與專案無關的寫法 |
| KCS 共用 | `@kikiutils/eslint-config` 的 kcs preset（Rust 之後比照開一個 dylint library） | 架構邊界與 KCS 慣例，上游與所有下游共用 |
| 專案專屬 | 各專案自己的設定檔 | 例如下游的 UI 用語、`TODO` 格式 |

### 不適合做成 lint 的檢查

取決於意圖的約束先把意圖寫成明確的清單或宣告，再機械地比對；寫不成清單的才留在文件。

- [ ] Rust：Claude Code／Codex 的 Stop hook 跑 clippy（編輯後 hook 目前只涵蓋 ESLint）。
- [ ] 公開匯出清單：有公開入口的套件（pack、`@kikiutils/eslint-config`）維護一份各入口的匯出名稱清單，檢查時與實際匯出比對，不一致即失敗；訊息寫明「加進清單，或移到 `_internals`」。用來擋住只為內部共用而從公開入口多匯出的情況（lint 分不出匯出是否為公開 API，`knip` 也抓不到有被使用的匯出）。
  - 先從 pack 的 `libs/auth` 做起，以模組為單位：`scripts/sync-package-exports.ts` 加一份公開模組清單，清單外的在 `exports` 產生成 `null`（與擋 `_internals` 同一機制），檔案不搬。
  - 目前 pack 以外有用到的：`session`、`realm`、`event`、`access`、`principal`、`rate-limit`、`code`、`password`、`passkey/browser`。其餘（`passkey/server`、`challenge`、`error`、`factor`、`login`、`principal-setting`、`qr-code-login`、`recovery-code`、`secret-encryption`、`totp`、`two-factor`、`verification`）只有 pack 自己的路由與 `libs/auth` 內部使用，下游卻能匯入並繞過路由直接呼叫。
  - 不搬進 `_internals`：它表示只給同目錄使用，而這些模組要被 `hono-backend/` 跨目錄匯入。

### 驗證證據

- [ ] 每次 UI 或流程改動附上截圖或錄影作為審查依據。
- [ ] 把 Playwright 與 API 測試流程做成可重跑的驗證（`main/workspace/api-tests` 為起點）。
- [ ] 形式驗證（TLA+ 等）只考慮並行邏輯（工作階段換發與全部踢除的競態等），優先度最低。

## 刪除被引用的資料

- [ ] 把刪除被引用資料的判斷寫進 KCS 文件，讓上游與下游照同一套做：
  - 會被非同步流程選用、被歷史紀錄引用的（email／sms provider、管理員這類）：不提供刪除，只能停用。紀錄的 ref 永遠有效、改名自動反映，也沒有刪除與使用中的競態；停用後已在執行的 job 仍可能用到它，與停用一樣接受最終生效。不採軟刪除（與停用重複、每個查詢都要過濾）或快照加硬刪（紀錄 schema 與舊資料都要改）。
  - 只被後台設定引用的（admin role 這類）：先 `exists` 再刪；毫秒級競態的後果只是 populate 濾掉失效 id，不處理。
  - 底下掛工作紀錄或歷史資料的上層實體：依需求擋下刪除，或連帶把進行中的工作標成取消。
  - 前端 populate 單一 ref 的畫面都要容許 null（ruakanri endpoint job、strayit cat-house job 的詳情都因此出錯過）。
  - 不抽共用 helper：條件刪除只有幾行。

## 服務商密鑰只寫

- [ ] 見 [provider-secrets.md](provider-secrets.md)。

## Auth

- [ ] 加入 Device Bound Session Credentials（DBSC），降低 cookie 被搬到其他機器後的可用時間。
  - 做法：工作階段拆成長效的綁定紀錄與短效 cookie；瀏覽器以 TPM 內的私鑰簽章才能換新 cookie，pack 需新增註冊與刷新兩個端點。不支援的瀏覽器維持現行行為。
  - 範圍：做在 pack，所有 realm 共用；先開後台類 realm，再開前台。
  - 驗證：需在有 TPM 的 Windows Chrome／Edge 實機測試。
  - 不採用 IP／User-Agent 比對或瀏覽器指紋：都是用戶端可重放的資料，而正常使用者的 IP 會因行動網路、Wi-Fi、VPN 變動，誤判多且擋不住取得 cookie 的人。
- [ ] Argon2 雜湊欄位（`registerMongooseSchemaArgon2HashFieldHandlers`）的寫入保護改為根治。
  - 現況：只有 `save`／`create` 與非 pipeline、非 upsert 的 `updateOne`／`findOneAndUpdate` 能設定欄位並自動雜湊。更新文件與 operator 的欄位對照表須為普通物件。單筆更新仍允許 `$unset` 移除欄位。`insertMany`、`updateMany`、`replaceOne`、`findOneAndReplace`、pipeline 更新與 upsert 一律報錯，不論是否帶該欄位；`bulkWrite` 只放行不碰該欄位的非 pipeline、非 upsert 更新與刪除（strayit 註冊流程的 `UserModel.bulkWrite` 用到）。
  - 原因：在 hook 逐一解析 MongoDB 寫入語法（update operator、聚合運算式、pipeline、bulkWrite）無法完整，補了一批還有下一批，且曾出現同一欄位有的入口雜湊、有的拒絕、有的漏檢。`Model.collection.*`、原生 driver、`$merge`／`$out` 本來就繞過 hook。
  - init 以 `collMod` 為相關 collection 設定 `$jsonSchema`。必填雜湊欄位列入 `required` 以禁止移除，並以 `bsonType: "string"` 與涵蓋完整 Argon2id PHC 編碼（版本、成本參數、salt、摘要）的 `pattern` 驗證寫入結果。validator 能驗證儲存格式，實際雜湊仍由應用程式產生。之後有批次寫入需求時，再放寬對應入口。
  - Strayit 的 `User.password` 與 CEPP 的 `User.emergencyPassword` 允許初始缺值。同步前須保留這些帳號的建立流程，另決定如何保證「設定後不能移除」。單靠最終文件的 `$jsonSchema` 無法區分從未設定與事後移除。
  - 另一選項：hook 不再雜湊，呼叫端自行 `hashPasswordWithArgon2`，hook 與 validator 只檢查格式；可免去重試時重複雜湊、改到呼叫端物件等問題，但下游所有建立與改密碼處都要改。
  - 下游 pack（strayit、cepp、usagi、ruakanri）各有一份 `libs/mongoose.ts`，同步時一併套用；目前下游對這些 model 沒有被鎖入口的用法。

## 錯誤類別原則

- [ ] 寫進 `main/workspace/KCS-RULES.md`。依「誰接、怎麼處理」分，不做萬用 code 類別，也不分成「provider 一種、其他一種」：
  - 使用端走同一條處理路徑、依欄位決定行為：一個類別加欄位。例：`ProviderError`（`outcome`、`retryable`）、`AuthError`（`code`）、strayit `LiveStreamingPlayerError`（`canFallback`、`canRetry`）。
  - 使用端在特定位置各自捕捉、轉成不同結果：一種錯誤一個類別；要多帶資料用子類別。例：`InsufficientBalanceError`、`IdempotencyKeyConflictError`、`AuthRateLimitError`。
  - 不依實體或通道複製類別：呼叫端已知道自己操作的是哪個實體或通道。
  - HTTP 回應層只用 `ApiError`／`FieldValidationApiError`；domain 錯誤由路由轉換，不在 domain 直接丟 `ApiError`（同一錯誤在不同路由要回不同 API 錯誤，例如 strayit 餵食回「毛毛幣不足」）。
  - 位置：`libs/<domain>/errors/<kebab-name>-error.ts`，一檔一類別，類別名與檔名對應；`errors/` 不放 index 彙總，使用端直接引用檔案。

## 帳本工廠

- [ ] 見 [balance-ledger.md](balance-ledger.md)。

## 後端共用

- [ ] ops-workers-ts `modules/send-channel/` 改造後實際啟動驗證：publisher 依最早可領取時間等待與指數退避重排、change stream 非可恢復錯誤後重開、reconciler 收尾停在 Pending 的紀錄（job 遺失重新排入、job 已結束標 Failed）。
- [ ] ops-workers-ts 抽共用定時工作 helper（放 `src/libs/`）：cron 觸發、前一輪未完成就略過、失敗記 log（停止中不記）、停止時停 cron 並等本輪結束。上游 `modules/send-channel/reconciler.ts` 是第一個使用者；下游已有同樣寫法的模組（strayit 的報表、關聯計數對帳、直播預覽圖、直播同步器）同步後改用。只抽這段機制，各模組的工作內容與鎖照舊。
- [ ] Outbox event 傳遞改為 MongoDB Outbox → CDC → Kafka → BullMQ → Worker：CDC／Kafka 取代目前自行掃描、claim 與發布 outbox 的流程，BullMQ 保留工作排隊、執行、重試、延遲與排程。另立架構工作，不阻擋現有功能，不考慮舊資料。

## File／storage 與圖片

- [ ] 縮圖：上傳時不產生多尺寸，交給前端 `@nuxt/image`，可接受的尺寸以 preset 集中管理。自架用 imgproxy（強制簽章，只處理後端簽過的網址）並在前面加快取；站點在 Cloudflare 後面時可用 Cloudflare 轉換，但無法限制尺寸，且免費額度用完後新的轉換回 9422。
- [ ] 未引用檔案清理：從 schema 找出所有 `ref: 'File'` 欄位收集被引用的 id，排除建立不到 N 天的 File（先上傳、後儲存表單），刪除其餘 File 與物件；另以 `S3Client.list()` 找出沒有 File 文件的物件。富文字內容（如 strayit tinymce 插入的 `/files/<hash>.<ext>`）不在 schema ref 內，需解析內容或另存引用。
- [ ] 私有檔案（第一個用例出現時，在 pack 加上傳到私有 bucket 與檔案資訊的子文件 schema）：不進 File 模型、不去重，物件 key 用隨機 id，`{ key, mimeType, size, ... }` 存在擁有它的文件裡、隨該文件刪除。
  - 純內部檔案（如 ECP／CHCP 程式）只由後端或 worker 讀取，沒有讀取路由。
  - 受控存取（私人對話、群組附件、證件）每次讀取都檢查權限，回應的 `content-type` 用存下的 `mimeType`（`z.customFile()` 依內容偵測 type，偵測不到時為空字串）。讀取方式依流量決定：後端串流、gateway `auth_request` 問後端後直接從 bucket 回應（nginx 無法自行簽 S3 請求，需另外處理），或短效簽名網址。
- [ ] 改用 R2 時：站點放在 Cloudflare 後面，以 Worker 綁同網域的 `/files/*` 從 R2 回應，網址不變，gateway 的 `/files/` 設定可移除。

## codegen

- [ ] OpenAPI 改為離線產生，讓後端 schema 一改，前端型別錯誤就在 typecheck 出現，不必先啟動後端：
  - auto-hono 新增 `core/generators/openapi.ts`：載入 bootstrap、setups、middlewares 與 dev 路由 loader，不呼叫 `Bun.serve`，以 `honoApp.request('/docs/openapi.json')` 寫出 `openapi.json`；以開發 env 執行（模組載入時會讀 env，CI 以範例 profile 填假值 render）。錯誤碼清單、權限清單同理。
  - pack `generateOpenApiClient`、`generateApiErrorCodeFile`、`generateManagementPermissionFiles` 改為可讀檔案；`check-all-repos.sh` 與同步的 `check` 階段依序產生 → typecheck。
  - 需確認：載入時就開始連線的模組（例如 pack 的 `connections/redis`，import 時建立、無限重試）不會讓產生器卡住。
  - 另外評估換掉需要 Java 的 typescript-axios：@hey-api/openapi-ts（axios client、`asClass`，但 class 結構與現在的 `XxxApi.use()`／`OpenApiClientBase` 不同）、orval（產生函式，以 mutator 接 axios）；牽動所有前端的 API 呼叫寫法，與離線產生分開做。

## 前端共用

- [ ] nuxt-template PWA 的 prompt 更新模式：`layers/pwa/nuxt.config.ts` 的註解要有更新提示 UI 的 app 把 `registerType` 改成 `'prompt'`，但 `layers/pwa/app/service-worker/sw.ts` 無條件 `skipWaiting()`、也沒處理 `SKIP_WAITING` 訊息，只改設定的話新版本會在使用者按「重新整理」前就自行啟用。strayit 的 `sw.ts` 已有 `SKIP_WAITING` 處理；cepp、strayit 的 `runtime-caching.ts`、`shared/constants/cache.ts` 除 cache 名稱外相同，一併搬進 pwa layer，cache 名稱由 `siteName` 推出。影響所有 nuxt-template 下游，單獨同步。
- [ ] nuxt-template image layer 加 IPX modifier 白名單：照 strayit frontend 的 `layers/image/server/middleware/ipx.ts`，擋掉帶任意參數繞過快取、浪費運算的請求；範本目前沒有這層防護。
- [ ] 遠端 selector 共用元件：KCS 與 strayit 的 admin-frontend 有多個幾乎相同的遠端 selector（各約 55 行，載入、loading、已選資料合併），API、搜尋欄位、label、回傳 ID 或物件由使用端決定。先討論做法再動手：放在 KCS admin-frontend（非 pack），以及下游衍生的 selector 如何乾淨地改用共用元件、處理與上游的差異。

## 下游共用骨架上移

多個下游各自寫了大致相同的部分。先決定做法再動手；每項做完各自同步一次。

- [ ] services-backend 的 main 部署骨架：4 個下游都有（compose stack、`docker-compose.yaml` include、`dev.compose.yaml`、profile 的 port／workers、log 目錄、gateway upstream 與 `/api/services`），專案名換掉後 cepp 與 usagi 的 stack 相同。KCS 沒有 services-backend repo，直接 include 會建置失敗；二選一：KCS main 放預設不 include 的 stack（下游加一行啟用），或由 init 腳本產生。
- [ ] 對外 frontend 與 backend 骨架（strayit、cepp 大多相同）：main 的 stack 與 gateway template，frontend 的 API client 接線（`configure-api-client.ts`、`generate-files.ts`、`nuxt.config.ts` 的 pack 設定等）。先決定 repo 拓撲：開 KCS 層的 frontend repo，或只把 API client 抽進 pack `libs/api-client/`。
- [ ] user realm 基底（cepp、strayit）：`PlatformScope` 的用戶值、config variant 與預設值、management-backend 的用戶安全性管理路由（6 個檔案相同）。各下游的用戶 scope 值不同，搬上來要改用上游保留的值（1000 以下）並遷移已存的 scope。
- [ ] 裝置 agent 框架（strayit cat-house chip program、ruakanri endpoint control program）：程式端的 stdio frame、tokens、enrollment，伺服器端的 job／group model、token store、ws.io-server 的 lease 模組、admin-frontend 的 job terminal，不少檔案相同。需另外設計（新範本或共用 crate），可先搬完全相同的部分。

只有 strayit 在用，等第二個專案用到再上移：

- strayit pack：zod 的時間轉換、`libs/relation-counter.ts`。
- strayit admin-frontend：`plugins/prevent-closing.ts`、複製並通知。

## 審查

- [ ] 逐一檢查 provider class（`pack/src/providers` 的 email／sms）有無 bug 或可簡化處，並與官方 API 文件比對。
