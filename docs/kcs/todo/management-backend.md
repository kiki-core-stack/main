# management-backend 待辦

## 權限與帳號

- [ ] 授出的權限不能超過操作者自己的權限（非 unrestricted 時）。
  - 現況：建立或編輯身分組（`admin/role/index.post.ts`、`role/[id]/index.put.ts`）、建立或編輯管理員時指派身分組（`admin/index.post.ts`、`admin/[id]/index.put.ts`），都不比對操作者權限。只有 `admin.role.update` 的人可以把自己所屬的身分組改成全部權限；有 `admin.account.update` 的人可以替自己掛上任何身分組；有 `admin.account.create` 的人可以建一個高權限帳號再登入。
  - `findManageableAdminOrThrow` 只擋超級管理員：有 `manageSecurity` 的人（通過自己的驗證後）可以重設權限比自己高的一般管理員的密碼與雙重驗證，再登入接管。
  - 做法：在 `libs/admin/permission.ts` 加共用檢查，要求身分組權限、指派的身分組權限聯集、目標管理員的權限都 ⊆ 操作者權限；`findManageableAdminOrThrow` 一併套用（不符時回 notFound）。
