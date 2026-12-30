# scripts

## prepush.ps1

`prepush.ps1` 是 `npm run prepush` 執行的檢查腳本。

### 使用方式

```powershell
npm run prepush
npm run prepush -- -s
```

也可以直接執行：

```powershell
pwsh -ExecutionPolicy Bypass -NoProfile -File ./scripts/prepush.ps1
pwsh -ExecutionPolicy Bypass -NoProfile -File ./scripts/prepush.ps1 -s
```

### 執行方式

- 標記為 `Parallel` 的任務（目前為 `tsc`、`eslint`、`debug options`、`working tree clean`、`pretest`）會以並行批次同時執行，收集全部結果後才依原始任務順序輸出判定。未標記的任務仍循序執行。
- `tsc` 與 `eslint` 直接呼叫 `node_modules` 內的工具，不經 `npx`；`eslint` 使用 `--cache`（`.eslintcache` 已被 `.gitignore` 排除），`tsc` 依賴 `jsconfig.json` 的 `incremental`（`*.tsbuildinfo` 已被 `.gitignore` 排除）加速重複檢查。
- `debug options` 以 `git grep --untracked` 偵測 `DEBUG =` 非 `false` 的賦值（tracked 與 untracked 程式碼檔案），命中時輸出檔案與行號。
- `working tree clean` 以 `git status --porcelain=v1 -uall` 偵測未提交（staged/unstaged）與未追蹤的變更，命中時輸出檔案與變更狀態；屬 optional，失敗不影響 exit code。
- `pretest` 直接執行 `check_circular_dependencies.js -s`，不經 `npm run pretest`；該檢查改以單次 `git ls-files` 列舉檔案，不再逐檔 spawn `git check-ignore`。`package.json` 的 `pretest` 已移除 `npm install --package-lock-only`。
- 每次啟動 `prepush` 時，執行檢查前會先執行一次 `npm install --package-lock-only` 同步 lockfile；失敗即中止（exit `1`），不執行任何任務。

### 輸出模式

- **互動式終端機（正常模式）**：並行批次期間顯示聚合 spinner，結束後依原始順序輸出逐任務結果與匯總；`debug options` 失敗時附帶違規明細，`working tree clean` 失敗時附帶變更檔案與狀態。
- **Fallback（cursor 無法使用）**：當 stdout redirected、`CursorVisible` 拋出錯誤或為 `false` 時，不畫 spinner。並行批次完成後依原始順序輸出逐任務結果（`ok` / `FAIL`），不附違規明細。
- **`-s` 簡約模式**：與 fallback 相同，僅輸出逐任務結果，不輸出詳細結果行或匯總訊息。

### Exit code

- 全部 required 任務通過 → `0`（即使 optional 任務失敗）。
- 任一 required 任務失敗 → `1`。
