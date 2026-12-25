# 日常收支記帳（GitHub Pages + Gist 同步版）

純靜態網頁，支援電腦與手機響應式版面，不需要後端伺服器或建置步驟。
記帳資料透過 GitHub Gist API 存在你自己帳號下的一個 secret Gist
（檔案 `ledger.json`），電腦與手機用同一組 token 就能同步同一份帳；
本機 localStorage 保留快取，離線或同步失敗時資料不遺失，恢復連線後自動再同步。

## 檔案結構

```
index.html     ← 放在 repo 根目錄（GitHub Pages 首頁）
styles.css     ← 樣式（相對路徑載入）
app.js         ← 記帳與 Gist 同步邏輯（相對路徑載入）
.nojekyll      ← 讓 GitHub Pages 直接提供檔案、不經 Jekyll 處理
.env.example   ← 本機設定範本（複製成 .env 自己填，見下方）
.gitignore     ← 已包含 .env，避免把 token 誤提交到 GitHub
README.md      ← 本說明
docs/specs/    ← 功能規格
tests/         ← 自動測試（含真實瀏覽器操作）
.githooks/     ← 推送前自動跑測試，沒過就不會推送
package.json   ← 只給測試用；網頁本身不需要安裝任何東西
```

## 測試

每台開發電腦先設定一次（`npm install` 也會啟用推送前檢查）：

```
npm install
npx playwright install chromium
```

之後執行 `npm test`；`git push` 時也會自動執行。
修正問題時，請先在 `tests/` 加一個會失敗的測試，再改程式。

## 部署到 GitHub Pages

1. 在 GitHub 建立一個新的 repository（例如 `daily-ledger`）。
2. 把本壓縮檔解壓後的檔案放到 repo 的**根目錄**並推送（push）到 `main` 分支
   （也可以在 GitHub 網頁用 **Add file → Upload files** 上傳）。
   注意：`index.html` 必須在根目錄，不要再包一層資料夾；
   **`.env` 不要上傳**（見下方安全提醒），`.env.example` 和 `.gitignore` 可以上傳。
3. 進入 repo 的 **Settings → Pages**。
4. 在 **Build and deployment → Source** 選擇 **Deploy from a branch**，
   Branch 選 `main`、資料夾選 `/ (root)`，按 **Save**。
5. 等一兩分鐘，頁面上方會出現網址，格式通常是
   `https://<你的帳號>.github.io/<repo 名稱>/`，打開就能用。

之後更新程式碼只要 push 到 `main`，GitHub Pages 會自動重新部署。
本機預覽：直接用瀏覽器開啟 `index.html`，或執行
`python3 -m http.server 8000` 後開啟 `http://localhost:8000`。

## 建立 GitHub token（具備 Gist 權限）

建議用 **fine-grained personal access token**，只給 Gist 權限：

1. GitHub 右上角頭像 → **Settings** → 左側 **Developer settings** →
   **Personal access tokens → Fine-grained tokens** → **Generate new token**。
2. 填 Token name（例如 `daily-ledger`），設定有效期限（Expiration）。
3. **Resource owner** 選你自己的帳號；Repository access 不需要給任何 repo
   （Gist 是帳戶層級權限），維持預設即可。
4. 在 **Permissions → Account permissions** 找到 **Gists**，
   設為 **Read and write**。其他權限都不用給。
5. 按 **Generate token**，立刻複製 token（只會顯示一次）。

也可以用 classic token（**Tokens (classic)** → Generate new token），
只勾選 **`gist`** 一個 scope。兩種 token 本網頁都支援。

## 第一次使用：在網頁裡完成設定

每台裝置（電腦、手機）第一次使用時設定一次即可，之後會記住：

- **方式 A（匯入 .env，推薦）**：把 `.env.example` 複製成 `.env`，
  填入 `GITHUB_TOKEN`（`GIST_ID` 第一次留空），
  在網頁「☁️ Gist 同步設定」按 **匯入 .env 檔** 選取這個檔案。
  檔案只在瀏覽器前端解析、設定存進 localStorage，`.env` 本身不上傳。
- **方式 B（手動貼上）**：在設定區貼上 token，Gist ID 留空，
  按 **連線 / 建立 Gist**。

連線後網頁會自動建立一個 secret Gist 存帳本（或找到你帳號下既有的記帳 Gist），
並顯示 Gist ID——可以把它填回 `.env` 的 `GIST_ID`。
第二台裝置重複同樣步驟（同一組 token），就會載入同一份帳。
新增／編輯／刪除紀錄後會自動同步寫回 Gist，設定區會顯示同步狀態；
也可以按 **立即同步** 手動拉取最新資料。

多裝置同時修改時，寫入前會先抓 Gist 最新版本比對，
發現衝突會跳出提示讓你選擇以哪一邊為準，不會默默覆蓋。

## 安全提醒（重要）

- **`.env` 只放在自己電腦／手機本機，不要提交到 repo、不要部署到 GitHub Pages。**
  GitHub Pages 是公開的靜態網站，部署上去的檔案任何人都能下載，
  把含 token 的 `.env` 放上去等於公開你的 token。本專案的 `.gitignore`
  已包含 `.env`，但用網頁 Upload files 時請自己確認不要選到它。
- **Token 不要分享給任何人，也不要寫死在程式碼裡。**
  本網頁的 token 只存在你瀏覽器的 localStorage。
  若懷疑外洩，到 GitHub 的 token 設定頁立刻刪除（revoke）並重新建立。
- **Secret Gist 不是私人的**：它只是未公開列出、搜尋不到，
  知道連結的人仍可查看內容。所以不要在備註裡存放密碼、卡號等敏感資料。
- Token 請只給 Gists 權限並設定有效期限，過期後重新建立再匯入即可。

## 功能

- 記收入／支出：金額、分類（可自訂）、日期、備註
- 本月結餘、收入、支出總覽；月份前後切換
- 明細搜尋、依類型與分類篩選、編輯、刪除
- 「儀表板」頁籤：本月分類統計、近六個月收支趨勢圖
- Gist 跨裝置同步、離線本機快取、衝突提示
- JSON 備份匯出／匯入、CSV 匯出
