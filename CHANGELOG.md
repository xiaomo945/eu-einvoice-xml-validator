# Changelog

## 1.0.9 (2027-01-02)
- Added top-of-README & Webview header conversion bar separating Browser Free Score (`$9 72h web pass option`) from Hosted KoSIT/MCP (`$9 30d Solo`, `$49 90d Team`, zero auto-renew, excludes `eu-trade-api.tryouraitools.com`).
- Added `stderr`-only next-step footer in `src/cli.js` (zero stdout pollution) and added `factur-x` marketplace keyword.

## 1.0.8 (2026-12-29)
- Synced IDE Webview and expense note with `einvoice-api` (`#463`): bilingual EN/DE `EU VAT Invoice / Betriebsausgaben-Beleg` note, accurate Germany `>800.000 EUR` (2027-01-01) / `<=800k` (2028-01-01) scope note, live rendering of `402` `patch_preview` & `checkout_note`, and non-coding `EXP-001` n8n XRechnung Blueprint link.

## 1.0.7 (2026-12-29)
- Added 30-second silent looping demo GIF (`media/demo-30s.gif`, `1280x720`) above the fold showcasing Germany Jan 1, 2027 § 14 UStG (`BR-DE-15`, `BR-CO-15`, IBAN Mod-97), EN 16931 / XRechnung 3.0.2 / KSeF FA(3), and `$0` / `2 free/day` / `$9` Solo / `$49` Team flow.
- Backfilled missing `1.0.6` changelog header below.

## 1.0.6 (2026-12-29)
- Unified above-the-fold pricing and quota copy to `2 free calls/day per IP`, `$9` 30d Solo Pass (`prod_2yrRHr0OZdowtBmDmryynL`, zero auto-renew), and `$49` 90d Team Pass (`prod_1CENIyBiLdpYRZkObnGTce`, up to 5 devs, 15,000 calls, zero auto-renew); removed stale `$49/mo` (`prod_7O6F`) and `3/day` offers.

## 1.0.5 (2026-12-26)
- Upgraded StatusBar click into an interactive EN 16931 / XRechnung 3.0 Auto-Fix Webview Panel (`createWebviewPanel`) with CSS-blurred XML repair preview, 1-click live `einvoice-api.tryouraitools.com` check, `$9` 30d Solo / `$49` 90d Team Pass Creem checkouts, and inline `ch_...` activation.
- Tightened marketplace description (`<=180` chars) and `10` focused keywords (`KB_20` ASO alignment).

## 1.0.4 (2026-12-26)
- Added lazy `onLanguage:xml` activation + active/opened XML file auto-scan so opening a single e-invoice file highlights XRechnung/EN 16931 errors in the Status Bar with zero popups.
- Upgraded Status Bar click action into a 1-click Repair Checklist Preview, Live KoSIT Validation, Browser Peppol Validator, and $9 Pass / Expense Note QuickPick.

## 1.0.3 (2026-12-26)
- Replaced `onStartupFinished` with lazy `workspaceContains` (`*.xml`, `package.json`) and command/view triggers for instant status bar validation status.
- Added 1-click `EU E-Invoice: Copy Manager Expense Note` command in Sidebar, quota prompt, and Command Palette for Creem VAT/PDF reimbursement.

## 1.0.1 (2026-12-26)
- Added standardized UTM-attributed deep links in manifest, README, SARIF, and Audit Markdown reports for `de-erechnung-2027`, browser `peppol-en16931-xml-validator`, and `/kit/`.

## 1.0.0 (2026-12-26)
- Initial Open VSX, VS Code Marketplace, and GitHub Action release ahead of Germany Jan 1, 2027 § 14 UStG E-Rechnung mandate.
- Free zero-upload local validator for UBL 2.1 (`Invoice`/`CreditNote`) and UN/CEFACT CII (`CrossIndustryInvoice` / ZUGFeRD), including ISO 13616 Mod-97 IBAN checksums, German Leitweg-ID (`BR-DE-15`), Seller Contact (`BR-DE-2`), and `BR-CO-15` tax math.
- Integrated live EN 16931 / German KoSIT XRechnung 3.0 validation via `https://einvoice-api.tryouraitools.com` (3/day free sandbox + 1-step `$9` 30-Day Starter Pass / `$49/mo` Pro Creem `ch_...` activation).
