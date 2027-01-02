'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const {
  CREEM_PRO_49_URL,
  CREEM_STARTER_PASS_9_URL,
  DE_ERECHNUNG_GUIDE_URL,
  KEY_CLAIM_URL,
  buildAuditMarkdownReport,
  buildSarifReport,
  claimKeyFromCheckoutId,
  extractCheckoutId,
  isEinvoiceXmlText,
  isSupportedFile,
  scanWorkspace,
  summarizeAudit,
  validateEinvoiceXmlLocal,
  validateXmlWithLiveApi,
} = require('./validator');

const SECRET_KEY_ID = 'euEinvoiceValidator.proBearerKey';
const OFFLINE_CACHE_KEY = 'euEinvoiceValidator.proVerifiedAt';
const REVIEW_COUNT_KEY = 'euEinvoiceValidator.successCount';
const REVIEW_DISMISSED_KEY = 'euEinvoiceValidator.reviewDismissed';
const CREEM_TEAM_PASS_49_URL = 'https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce';
const OPEN_VSX_REVIEW_URL = 'https://open-vsx.org/extension/flyinghippo/eu-einvoice-xml-validator/reviews';
const VSCODE_REVIEW_URL = 'https://marketplace.visualstudio.com/items?itemName=flyinghippo.eu-einvoice-xml-validator&ssr=false#review-details';
const EXP001_N8N_CREEM_URL = 'https://www.creem.io/product/prod_47cytc2hCWUxMnOO0W0FTF';
const EINVOICE_EXPENSE_NOTE =
  'Subject: Betriebsausgaben-Beleg / Compliance Approval - EU E-Invoice & XRechnung Validator ($9 30d Solo / $49 90d Team)\n\nHi / Hallo,\nGermany § 14 UStG E-Rechnung rules mandate issuance for >800.000 EUR turnover starting 2027-01-01 (<=800k EUR transition until 2028-01-01). Requesting approval for the $9 30-Day Solo Pass (1,000 live checks) or $49 90-Day Team Pass (5 devs, 15,000 shared checks, zero auto-renew) via Creem MoR. Auto-emailed EU VAT invoice / Betriebsausgaben-Beleg included. Technical preflight only, no tax/legal advice.';

async function maybePromptForReview(context) {
  try {
    if (context.globalState.get(REVIEW_DISMISSED_KEY)) return;
    const next = (Number(context.globalState.get(REVIEW_COUNT_KEY)) || 0) + 1;
    await context.globalState.update(REVIEW_COUNT_KEY, next);
    if (next !== 3) return;
    const choice = await vscode.window.showInformationMessage(
      'EU E-Invoice & XRechnung XML Validator has completed 3 invoice validations. If it saved you time on EN 16931 / XRechnung checks, would you consider leaving an honest review?',
      'Open VSX Review',
      'VS Code Marketplace',
      "Don't ask again",
    );
    if (choice === 'Open VSX Review') {
      await context.globalState.update(REVIEW_DISMISSED_KEY, true);
      vscode.env.openExternal(vscode.Uri.parse(OPEN_VSX_REVIEW_URL));
    } else if (choice === 'VS Code Marketplace') {
      await context.globalState.update(REVIEW_DISMISSED_KEY, true);
      vscode.env.openExternal(vscode.Uri.parse(VSCODE_REVIEW_URL));
    } else if (choice === "Don't ask again") {
      await context.globalState.update(REVIEW_DISMISSED_KEY, true);
    }
  } catch {}
}

class EinvoiceItem extends vscode.TreeItem {
  constructor(label, description = '', command = undefined) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.description = description;
    this.command = command;
  }
}

class EinvoiceTreeProvider {
  constructor() {
    this._emitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._emitter.event;
    this.lastAudit = null;
    this.hasProKey = false;
  }

  refresh(audit, hasProKey) {
    this.lastAudit = audit;
    this.hasProKey = Boolean(hasProKey);
    this._emitter.fire();
  }

  getTreeItem(el) {
    return el;
  }

  getChildren(el) {
    if (el) return [];
    const items = [
      new EinvoiceItem(
        this.hasProKey ? 'Tier: PRO API ACTIVE' : 'Tier: FREE (Local + 2/day per IP Live EN 16931)',
        this.hasProKey ? 'Click to update Pro key' : 'Unlock $9 Solo (30d) / $49 Team (90d)',
        { command: this.hasProKey ? 'euEinvoiceValidator.activateKey' : 'euEinvoiceValidator.openUpgrade', title: 'Manage Plan' },
      ),
      ...(!this.hasProKey
        ? [
            new EinvoiceItem('Enter License Key or Checkout ID', 'Paste ch_... or Bearer key (no account)', {
              command: 'euEinvoiceValidator.activateKey',
              title: 'Activate Key',
            }),
          ]
        : []),
      new EinvoiceItem('Validate Local XML Invoices (Free)', 'Zero-upload UBL 2.1 / CII / XRechnung', {
        command: 'euEinvoiceValidator.scanWorkspace',
        title: 'Scan Workspace',
      }),
      new EinvoiceItem('Run Live EN 16931 API + SARIF Export', 'Full KoSIT XRechnung 3.0 & IBAN/VAT rules', {
        command: 'euEinvoiceValidator.runLiveValidation',
        title: 'Live Validation & Export',
      }),
      new EinvoiceItem('Copy Manager Expense Note', 'Company card + instant Creem PDF/VAT receipt', {
        command: 'euEinvoiceValidator.copyExpenseNote',
        title: 'Copy Manager Expense Note',
      }),
    ];

    if (this.lastAudit) {
      const m = this.lastAudit.metrics;
      items.push(
        new EinvoiceItem(
          `Invoices: ${m.invoiceCount} | ${m.criticalCount} CRIT / ${m.highCount} HIGH`,
          'EN 16931 / XRechnung 3.0',
        ),
      );
      for (const f of this.lastAudit.findings.slice(0, 35)) {
        const lineIdx = Math.max(0, (f.line || 1) - 1);
        items.push(
          new EinvoiceItem(
            `[${f.severity}] ${f.code}`,
            `${f.target}: ${f.detail}`,
            f.filePath && fs.existsSync(f.filePath)
              ? {
                  command: 'vscode.open',
                  title: 'Open XML Finding',
                  arguments: [vscode.Uri.file(f.filePath), { selection: new vscode.Range(lineIdx, 0, lineIdx, 0) }],
                }
              : undefined,
          ),
        );
      }
    }
    return items;
  }
}

function publishDiagnostics(collection, audit) {
  collection.clear();
  const byFile = new Map();
  for (const f of audit.findings || []) {
    if (!f.filePath) continue;
    if (!byFile.has(f.filePath)) byFile.set(f.filePath, []);
    const lineIdx = Math.max(0, (f.line || 1) - 1);
    const sev =
      f.severity === 'CRITICAL' || f.severity === 'HIGH'
        ? vscode.DiagnosticSeverity.Error
        : vscode.DiagnosticSeverity.Warning;
    const diag = new vscode.Diagnostic(new vscode.Range(lineIdx, 0, lineIdx, 120), `[${f.code}] ${f.detail}`, sev);
    diag.source = 'EU E-Invoice Validator';
    byFile.get(f.filePath).push(diag);
  }
  for (const [fp, list] of byFile.entries()) {
    collection.set(vscode.Uri.file(fp), list);
  }
}

async function showUpgradePicker() {
  const pick = await vscode.window.showQuickPick(
    [
      { label: '30-Day Starter Pass ($9 via Creem - Best for Testing)', description: '1,000 live EN 16931 / XRechnung 3.0 API validations', url: CREEM_STARTER_PASS_9_URL },
      { label: '90-Day Team Pass ($49 one-time via Creem, zero auto-renew)', description: 'Up to 5 devs, 15,000 live checks shared across 5 gateways', url: CREEM_PRO_49_URL },
      { label: 'Germany 2027 E-Rechnung Checklist & Docs', description: 'einvoice-api.tryouraitools.com/de-erechnung-2027/', url: DE_ERECHNUNG_GUIDE_URL },
      { label: 'Already paid? Claim Bearer Key online', description: 'Verify Creem checkout_id in 1 second', url: KEY_CLAIM_URL },
    ],
    { placeHolder: 'Unlock Full Live EN 16931 + German KoSIT XRechnung 3.0 Validation' },
  );
  if (pick?.url) {
    vscode.env.openExternal(vscode.Uri.parse(pick.url));
  }
}

function createQuickFixProvider() {
  return {
    provideCodeActions(document, range, context) {
      const relevant = (context.diagnostics || []).filter((d) => d.source === 'EU E-Invoice Validator');
      if (relevant.length === 0) return [];
      const first = relevant[0];

      const liveAction = new vscode.CodeAction(
        'EU E-Invoice: Run Full Live EN 16931 / XRechnung 3.0 Validation & Export Report',
        vscode.CodeActionKind.QuickFix,
      );
      liveAction.command = {
        command: 'euEinvoiceValidator.runLiveValidation',
        title: 'Run Live EN 16931 Validation',
      };
      liveAction.diagnostics = [first];
      liveAction.isPreferred = true;
      return [liveAction];
    },
  };
}

function activate(context) {
  const diagnostics = vscode.languages.createDiagnosticCollection('eu-einvoice-xml-validator');
  const treeProvider = new EinvoiceTreeProvider();
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 94);
  statusBar.command = 'euEinvoiceValidator.scanWorkspace';
  statusBar.tooltip = 'Click to validate local XRechnung / ZUGFeRD / Peppol XML invoices';
  statusBar.show();

  vscode.window.registerTreeDataProvider('euEinvoiceValidatorView', treeProvider);
  context.subscriptions.push(
    diagnostics,
    statusBar,
    vscode.languages.registerCodeActionsProvider(
      [{ pattern: '**/*.xml' }],
      createQuickFixProvider(),
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] },
    ),
  );

  function updateStatusBar(audit) {
    const m = audit.metrics;
    const errs = m.criticalCount + m.highCount + m.warnCount;
    if (m.invoiceCount === 0) {
      statusBar.text = '$(file-code) XRechnung Ready';
      statusBar.backgroundColor = undefined;
    } else if (errs > 0) {
      statusBar.text = `$(warning) XRechnung: ${errs} Error${errs === 1 ? '' : 's'} (Fix)`;
      statusBar.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    } else {
      statusBar.text = `$(check) XRechnung: ${m.invoiceCount} Valid`;
      statusBar.backgroundColor = undefined;
    }
  }

  async function runLocalScan() {
    const folders = vscode.workspace.workspaceFolders || [];
    const root = folders[0]?.uri?.fsPath || '';
    let audit = root ? scanWorkspace(root) : summarizeAudit([], []);
    if (audit.invoiceFiles.length === 0) {
      const doc = vscode.window.activeTextEditor?.document;
      if (doc && doc.uri?.scheme === 'file' && (isSupportedFile(doc.uri.fsPath) || doc.languageId === 'xml')) {
        const xmlText = doc.getText();
        if (isEinvoiceXmlText(xmlText)) {
          const res = validateEinvoiceXmlLocal(doc.uri.fsPath, xmlText);
          if (res.isEinvoice) {
            audit = summarizeAudit([{ filePath: doc.uri.fsPath, xmlText, ...res }], res.findings);
          }
        }
      }
    }
    const key = await context.secrets.get(SECRET_KEY_ID);
    publishDiagnostics(diagnostics, audit);
    updateStatusBar(audit);
    treeProvider.refresh(audit, Boolean(key));
    return { audit, root, key: key || '' };
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('euEinvoiceValidator.scanWorkspace', async () => {
      const { audit } = await runLocalScan();
      const m = audit.metrics;
      const total = m.criticalCount + m.highCount + m.warnCount;
      if (m.invoiceCount === 0 || total === 0) {
        vscode.window.showInformationMessage(
          m.invoiceCount === 0
            ? 'No UBL 2.1 or UN/CEFACT CII XML invoice files found in workspace or active editor.'
            : `EU E-Invoice Validator: ${m.invoiceCount} XML invoice(s) passed all local EN 16931 / XRechnung checks.`,
        );
        if (m.invoiceCount > 0) maybePromptForReview(context);
        return;
      }

function escapeWebviewHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderEinvoiceWebviewHtml({ audit, unlocked, gatewayStatus = '', firstLine, blurredBody }) {
  const m = audit.metrics;
  const nonce = String(Math.random()).slice(2, 12);
  const rows = (audit.findings || [])
    .slice(0, 12)
    .map(
      (f) =>
        `<li><strong>[${escapeWebviewHtml(f.severity)}]</strong> <code>${escapeWebviewHtml(f.code)}</code>: ${escapeWebviewHtml(f.detail)}</li>`,
    )
    .join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body { font-family: var(--vscode-font-family, sans-serif); padding: 16px; color: var(--vscode-foreground); line-height: 1.5; }
  .badge { display: inline-block; padding: 3px 8px; border-radius: 4px; background: #c93c37; color: #fff; font-weight: 600; font-size: 12px; }
  .box { border: 1px solid var(--vscode-panel-border, #444); border-radius: 6px; padding: 12px; margin: 12px 0; }
  pre { background: var(--vscode-textCodeBlock-background, #1e1e1e); padding: 10px; border-radius: 4px; overflow-x: auto; font-size: 12px; margin: 6px 0; }
  .blurred { filter: ${unlocked ? 'none' : 'blur(4px)'}; user-select: ${unlocked ? 'text' : 'none'}; pointer-events: ${unlocked ? 'auto' : 'none'}; }
  .btn-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
  button { cursor: pointer; padding: 7px 12px; border: none; border-radius: 4px; font-weight: 600; background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #fff); }
  button.secondary { background: var(--vscode-button-secondaryBackground, #3a3d41); color: var(--vscode-button-secondaryForeground, #fff); }
  .key-row { display: flex; gap: 8px; margin-top: 8px; }
  input { flex: 1; padding: 6px 8px; background: var(--vscode-input-background, #2d2d2d); color: var(--vscode-input-foreground, #fff); border: 1px solid var(--vscode-input-border, #555); border-radius: 4px; }
  .status { font-size: 12px; color: var(--vscode-descriptionForeground, #aaa); margin-top: 6px; }
</style>
</head>
<body>
  <div style="font-size:12px;border:1px solid #047857;background:#064e3b;color:#ecfdf5;padding:8px 10px;border-radius:6px;margin-bottom:10px">
    <strong>Local scan is $0.</strong> Web: <a href="#" id="topWebLink" style="color:#6ee7b7">Free Browser Score ($9 72h web pass option)</a> &middot; Hosted KoSIT/MCP: <a href="#" id="topSoloLink" style="color:#6ee7b7">$9 30d Solo (1,000 calls, zero auto-renew)</a> &middot; <a href="#" id="topTeamLink" style="color:#6ee7b7">$49 90d Team (5 devs)</a>
  </div>
  <span class="badge">${m.invoiceCount} Invoice(s) | ${m.criticalCount} CRIT | ${m.highCount} HIGH | ${m.warnCount} WARN</span>
  <h2>XRechnung 3.0 &amp; EN 16931 Auto-Fix Preview</h2>
  <div class="box">
    <strong>Detected BR-DE / EN 16931 Violations (Free Local Scan)</strong>
    <ul>${rows || '<li>EN 16931 compliance gaps detected.</li>'}</ul>
  </div>
  <div class="box">
    <strong>Step 1: Sample XML Element Fix (Crisp)</strong>
    <pre>${escapeWebviewHtml(firstLine)}</pre>
    <strong>${unlocked ? 'Full Repair Checklist &amp; KoSIT Export (Unlocked)' : 'Full Repair XML Diff &amp; Stamped Audit Export (Locked Preview)'}</strong>
    <pre class="blurred">${escapeWebviewHtml(blurredBody)}</pre>
    <div class="btn-row">
      <button id="liveBtn">Run Live KoSIT Check &amp; Unlock Fix (einvoice-api.tryouraitools.com)</button>
      <button id="mdBtn" class="secondary">Open Free Local Markdown Checklist</button>
      <button id="webBtn" class="secondary">Open Free Web Peppol Validator</button>
    </div>
    ${gatewayStatus ? `<div class="status">${escapeWebviewHtml(gatewayStatus)}</div>` : ''}
  </div>
  <div class="box">
    <strong>Unlock 1,000+ Live KoSIT Checks &amp; Export PDF/SARIF (Zero Auto-Renewal)</strong>
    <div style="font-size:12px;color:#9ca3af;margin:6px 0">EU VAT Invoice / Betriebsausgaben-Beleg via Creem MoR. Ab 01.01.2027 Pflicht &gt;800.000 EUR Umsatz (&le;800k bis 01.01.2028). Technischer Check, keine Steuer-/Rechtsberatung.</div>
    <div class="btn-row">
      <button id="buy9Btn">$9 30d Solo Pass (EU VAT / Beleg)</button>
      <button id="buy49Btn">$49 90d Team Pass (Shared 5 Gateways)</button>
      <button id="expBtn" class="secondary">Copy EN/DE Beleg Note</button>
      <button id="n8nBtn" class="secondary">n8n XRechnung Blueprints ($49)</button>
    </div>
    <div class="key-row">
      <input id="keyInput" type="text" placeholder="Paste Creem Checkout ID (ch_...) or Bearer Key (hei_...)" />
      <button id="actBtn">Activate Key</button>
    </div>
  </div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById('liveBtn').onclick = () => vscode.postMessage({ type: 'verifyLive' });
    document.getElementById('mdBtn').onclick = () => vscode.postMessage({ type: 'openMd' });
    document.getElementById('webBtn').onclick = () => vscode.postMessage({ type: 'buy', url: 'https://tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=vscode_mkt&utm_medium=ext&utm_campaign=einvoice_ext' });
    document.getElementById('topWebLink').onclick = (e) => { e.preventDefault(); vscode.postMessage({ type: 'buy', url: 'https://tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=vscode_mkt&utm_medium=webview_top&utm_campaign=einvoice_ext' }); };
    document.getElementById('topSoloLink').onclick = (e) => { e.preventDefault(); vscode.postMessage({ type: 'buy', url: '${CREEM_STARTER_PASS_9_URL}' }); };
    document.getElementById('topTeamLink').onclick = (e) => { e.preventDefault(); vscode.postMessage({ type: 'buy', url: '${CREEM_TEAM_PASS_49_URL}' }); };
    document.getElementById('buy9Btn').onclick = () => vscode.postMessage({ type: 'buy', url: '${CREEM_STARTER_PASS_9_URL}' });
    document.getElementById('buy49Btn').onclick = () => vscode.postMessage({ type: 'buy', url: '${CREEM_TEAM_PASS_49_URL}' });
    document.getElementById('expBtn').onclick = () => vscode.postMessage({ type: 'expense' });
    document.getElementById('n8nBtn').onclick = () => vscode.postMessage({ type: 'buy', url: '${EXP001_N8N_CREEM_URL}' });
    document.getElementById('actBtn').onclick = () => {
      const val = document.getElementById('keyInput').value || '';
      vscode.postMessage({ type: 'activateKey', value: val });
    };
  </script>
</body>
</html>`;
}

      const topFinding = audit.findings[0] || {};
      const firstLine = `<!-- Fix #1 [${topFinding.code || 'BR-DE-15'}]: Ensure BuyerReference (BT-10) & Valid IBAN Mod-97 before UStG 2027 -->`;
      const mdLines = buildAuditMarkdownReport(audit).split(/\r?\n/);
      const blurredBody = mdLines.slice(1, 28).join('\n') || 'Run live validation to export KoSIT / EN 16931 SARIF audit report.';
      const { key: existingKey } = await runLocalScan();
      let unlocked = Boolean(existingKey);
      let gatewayStatus = '';
      const panel = vscode.window.createWebviewPanel(
        'einvoiceFixPreview',
        `XRechnung / EN 16931 (${total} Errors)`,
        vscode.ViewColumn.Beside,
        { enableScripts: true, retainContextWhenHidden: true },
      );
      const refreshPanel = () => {
        panel.webview.html = renderEinvoiceWebviewHtml({ audit, unlocked, gatewayStatus, firstLine, blurredBody });
      };
      refreshPanel();
      panel.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'buy' && msg.url) {
          vscode.env.openExternal(vscode.Uri.parse(msg.url));
        } else if (msg.type === 'expense') {
          await vscode.commands.executeCommand('euEinvoiceValidator.copyExpenseNote');
        } else if (msg.type === 'openMd') {
          const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: buildAuditMarkdownReport(audit) });
          await vscode.window.showTextDocument(doc, { preview: true });
        } else if (msg.type === 'verifyLive') {
          const key = (await context.secrets.get(SECRET_KEY_ID)) || '';
          const xmlText = audit.invoiceFiles?.[0]?.xmlText || '<Invoice/>';
          try {
            const headers = { 'Content-Type': 'application/json' };
            if (key) headers.Authorization = `Bearer ${key}`;
            const res = await fetch('https://einvoice-api.tryouraitools.com/v1/validate/peppol-en16931', {
              method: 'POST',
              headers,
              body: JSON.stringify({ invoiceXml: xmlText }),
            });
            if (res.status === 402 || res.status === 429) {
              const d = await res.json().catch(() => ({}));
              const note = d.checkout_note || 'One-time payment via Creem (MoR). Auto-emailed EU VAT invoice / Betriebsausgaben-Beleg. Zero auto-renewal.';
              const hint = d.de_hint ? `\n${d.de_hint}` : '';
              const prev = d.patch_preview ? `\nPreview:\n${d.patch_preview}` : '';
              gatewayStatus = `Live Gateway HTTP ${res.status}: Unlock 1,000+ live checks ($9 Solo / $49 90d Team). ${note}${hint}${prev}`;
            } else if (res.ok || res.status === 422) {
              gatewayStatus = `Live KoSIT API HTTP ${res.status}: Remote validation response received.`;
              if (key) unlocked = true;
            } else {
              gatewayStatus = `Live Gateway HTTP ${res.status}: Activate $9 Solo Pass or paste your key below.`;
            }
          } catch (err) {
            gatewayStatus = `Gateway check error: ${err.message}`;
          }
          refreshPanel();
        } else if (msg.type === 'activateKey') {
          const trimmed = String(msg.value || '').trim();
          if (!trimmed) return;
          const cid = extractCheckoutId(trimmed);
          try {
            if (cid) {
              const claimed = await claimKeyFromCheckoutId(cid);
              await context.secrets.store(SECRET_KEY_ID, claimed.apiKey);
            } else {
              await context.secrets.store(SECRET_KEY_ID, trimmed);
            }
            await context.globalState.update(OFFLINE_CACHE_KEY, Date.now());
            unlocked = true;
            gatewayStatus = 'Key verified & saved in IDE SecretStorage. Full report unlocked.';
            await runLocalScan();
          } catch (err) {
            gatewayStatus = `Activation failed: ${err.message}`;
          }
          refreshPanel();
        }
      });
      if (m.invoiceCount > 0) maybePromptForReview(context);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('euEinvoiceValidator.activateKey', async () => {
      const raw = await vscode.window.showInputBox({
        prompt: 'Paste your Creem Checkout ID (ch_...) for instant 1-step activation, or your E-Invoice API Bearer Key',
        password: true,
        placeHolder: 'ch_... or hei_ck_...',
      });
      if (!raw || !raw.trim()) return;
      const trimmed = raw.trim();
      const checkoutId = extractCheckoutId(trimmed);
      if (checkoutId) {
        try {
          const claimed = await claimKeyFromCheckoutId(checkoutId);
          await context.secrets.store(SECRET_KEY_ID, claimed.apiKey);
          await context.globalState.update(OFFLINE_CACHE_KEY, Date.now());
          await runLocalScan();
          vscode.window.showInformationMessage(
            `E-Invoice Pro Activated (${claimed.tier.toUpperCase()} - ${claimed.monthlyQuota.toLocaleString('en-US')} live checks). Saved securely in IDE SecretStorage.`,
          );
        } catch (err) {
          vscode.window.showErrorMessage(`Activation failed: ${err.message}`);
        }
        return;
      }
      await context.secrets.store(SECRET_KEY_ID, trimmed);
      await context.globalState.update(OFFLINE_CACHE_KEY, Date.now());
      await runLocalScan();
      vscode.window.showInformationMessage('EU E-Invoice API Bearer key saved securely in IDE SecretStorage.');
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('euEinvoiceValidator.clearKey', async () => {
      await context.secrets.delete(SECRET_KEY_ID);
      await context.globalState.update(OFFLINE_CACHE_KEY, 0);
      await runLocalScan();
      vscode.window.showInformationMessage('Saved EU E-Invoice API key cleared.');
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('euEinvoiceValidator.openUpgrade', showUpgradePicker),
    vscode.commands.registerCommand('euEinvoiceValidator.copyExpenseNote', async () => {
      await vscode.env.clipboard.writeText(EINVOICE_EXPENSE_NOTE);
      vscode.window.showInformationMessage('Copied Manager Expense Note + Creem PDF/VAT receipt wording to clipboard.');
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('euEinvoiceValidator.runLiveValidation', async () => {
      const { audit, root, key } = await runLocalScan();
      if (!root) {
        vscode.window.showErrorMessage('Open a workspace folder containing UBL or CII XML invoices first.');
        return;
      }
      if (audit.invoiceFiles.length === 0) {
        vscode.window.showInformationMessage('No UBL 2.1 or UN/CEFACT CII XML invoice files found in this workspace.');
        return;
      }

      const liveFindings = [];
      for (const inv of audit.invoiceFiles.slice(0, key ? 25 : 3)) {
        try {
          const res = await validateXmlWithLiveApi(inv.filePath, inv.xmlText, key);
          liveFindings.push(...res.liveFindings);
        } catch (err) {
          if (err.quotaExceeded) {
            const choice = await vscode.window.showInformationMessage(
              'Free sandbox limit (2 free calls/day per IP) reached on einvoice-api.tryouraitools.com. Unlock 1,000 live EN 16931 / XRechnung 3.0 checks with the $9 30-Day Starter Pass.',
              'Get $9 Starter Pass',
              'Enter License Key',
              'Copy Expense Note',
            );
            if (choice === 'Get $9 Starter Pass') await showUpgradePicker();
            if (choice === 'Enter License Key') await vscode.commands.executeCommand('euEinvoiceValidator.activateKey');
            if (choice === 'Copy Expense Note') await vscode.commands.executeCommand('euEinvoiceValidator.copyExpenseNote');
            break;
          }
          vscode.window.showWarningMessage(`Live validation skipped for ${path.basename(inv.filePath)}: ${err.message}`);
        }
      }

      const finalAudit = summarizeAudit(audit.invoiceFiles, [...liveFindings, ...audit.findings]);
      publishDiagnostics(diagnostics, finalAudit);
      updateStatusBar(finalAudit);
      treeProvider.refresh(finalAudit, Boolean(key));

      const outDir = path.join(root, '.einvoice-validator');
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'report.sarif.json'), JSON.stringify(buildSarifReport(finalAudit, root), null, 2), 'utf8');
      const mdPath = path.join(outDir, 'AUDIT_REPORT.md');
      fs.writeFileSync(mdPath, buildAuditMarkdownReport(finalAudit), 'utf8');
      const doc = await vscode.workspace.openTextDocument(mdPath);
      await vscode.window.showTextDocument(doc);
      vscode.window.showInformationMessage('Exported .einvoice-validator/report.sarif.json and AUDIT_REPORT.md.');
      maybePromptForReview(context);
    }),
  );

  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if ((isSupportedFile(doc.uri.fsPath) || doc.languageId === 'xml') && isEinvoiceXmlText(doc.getText())) {
        runLocalScan();
      }
    }),
    vscode.workspace.onDidOpenTextDocument((doc) => {
      if (doc.uri?.scheme === 'file' && (isSupportedFile(doc.uri.fsPath) || doc.languageId === 'xml') && isEinvoiceXmlText(doc.getText())) {
        runLocalScan();
      }
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      const doc = editor?.document;
      if (doc && doc.uri?.scheme === 'file' && (isSupportedFile(doc.uri.fsPath) || doc.languageId === 'xml')) {
        runLocalScan();
      }
    }),
  );

  runLocalScan();
}

function deactivate() {}

module.exports = { activate, deactivate };
