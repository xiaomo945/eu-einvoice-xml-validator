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
const OPEN_VSX_REVIEW_URL = 'https://open-vsx.org/extension/flyinghippo/eu-einvoice-xml-validator/reviews';
const VSCODE_REVIEW_URL = 'https://marketplace.visualstudio.com/items?itemName=flyinghippo.eu-einvoice-xml-validator&ssr=false#review-details';
const EINVOICE_EXPENSE_NOTE =
  'Subject: Compliance Approval - EU E-Invoice & XRechnung Validator ($9 Pass / $49/mo Creem VAT Receipt)\n\nHi Manager,\nGermany 2027 § 14 UStG E-Rechnung rules mandate EN 16931 / XRechnung 3.0 compliance. Can I expense the $9 30-Day Starter Pass (1,000 live KoSIT/EN 16931 checks) or $49/mo Pro via Creem? Instant PDF/VAT receipt included.';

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
        this.hasProKey ? 'Tier: PRO API ACTIVE' : 'Tier: FREE (Local + 3/day Live EN 16931)',
        this.hasProKey ? 'Click to update Pro key' : 'Unlock $9 Pass or $49/mo',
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
      { label: 'Starter Monthly Pro ($49/mo via Creem)', description: '10,000 live validations/mo + CI/CD automation', url: CREEM_PRO_49_URL },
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

      const pick = await vscode.window.showQuickPick(
        [
          {
            label: `$(eye) Preview EN 16931 / XRechnung 3.0 Fix Checklist (${total} error${total === 1 ? '' : 's'})`,
            description: 'Local repair checklist for BT-10, BR-DE-2, IBAN Mod-97 & BR-CO-15',
            action: 'preview',
          },
          {
            label: '$(cloud) Run Live German KoSIT / Peppol API Check (3 free/day)',
            description: 'einvoice-api.tryouraitools.com ($9/30d Starter Pass for 1,000 checks)',
            action: 'live',
          },
          {
            label: '$(globe) Open Free Browser Peppol & XRechnung Validator',
            description: 'tryouraitools.com/tools/peppol-en16931-xml-validator/',
            action: 'web',
          },
          {
            label: '$(key) Unlock $9 Starter Pass (1,000 checks) or Enter ch_... Key',
            description: 'Instant Creem PDF/VAT receipt, 1-field activation',
            action: 'upgrade',
          },
          {
            label: '$(note) Copy 60s Manager Expense Note',
            description: 'Company card reimbursement wording + Creem VAT receipt',
            action: 'expense',
          },
        ],
        {
          placeHolder: `EU E-Invoice: ${m.invoiceCount} invoice(s) | ${m.criticalCount} CRIT, ${m.highCount} HIGH - Choose action`,
        },
      );
      if (!pick) return;
      if (pick.action === 'preview') {
        const doc = await vscode.workspace.openTextDocument({
          language: 'markdown',
          content: buildAuditMarkdownReport(audit),
        });
        await vscode.window.showTextDocument(doc, { preview: true });
      } else if (pick.action === 'live') {
        await vscode.commands.executeCommand('euEinvoiceValidator.runLiveValidation');
      } else if (pick.action === 'web') {
        vscode.env.openExternal(
          vscode.Uri.parse('https://tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext'),
        );
      } else if (pick.action === 'upgrade') {
        await showUpgradePicker();
      } else if (pick.action === 'expense') {
        await vscode.commands.executeCommand('euEinvoiceValidator.copyExpenseNote');
      }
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
              'Free sandbox limit (3/day) reached on einvoice-api.tryouraitools.com. Unlock 1,000 live EN 16931 / XRechnung 3.0 checks with the $9 30-Day Starter Pass.',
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
