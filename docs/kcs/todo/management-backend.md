# management-backend 待辦

## 權限與帳號

- [ ] 授出的權限不能超過操作者自己的權限（非 unrestricted 時）。
  - 現況：建立或編輯身分組（`admin/role/index.post.ts`、`role/[id]/index.put.ts`）、建立或編輯管理員時指派身分組（`admin/index.post.ts`、`admin/[id]/index.put.ts`），都不比對操作者權限。只有 `admin.role.update` 的人可以把自己所屬的身分組改成全部權限；有 `admin.account.update` 的人可以替自己掛上任何身分組；有 `admin.account.create` 的人可以建一個高權限帳號再登入。
  - `findManageableAdminOrThrow` 只擋超級管理員：有 `admin.account.update` 的人可以重設權限比自己高的一般管理員的密碼並登入；若另有 `manageSecurity`，連對方有雙重驗證也能先重設再接管。
  - 做法：在 `libs/admin/permission.ts` 加共用檢查，要求身分組權限、指派的身分組權限聯集、目標管理員的權限都 ⊆ 操作者權限；`findManageableAdminOrThrow` 一併套用（不符時回 notFound）。
- [ ] `PUT /admin/:id` 改密碼的驗證：
  - 改別人的密碼只要 `account.update`，不需要操作者驗證；重設雙重驗證卻要 `manageSecurity` 加驗證。帶 `password` 時改為要求 `adminAuth.assertVerification(ctx, authVerificationOperations.changePassword)`，或規定改密碼必須有 `manageSecurity`。
  - 對象是自己時，會略過個人頁改密碼要求的目前密碼與驗證，並撤銷包含目前工作階段在內的所有工作階段，前端顯示成功後直接被導回登入頁。改為回欄位錯誤，請使用者改到個人安全性頁（前端配合見 `admin-frontend.md`）。
  - 寫入改用 pack 的 `resetAuthPassword`，取代手寫的 `revokeAllAuthSessionsAround` 加 `recordAuthEvent`。
- [ ] 禁止停用或刪除自己的三種寫法統一：delete 回 `common.conflict`、`enabled.patch` 回 `cannotDisableSelf` 欄位錯誤、put 不報錯而直接把 `enabled` 改回 true（回成功但沒有停用）。put 改成與 patch 相同，delete 改用語意明確的錯誤；可在 `libs/admin/auth.ts` 放 `assertNotSelf` 共用。
- [ ] 決定 Admin 刪除方式：`admin/[id]/index.delete.ts` 是硬刪，有刪除權限的管理員刪掉有操作紀錄的帳號後，`AdminLog.admin` 與各 model 的 `createdByAdmin`／`editedByAdmin` populate 變 null，日誌與列表的操作者空白、稽核看不出是誰。選項：只提供停用，或 log 存帳號快照後保留硬刪。不要對 IP 存取政策的 `targets.principalIds` 做 `$pull`，陣列被拉空會讓 compile 丟出「Empty principal IDs」。順序另改為先撤銷 session 與刪 principal setting 再刪帳號，避免 Redis 在中間失敗時殘留的 session 無法從 UI 重試清除。
  - 一併決定所有 model 的 `createdByAdmin`／`editedByAdmin` 是否改存帳號快照（例如 `{ _id, account }`），不只 log：帳務類紀錄更需要在刪除管理員後仍看得出操作者（下游 usagi 的 `merchant.balance_transactions` 目前只存 `createdByAdmin` ref）。選「只提供停用」時不需要快照。

## 簡化

- [ ] `globals/libs/update.ts` 的 `notModifiedInputShape` 搬進 pack 的 `hono-backend/libs/api`，其他 backend 不用再複製。`globals/libs/get-list-query.ts` 的 `parseGetListQuery` 與 `globals/libs/{model,response}.ts` 的 `paginateModelData`／`paginateModelDataWithApiResponse` 目前只有 management-backend 使用，等第二個需要列表 API 的 backend 出現時再一起搬進 pack 的 `hono-backend/libs`。
