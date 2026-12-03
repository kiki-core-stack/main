# 帳本工廠與變帳錯誤

範圍：pack 新增共用工廠與錯誤，下游 cepp（user 餘額）、usagi（merchant 餘額）、strayit（agent 餘額、user 毛毛幣）改用。KCS 本身沒有帳本。

## 共用錯誤（pack）

- [ ] `libs/balance/errors/insufficient-balance-error.ts` `InsufficientBalanceError`。
- [ ] `libs/idempotency/errors/idempotency-key-conflict-error.ts` `IdempotencyKeyConflictError`：不綁餘額，之後 usagi 發送 API 的冪等鍵也用它。
- [ ] 刪除下游各自的類別與 `libs/<entity>/errors/`：usagi `InsufficientMerchantBalanceError`、`MerchantBalanceIdempotencyKeyConflictError`；cepp `InsufficientUserBalanceError`、`UserBalanceIdempotencyKeyConflictError`；strayit `InsufficientAgentBalanceError`、`AgentBalanceIdempotencyKeyConflictError`、`InsufficientUserCreditsError`、`UserCreditsIdempotencyKeyConflictError`。
- [ ] 判斷處改 `instanceof` 共用類別：cepp、usagi `adjust-balance.post.ts`，strayit backend `live/room/[id]/feed.post.ts`。已確認沒有同一操作扣兩種帳本，共用類別不需標示來源。

## 工廠（pack `libs/balance/`）

四份 `_internals/modify-*.ts`（各約 150 行）去掉名稱後只差：

| 差異 | 設定 |
| --- | --- |
| 擁有者 model 與流水上的 ref 欄位（`user`／`merchant`／`agent`） | `ownerModel`、`ownerField` |
| 餘額欄位（`balance`／`credits`）；流水的餘額快照欄位為 `${balanceField}After` | `balanceField` |
| 小數位數（cepp、usagi 6；strayit 用預設） | `decimalPlaces` |
| 各分類的金額正負規則 | `amountRules` |
| 選填 `createdByAdmin`（strayit 沒有） | 選項有傳才寫 |
| strayit 贈送時加 `totalGiftReceivedCredits` | `extendUpdate(category, amount)` |

```ts
export const modifyUserCredits = createBalanceModifier({
    amountRules: { [UserCreditsTransactionCategory.Feed]: (amount) => amount.lt(0) /* ... */ },
    balanceField: 'credits',
    decimalPlaces: 2,
    extendUpdate: (category, amount) => (category === UserCreditsTransactionCategory.Gift ? { $inc: { totalGiftReceivedCredits: amount.toString() } } : undefined),
    ownerField: 'user',
    ownerModel: UserModel,
    transactionModel: UserCreditsTransactionModel,
});
```

- [ ] 流程照現行：沒有 session 就自開交易、E11000 時回查冪等流水、扣減用 `$gte` 條件更新、更新失敗時分辨擁有者不存在或餘額不足、寫流水。E11000 判斷、沿用或自開交易、從 document 或 id 取 id 改用 `@kikiutils/mongoose` 的 helper。
- [ ] 流水 schema 欄位 helper：`amount`、`${balanceField}After`（decimal128）、`category` enum、`idempotencyKey`（unique）、`note`、選填 `createdByAdmin`、owner ref、`timestamps: { updatedAt: false }`。
- [ ] 型別：工廠內部對 mongoose model 用寬鬆型別並集中少量斷言，對外只暴露有型別的 `modify(owner, options)`；設定只收上表差異，不預留其他擴充點。
- [ ] 下游 model 的 `modifyBalance`／`modifyCredits` static 與 method 保留名稱，內部改呼叫工廠產物；刪各自的 `_internals/modify-*.ts`。

## 開發與驗證

- 照 `main/docs/kcs/development-for-agent.md`「跨多個 repo 或 pack 要邊驗證邊改」：下游暫時 `link:` 本機 pack，驗收後 pack commit、push，下游改回 git pin。
- 驗收：三個下游各以 API 實測加款、扣款、餘額不足、同 key 重送（回同一筆）、同 key 不同金額（冪等衝突）、併發同 key 與併發扣款不超扣。

## 不做

- cepp、usagi 的 `adjust-balance.post.ts`／`adjust-balance-dialog.vue` 抽共用：屬下游自有路由與頁面，只有兩份。
- 刪 strayit 沒人呼叫的 agent `modifyBalance`：改工廠後只剩設定，保留給代理功能。

## 待決定

- [ ] strayit 帳本小數位數：目前 `PrecisionNumber` 與 schema 的 `toFixedOnSet()` 都用預設值；工廠要明確給 `decimalPlaces`，建議填成與 schema 一致的值並把 schema 也寫明。
