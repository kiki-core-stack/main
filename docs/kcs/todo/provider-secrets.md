# 服務商密鑰只寫

範圍：pack、management-backend、admin-frontend、ops-workers-ts；下游 cepp cloud-phone、usagi message 同步後套用。與 provider 重寫互相獨立，最好在下游 provider 收尾之前或同時做，下游只套一次。

## 問題

- provider `config` 明文存密碼／API key，列表原樣回傳，有 `*.provider.list` 的管理員就能取得，編輯表單也預填。
- `cacheKey` 是含明文密碼的無 salt md5，資料庫外洩時可離線猜密碼。
- 服務商只能停用、不能刪除，退役帳號的密鑰會永久留在資料庫。

## 分層

| 層 | 負責 | 位置 |
| --- | --- | --- |
| zod `z.secret()` | 標記密鑰欄位；推出密鑰清單、更新用 schema、OpenAPI `writeOnly` | pack `libs/zod`，各 config schema 標記 |
| mongoose setter | 寫入時加密 | pack helper，各 provider model 的 `config` 一行 |
| mongoose query middleware | 預設不回傳密鑰，需要時明確要求 | pack helper，各 provider model 一行 |
| 服務商 base | 建立 instance 時解密 | 各通道 base 一行 |
| 更新路由 | 留空沿用資料庫裡的密文 | pack 合併 helper |

### 標記

```ts
export function secret<T extends z.ZodType>(schema: T) {
    return schema.meta({ format: 'password', writeOnly: true }) as T & SecretMarker;
}

password: z.secret(z.string().trim().min(1).regex(/^[a-z0-9]+$/i)),
password: z.secret(z.blankToUndefined(z.string())), // SMTP，可選
```

- `SecretMarker` 只存在於型別，用來推出 `SecretKeys<Shape>`；列表回傳型別為 `Omit<Config, SecretKeys>`。
- 只支援 config 第一層；標記須在最外層（外面再包 `.optional()` 會蓋掉 meta），推導時找不到標記就丟錯。
- `discriminatedMap` 加 `updateInputSchema()`：密鑰以 `.partial()` 改為選填，留空沿用；可選密鑰允許 `null` 表示清除。合併後再以完整 schema 驗證，確保必填密鑰仍在。

### 存放與加密

- 密鑰留在 `config` 原位存密文，不另開 `secrets` 欄位（否則每個 code 要另一套型別）。
- `config: s.mixed().set(encryptProviderSecrets(secretKeys, '<channel>-provider'))`：依清單加密，已是密文則略過，所以更新時把舊密文原樣放回不會重複加密。只在設定整個 `config` 時執行；`$set: { 'config.password': x }` 這類子路徑更新不經過 setter，不要這樣寫。
- 加密沿用 `libs/auth/secret-encryption.ts`（AES-256-GCM、可輪替金鑰），搬到通用位置並改名；env 全部（含 auth 的 TOTP）改為 `SECRET_ENCRYPTION_KEYS`，ops-workers 也要設定。`pack/docs/kcs/auth.md` 的 env 與函式名稱一併更新。

### 讀取

```ts
schema.pre(['find', 'findOne', ...], function () {
    if (this.getOptions().withProviderSecrets) return;
    // 依清單排除 config.<secret>
});

SmsProviderModel.find(...).setOptions({ withProviderSecrets: true });
```

- 等於替 `mixed` 子路徑補上 `select(false)`：未要求就拿不到，忘了處理也不外洩。
- 需要密鑰的只有 ops-workers 寄送與 management-backend 點數刷新。
- 查詢已是 inclusion projection：沒選 `config` 不用排除；選了 `config` 卻沒要求就丟錯（MongoDB 不允許 inclusion 與 exclusion 混用）。
- 不做讀取時自動解密；回應過濾也不用 zod（目前沒有 response schema 的模式），密文不離開資料庫。

### cacheKey 與 registry

- `cacheKey` 只用 code、proxy 與 config 的非密鑰欄位計算：同帳號不因密碼不同而算不同，也不再存可猜的密碼雜湊；只改密碼不清除點數。
- registry 的 instance key 由 `${_id}:${cacheKey}` 改為 `${_id}:${updatedAt}`，改密碼也會重建 instance。

### 前端

- 密碼欄位一律空白；已設定時 placeholder「已設定，留空不變更」。
- 可選密鑰加「清除」勾選，新輸入的值優先於勾選。
- 列表回傳 `configuredSecrets`（已設定的密鑰欄位），表單依此顯示 placeholder。

## 不做

- 獨立 `secrets` 欄位。
- 讀取時自動解密。
- 以 zod 過濾回應。

## 待決定

- 舊資料（現有明文 config 與舊 `cacheKey`）先不處理。

## 順序

1. pack：`z.secret()`、`updateInputSchema()`、加密搬移與 env 改名、setter／middleware helper、email／sms schema 標記與 model、服務商 base 解密、`cacheKey` 與 registry key。
2. management-backend（建立／更新路由合併、點數刷新要求密鑰、列表回傳 `configuredSecrets`）、admin-frontend 表單、ops-workers 查詢要求密鑰與 env。
3. 同步下游，cepp cloud-phone、usagi message 標記並套用。
