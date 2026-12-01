import * as vscode from 'vscode';
import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  Item, ValidateOutput, downloadedUrl, explainFailure, itemsFromJing, itemsFromValidate, underline, aboutDetail, REPOSITORY, parseOutput, installerPython, choosePython, jingCommand,
  installerHome, setupCommand, setupReason, SETUP_CAUSES,
} from './parse';

let diagnostics: vscode.DiagnosticCollection;
let output: vscode.OutputChannel;
let extensionRoot: string;
let extensionVersion = '?';

/** Processes of the run in flight for each document, so a newer run can
 *  cancel an older one. */
const running = new Map<string, Set<ChildProcess>>();
const generation = new Map<string, number>();
let jingMissingLogged = false;
/** The interpreter notification is shown once until the settings change,
 *  not on every save. */
let interpreterNotified = false;

/** Last validation outcome per document, shown in the status bar for the
 *  active editor (so a clean result is visible too, not just problems). */
type Outcome =
  | { state: 'running' }
  | { state: 'done'; errors: number; warnings: number; infos: number; relaxng: boolean; at: Date }
  | { state: 'failed'; message: string; at: Date };
const outcomes = new Map<string, Outcome>();
let statusItem: vscode.StatusBarItem;

/** The step-by-step setup instructions (the README's "Before you start"). */
const SETUP_GUIDE = 'https://github.com/nivaca/py-schematron-vscode#before-you-start';
const openSetupGuide = () => vscode.env.openExternal(vscode.Uri.parse(SETUP_GUIDE));

/** Pending "validate after typing" timers, per document. */
const changeTimers = new Map<string, NodeJS.Timeout>();

function clearChangeTimer(key: string) {
  const t = changeTimers.get(key);
  if (t) { clearTimeout(t); changeTimers.delete(key); }
}

interface RunResult { code: number | null; stdout: string; stderr: string; spawnError?: NodeJS.ErrnoException }

/** The Python that runs py-schematron.py: schematron.pythonPath, or else
 *  the one py-schematron's installer made, or else python3. */
const pythonOf = (c: vscode.WorkspaceConfiguration) =>
  choosePython(c.get<string>('pythonPath'), installerPython(process.platform, os.homedir(), process.env),
               fs.existsSync, process.platform);

const cfg = (doc: vscode.TextDocument) =>
  vscode.workspace.getConfiguration('schematron', doc.uri);

export function activate(context: vscode.ExtensionContext) {
  extensionRoot = context.extensionPath;
  extensionVersion = context.extension.packageJSON.version ?? '?';
  diagnostics = vscode.languages.createDiagnosticCollection('schematron');
  output = vscode.window.createOutputChannel('Schematron');
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.name = 'Schematron';
  statusItem.command = 'schematron.showOutput';

  context.subscriptions.push(
    diagnostics,
    output,
    statusItem,
    vscode.window.onDidChangeActiveTextEditor(() => updateStatus()),
    vscode.commands.registerCommand('schematron.validate', () => {
      const doc = vscode.window.activeTextEditor?.document;
      if (doc) { void validate(doc, true); }
    }),
    vscode.commands.registerCommand('schematron.clear', () => diagnostics.clear()),
    vscode.commands.registerCommand('schematron.showOutput', () => output.show()),
    vscode.commands.registerCommand('schematron.selectInterpreter', chooseInterpreter),
    vscode.commands.registerCommand('schematron.refreshSchema', refreshSchema),
    vscode.commands.registerCommand('schematron.setupGuide', openSetupGuide),
    vscode.commands.registerCommand('schematron.setup', setup),
    vscode.commands.registerCommand('schematron.about', about),
    vscode.commands.registerCommand('schematron.goToRule', goToRule),
    vscode.languages.registerCodeActionsProvider({ language: 'xml' }, ruleActions),
    vscode.workspace.onDidOpenTextDocument(doc => {
      if (cfg(doc).get<boolean>('validateOnOpen')) { void validate(doc, false); }
    }),
    vscode.workspace.onDidSaveTextDocument(doc => {
      clearChangeTimer(doc.uri.toString());
      if (cfg(doc).get<boolean>('validateOnSave')) { void validate(doc, false); }
    }),
    vscode.workspace.onDidChangeTextDocument(e => {
      const doc = e.document;
      if (!e.contentChanges.length || doc.uri.scheme !== 'file' || doc.languageId !== 'xml') { return; }
      const c = cfg(doc);
      if (!c.get<boolean>('validateOnChange')) { return; }
      // Wait until typing pauses; every change restarts the wait.
      const key = doc.uri.toString();
      clearChangeTimer(key);
      changeTimers.set(key, setTimeout(() => {
        changeTimers.delete(key);
        void validate(doc, false);
      }, Math.max(c.get<number>('changeDelayMs') ?? 500, 100)));
    }),
    vscode.workspace.onDidCloseTextDocument(doc => {
      clearChangeTimer(doc.uri.toString());
      cancel(doc.uri.toString());
      outcomes.delete(doc.uri.toString());
      diagnostics.delete(doc.uri);
      updateStatus();
    }),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration('schematron')) { return; }
      jingMissingLogged = false;
      interpreterNotified = false;
      revalidateOpen();
    }),
  );

  for (const doc of vscode.workspace.textDocuments) {
    if (cfg(doc).get<boolean>('validateOnOpen')) { void validate(doc, false); }
  }
}

/** Re-validate open XML documents that already have results (or are
 *  candidates), e.g. after a settings change. */
function revalidateOpen() {
  for (const doc of vscode.workspace.textDocuments) {
    void validate(doc, false);
  }
}

export function deactivate() {
  for (const key of changeTimers.keys()) { clearChangeTimer(key); }
  for (const key of running.keys()) { cancel(key); }
}

function cancel(key: string) {
  for (const p of running.get(key) ?? []) { p.kill(); }
  running.delete(key);
}

function run(cmd: string, args: string[], cwd: string, key: string,
             timeoutMs: number): Promise<RunResult> {
  return new Promise(resolve => {
    output.appendLine(`$ ${[cmd, ...args].map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
    const p = spawn(cmd, args, { cwd });
    const procs = running.get(key) ?? new Set();
    procs.add(p);
    running.set(key, procs);
    let stdout = '', stderr = '';
    const timer = setTimeout(() => {
      stderr += `\nTimed out after ${timeoutMs / 1000}s.`;
      p.kill();
    }, timeoutMs);
    p.stdout.on('data', d => { stdout += d; });
    p.stderr.on('data', d => { stderr += d; });
    const done = (r: RunResult) => {
      clearTimeout(timer);
      procs.delete(p);
      if (stderr.trim()) { output.appendLine(stderr.trimEnd()); }
      resolve(r);
    };
    p.on('error', (e: NodeJS.ErrnoException) => done({ code: null, stdout, stderr, spawnError: e }));
    p.on('close', code => done({ code, stdout, stderr }));
  });
}

function shouldValidate(doc: vscode.TextDocument, manual: boolean): boolean {
  if (doc.uri.scheme !== 'file' || doc.languageId !== 'xml') { return false; }
  if (manual || cfg(doc).get<string>('schema')) { return true; }
  // Auto-detection needs an xml-model PI; skip other XML files silently.
  return doc.getText().includes('<?xml-model');
}

function resolveSetting(doc: vscode.TextDocument, p: string): string {
  if (!p || path.isAbsolute(p)) { return p; }
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
  return path.resolve(folder ? folder.uri.fsPath : path.dirname(doc.uri.fsPath), p);
}

/** Validates `doc` and shows the results. `refresh` re-downloads a remote
 *  schema first (py-schematron.py --refresh). Returns py-schematron.py's run, or
 *  undefined when the document was skipped or a newer run superseded it. */
async function validate(doc: vscode.TextDocument, manual: boolean,
                        refresh = false): Promise<RunResult | undefined> {
  if (!shouldValidate(doc, manual)) { return; }
  const key = doc.uri.toString();
  cancel(key);
  const gen = (generation.get(key) ?? 0) + 1;
  generation.set(key, gen);

  const c = cfg(doc);
  const file = doc.uri.fsPath;
  const cwd = path.dirname(file);
  const timeoutMs = (c.get<number>('timeoutSeconds') ?? 120) * 1000;
  const python = pythonOf(c);
  const validator = resolveSetting(doc, c.get<string>('validatorPath') ?? '')
    || path.join(extensionRoot, 'validator', 'py-schematron.py');
  const schema = resolveSetting(doc, c.get<string>('schema') ?? '');
  const schemaFlag = { rng: '-r', sch: '-s', odd: '-o' }[c.get<string>('schemaType') ?? 'rng'] ?? '-r';

  setOutcome(key, { state: 'running' });
  let failedMessage: string | undefined;
  // Unsaved edits: validate the editor's text from a private temporary copy
  // (never next to the user's file); --as makes py-schematron.py resolve relative
  // xml-model hrefs and report as if it were the real file.
  let tmpDir: string | undefined;
  let input = file;
  if (doc.isDirty) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schematron-'));
    input = path.join(tmpDir, path.basename(file));
    fs.writeFileSync(input, doc.getText(), 'utf8');
  }
  try {
    const args = [validator, '--json', ...(refresh ? ['--refresh'] : []),
                  ...(schema ? [schemaFlag, schema] : []),
                  ...(tmpDir ? ['--as', file] : []), input];
    const r = await run(python, args, cwd, key, timeoutMs);
    if (generation.get(key) !== gen) { return; }        // superseded

    let items: Item[];
    let parsed: ValidateOutput | undefined;
    if (r.spawnError) {
      const msg = `Could not run the Python interpreter "${python}" ` +
        `(${r.spawnError.code ?? r.spawnError.message}). Install saxonche and lxml with the ` +
        `command "Schematron: Install saxonche and lxml…", or set schematron.pythonPath to a ` +
        `Python that has them (Schematron: Setup Guide).`;
      items = [failure(msg)];
      failedMessage = msg;
      void notifyInterpreter(msg);
    } else {
      const out = parseOutput(r.stdout);
      if (out && 'report' in out) {
        parsed = out.report;
        items = itemsFromValidate(parsed, file);
      } else if (out) {                              // its own fatal error
        items = [failure(out.error)];
        failedMessage = out.error;
      } else {
        const f = explainFailure(r.stderr, python);
        items = [failure(f.message)];
        failedMessage = f.message;
        if (f.interpreter) { void notifyInterpreter(f.message); }
      }
    }

    let relaxngRan = false;
    // On text that is not well-formed jing still runs: its errors before the
    // fatal one often pinpoint the typo ("element notde not allowed"); only
    // its fatal error is dropped, as py-schematron.py already reported it.
    const malformed = parsed?.documents.some(d => d.error) ?? false;
    if (parsed?.source.type === 'rng' && c.get<boolean>('relaxng.enabled')) {
      const rItems = await relaxng(doc, parsed.source.path, input, cwd, key, timeoutMs, malformed);
      if (generation.get(key) !== gen) { return; }
      relaxngRan = rItems !== null;
      items.push(...(rItems ?? []));
    }

    diagnostics.set(doc.uri, items.map(i => toDiagnostic(doc, i)));
    const count = (s: Item['severity']) => items.filter(i => i.severity === s).length;
    setOutcome(key, failedMessage !== undefined
      ? { state: 'failed', message: failedMessage, at: new Date() }
      : { state: 'done', errors: count('error'), warnings: count('warning'),
          infos: count('info'), relaxng: relaxngRan, at: new Date() });
    return r;
  } finally {
    if (tmpDir) { fs.rmSync(tmpDir, { recursive: true, force: true }); }
  }
}

function setOutcome(key: string, o: Outcome) {
  outcomes.set(key, o);
  updateStatus();
}

/** Status bar item for the active editor's document: spinner while running,
 *  a check mark when clean, counts when there are problems. Hidden for
 *  documents the extension does not validate. */
function updateStatus() {
  const doc = vscode.window.activeTextEditor?.document;
  const o = doc && outcomes.get(doc.uri.toString());
  if (!o) { statusItem.hide(); return; }
  statusItem.backgroundColor = undefined;
  const click = '\n\nClick to show the Schematron output.';
  const time = (d: Date) => d.toLocaleTimeString();
  if (o.state === 'running') {
    statusItem.text = '$(sync~spin) Schematron';
    statusItem.tooltip = 'Validating…';
  } else if (o.state === 'failed') {
    statusItem.text = '$(alert) Schematron: failed';
    statusItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    statusItem.tooltip = `Validation could not run (${time(o.at)}):\n${o.message}${click}`;
  } else {
    const layers = o.relaxng ? 'Schematron and RelaxNG' : 'Schematron';
    const n = o.errors + o.warnings + o.infos;
    if (n === 0) {
      statusItem.text = '$(check) Schematron';
      statusItem.tooltip = `Valid: no ${layers} problems (checked ${time(o.at)}).${click}`;
    } else {
      statusItem.text = `$(${o.errors ? 'error' : 'warning'}) Schematron: ${n}`;
      const parts = [[o.errors, 'error'], [o.warnings, 'warning'], [o.infos, 'info']]
        .filter(([k]) => k).map(([k, w]) => `${k} ${w}${k === 1 ? '' : 's'}`);
      statusItem.tooltip = `${parts.join(', ')} (${layers}, checked ${time(o.at)}). ` +
        `See the Problems panel.${click}`;
    }
  }
  statusItem.show();
}

async function relaxng(doc: vscode.TextDocument, rng: string, file: string,
                       cwd: string, key: string, timeoutMs: number,
                       dropFatal = false): Promise<Item[] | null> {
  const [jing, ...first] = jingCommand(cfg(doc).get<string>('jingPath'), process.env);
  const r = await run(jing, [...first, rng, file], cwd, key, timeoutMs);
  if (r.spawnError) {
    if (!jingMissingLogged) {
      jingMissingLogged = true;
      output.appendLine(`jing not found (${[jing, ...first].join(' ')}); RelaxNG layer skipped. ` +
        `Install jing, or set schematron.jingPath to jing or to a jing.jar (with Java), ` +
        `or disable schematron.relaxng.enabled.`);
    }
    return null;                                    // layer did not run
  }
  // jing: 0 valid, 1 invalid; anything else is an environment error.
  if (r.code !== null && r.code > 1) {
    return [{ line: -1, severity: 'warning', source: 'RelaxNG',
              message: `jing failed (exit ${r.code}): ${(r.stderr || r.stdout).trim().split('\n').pop()}` }];
  }
  return itemsFromJing(r.stdout + '\n' + r.stderr, file, dropFatal);
}

export type RefreshResult =
  | { status: 'refreshed'; url: string }
  | { status: 'local' | 'failed' | 'no-document' };

/** Schematron: Refresh Schema. Re-downloads the active document's remote
 *  schema (the cached copy is otherwise kept forever), which also
 *  regenerates the harvested rules, then re-validates every open file, as
 *  others may share the schema. A local schema needs no refresh: changes
 *  to it are picked up automatically. Returns the outcome (used by tests). */
async function refreshSchema(): Promise<RefreshResult> {
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc || doc.languageId !== 'xml' || doc.uri.scheme !== 'file') {
    vscode.window.showWarningMessage('Schematron: open the XML document whose schema you want to refresh.');
    return { status: 'no-document' };
  }
  const name = path.basename(doc.uri.fsPath);
  const r = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Schematron: refreshing the schema of ${name}…` },
    () => validate(doc, true, true));
  const out = r && !r.spawnError ? parseOutput(r.stdout) : undefined;
  if (!r || !out || !('report' in out)) {
    vscode.window.showErrorMessage(
      'Schematron: the schema could not be refreshed. See the status bar or Schematron: Show Output.');
    return { status: 'failed' };
  }
  const url = downloadedUrl(out.report, r.stderr);
  if (!url) {
    vscode.window.showInformationMessage(
      `Schematron: the schema of ${name} is a local file, so there is nothing to download; ` +
      `changes to it are picked up automatically.`);
    return { status: 'local' };
  }
  for (const other of vscode.workspace.textDocuments) {
    if (other !== doc) { void validate(other, false); }
  }
  vscode.window.showInformationMessage(`Schematron: schema refreshed from ${url}`);
  return { status: 'refreshed', url };
}

async function notifyInterpreter(message: string) {
  if (interpreterNotified) { return; }
  interpreterNotified = true;
  const install = 'Install Automatically…', guide = 'Setup Guide', choose = 'Choose Interpreter…',
        settings = 'Open Settings';
  const pick = await vscode.window.showErrorMessage(`Schematron: ${message}`, install, guide, choose,
                                                    settings);
  if (pick === install) {
    await setup();
  } else if (pick === guide) {
    await openSetupGuide();
  } else if (pick === choose) {
    await chooseInterpreter();
  } else if (pick === settings) {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'schematron.pythonPath');
  }
}

/** Lets the user pick a Python executable, checks that it can import
 *  saxonche and lxml, and saves it as the user-level schematron.pythonPath. */
async function chooseInterpreter() {
  const venvs = path.join(os.homedir(), '.venvs');
  const uris = await vscode.window.showOpenDialog({
    title: 'Python interpreter with saxonche and lxml',
    openLabel: 'Use This Interpreter',
    canSelectMany: false,
    defaultUri: vscode.Uri.file(venvs),
  });
  const python = uris?.[0]?.fsPath;
  if (!python) { return; }
  const r = await run(python, ['-c', 'import saxonche, lxml'], os.homedir(),
                      'interpreter-check', 30000);
  if (r.spawnError || r.code !== 0) {
    const why = r.spawnError
      ? `it could not be run (${r.spawnError.code ?? r.spawnError.message})`
      : 'it cannot import saxonche and lxml';
    const again = 'Choose Another…', guide = 'Setup Guide';
    const pick = await vscode.window.showErrorMessage(
      `Schematron: "${python}" was not saved because ${why}. ` +
      `Install them with: "${python}" -m pip install saxonche lxml, or use the command ` +
      `"Schematron: Install saxonche and lxml…".`, again, guide);
    if (pick === again) { await chooseInterpreter(); }
    if (pick === guide) { await openSetupGuide(); }
    return;
  }
  // Saving the setting triggers onDidChangeConfiguration, which re-validates.
  await vscode.workspace.getConfiguration('schematron')
    .update('pythonPath', python, vscode.ConfigurationTarget.Global);
  vscode.window.showInformationMessage(`Schematron: using ${python}`);
}

/** Lo que devuelve la orden de instalación (para las pruebas). */
interface SetupResult {
  status: 'installed' | 'overridden' | 'failed' | 'cancelled' | 'busy';
  python?: string;
  reason?: string;
}

let setupRunning = false;

/** Runs the installer, line by line into the output channel; it can be
 *  cancelled from the progress notification. */
function runInstaller(cmd: string, args: string[], cwd: string,
                      token: vscode.CancellationToken):
    Promise<{ code: number | null; text: string; spawnError?: NodeJS.ErrnoException; cancelled: boolean }> {
  return new Promise(resolve => {
    output.appendLine(`$ ${[cmd, ...args].map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
    const p = spawn(cmd, args, { cwd });
    let text = '', pending = '', cancelled = false;
    // pip escribe \r en sus barras de progreso: cada trozo, a líneas enteras
    const take = (d: Buffer | string) => {
      pending += d.toString().replace(/\r(?!\n)/g, '\n');
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const l of lines) { output.appendLine(l); text += l + '\n'; }
    };
    p.stdout.on('data', take);
    p.stderr.on('data', take);
    // (a slow PyPI can take minutes; more than 15 is a hang)
    const timer = setTimeout(() => { take('\nTimed out after 15 minutes.\n'); p.kill(); }, 15 * 60 * 1000);
    const sub = token.onCancellationRequested(() => { cancelled = true; p.kill(); });
    const done = (code: number | null, spawnError?: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      sub.dispose();
      if (pending) { output.appendLine(pending); text += pending; pending = ''; }
      resolve({ code, text, spawnError, cancelled });
    };
    p.on('error', (e: NodeJS.ErrnoException) => done(null, e));
    p.on('close', code => done(code));
  });
}

/** "Schematron: Install saxonche and lxml…": runs the copy of py-schematron's
 *  installer that comes with the extension, after asking, and then validates
 *  the open documents again with the Python it made. `options.yes` skips the
 *  question and `options.args` adds arguments for the installer (both for
 *  the tests). */
async function setup(options: { yes?: boolean; args?: string[] } = {}): Promise<SetupResult> {
  if (setupRunning) {
    vscode.window.showInformationMessage('Schematron: the installer is already running (see Output › Schematron).');
    return { status: 'busy' };
  }
  const home = installerHome(process.platform, os.homedir(), process.env);
  const installed = installerPython(process.platform, os.homedir(), process.env);
  if (!options.yes) {
    const install = 'Install';
    const pick = await vscode.window.showInformationMessage(
      'Schematron: install saxonche and lxml with py-schematron\'s installer?',
      { modal: true, detail:
        'The installer comes with the extension. It:\n' +
        '• looks for Python 3.15 or later on this computer (it does not install Python itself);\n' +
        `• makes a Python environment with saxonche and lxml in ${home}, with the latest ` +
        'release of py-schematron and the two TEI stylesheets that ODD schemas need;\n' +
        `• adds the commands ${process.platform === 'win32' ? 'py-schematron and py-schematron-all'
                                                          : 'py-schematron.py and py-schematron-all.py'} ` +
        'for the terminal.\n\n' +
        'It needs the internet (GitHub or Codeberg, and PyPI) and no administrator rights. ' +
        'Its messages appear in Output › Schematron. Running it again updates the installation.' },
      install);
    if (pick !== install) { return { status: 'cancelled' }; }
  }

  const [cmd, ...first] = setupCommand(process.platform, extensionRoot);
  output.show(true);
  output.appendLine('');
  output.appendLine(`Installing saxonche and lxml with py-schematron's installer, in ${home}`);
  setupRunning = true;
  let r;
  try {
    r = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, cancellable: true,
        title: 'Schematron: installing saxonche and lxml (see Output › Schematron)…' },
      // desde la carpeta del instalador, que siempre existe
      (_progress, token) => runInstaller(cmd, [...first, ...(options.args ?? [])],
                                         path.join(extensionRoot, 'installers'), token));
  } finally {
    setupRunning = false;
  }

  const showOutput = 'Show Output', guide = 'Setup Guide', again = 'Try Again';
  const afterFailure = async (pick: string | undefined) => {
    if (pick === showOutput) { output.show(); }
    if (pick === guide) { await openSetupGuide(); }
    if (pick === again) { await setup(); }
  };
  if (r.cancelled) {
    output.appendLine('The installation was cancelled.');
    vscode.window.showWarningMessage('Schematron: the installation of saxonche and lxml was cancelled.');
    return { status: 'cancelled' };
  }
  if (r.spawnError) {
    const reason = `${cmd} could not be started (${r.spawnError.code ?? r.spawnError.message})`;
    output.appendLine(`Schematron: ${reason}. Install saxonche and lxml by hand, as the Setup Guide explains.`);
    void vscode.window.showErrorMessage(
      `Schematron: ${reason}, so the installer could not run. Install saxonche and lxml by hand, ` +
      'as the Setup Guide explains.', guide, showOutput).then(afterFailure);
    return { status: 'failed', reason };
  }
  if (r.code !== 0 || !fs.existsSync(installed)) {
    const reason = r.code !== 0
      ? (setupReason(r.text) ?? 'it gave no message')
      : `it ended, but there is no ${installed}`;
    output.appendLine(`The installer failed (exit code ${r.code}): ${reason}`);
    output.appendLine(SETUP_CAUSES);
    void vscode.window.showErrorMessage(
      `Schematron: the installer failed (exit code ${r.code}): ${reason}`,
      showOutput, guide, again).then(afterFailure);
    return { status: 'failed', reason };
  }

  output.appendLine(`Done: saxonche and lxml are installed, with ${installed}.`);
  // un schematron.pythonPath puesto a mano tiene precedencia
  const setting = vscode.workspace.getConfiguration('schematron').get<string>('pythonPath');
  if (setting && setting !== installed) {
    output.appendLine(`schematron.pythonPath is still "${setting}", which takes precedence; ` +
                      'empty it to use the installed Python.');
    const use = 'Use the Installed Python';
    void vscode.window.showWarningMessage(
      `Schematron: saxonche and lxml are installed, but schematron.pythonPath is "${setting}", ` +
      `which takes precedence. Empty it to use ${installed}.`, use).then(async pick => {
      if (pick !== use) { return; }
      const c = vscode.workspace.getConfiguration('schematron');
      const where = c.inspect<string>('pythonPath');
      // vaciarlo donde esté puesto; el cambio de ajustes vuelve a validar
      if (where?.globalValue !== undefined) {
        await c.update('pythonPath', undefined, vscode.ConfigurationTarget.Global);
      }
      if (where?.workspaceValue !== undefined) {
        await c.update('pythonPath', undefined, vscode.ConfigurationTarget.Workspace);
      }
    });
    return { status: 'overridden', python: installed };
  }
  interpreterNotified = false;
  revalidateOpen();
  vscode.window.showInformationMessage(
    `Schematron: saxonche and lxml are installed (Python: ${installed}); the open documents are validated again.`);
  return { status: 'installed', python: installed };
}

/** Shows what the extension is (version, author, licence, repository) and
 *  what its py-schematron.py says of itself (`--about`), in a dialog with
 *  buttons to open the repository or copy the text. Returns the text (the
 *  dialog is not awaited), for the tests. */
async function about(): Promise<string> {
  const c = vscode.workspace.getConfiguration('schematron');
  const python = pythonOf(c);
  const validator = c.get<string>('validatorPath')
    || path.join(extensionRoot, 'validator', 'py-schematron.py');
  const r = await run(python, [validator, '--about'], os.homedir(), 'about', 30000);
  const program = r.spawnError
    ? `(The Python interpreter "${python}" could not be run: ` +
      `${r.spawnError.code ?? r.spawnError.message}. See schematron.pythonPath.)`
    : r.code === 0 ? r.stdout : `(${explainFailure(r.stderr, python).message})`;
  const detail = aboutDetail(extensionVersion, program);
  const open = 'Open Repository', copy = 'Copy Details';
  void vscode.window.showInformationMessage(`Schematron Validator ${extensionVersion}`,
                                            { modal: true, detail }, open, copy)
    .then(pick => {
      if (pick === open) { void vscode.env.openExternal(vscode.Uri.parse(REPOSITORY)); }
      if (pick === copy) { void vscode.env.clipboard.writeText(detail); }
    });
  return detail;
}

function failure(message: string): Item {
  return { line: -1, severity: 'error', source: 'Schematron', message };
}

const SEVERITY = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
};

function toDiagnostic(doc: vscode.TextDocument, i: Item): vscode.Diagnostic {
  const lineNo = Math.min(Math.max(i.line, 0), doc.lineCount - 1);
  const [start, end] = underline(doc.lineAt(lineNo).text, i.col);
  const range = new vscode.Range(lineNo, start, lineNo, end);
  const d = new vscode.Diagnostic(range, i.message, SEVERITY[i.severity]);
  d.source = i.source;
  if (i.code) { d.code = i.code; }
  if (i.rules?.length) {
    d.relatedInformation = i.rules.map(r => new vscode.DiagnosticRelatedInformation(
      new vscode.Location(vscode.Uri.file(r.file), new vscode.Position(Math.max((r.line ?? 1) - 1, 0), 0)),
      r.label));
  }
  return d;
}

/** The rules behind the Schematron diagnostics at a position: the related
 *  locations this extension gave them. */
function rulesAt(uri: vscode.Uri, pos: vscode.Position): vscode.DiagnosticRelatedInformation[] {
  return (diagnostics.get(uri) ?? [])
    .filter(d => d.source === 'Schematron' && d.range.contains(pos))
    .flatMap(d => d.relatedInformation ?? []);
}

/** Opens the schema at the rule of the Schematron error under the cursor
 *  (or, with several, the one picked). Returns the location opened, for
 *  the tests. */
async function goToRule(target?: vscode.Location): Promise<vscode.Location | undefined> {
  if (!target) {
    const editor = vscode.window.activeTextEditor;
    const found = editor ? rulesAt(editor.document.uri, editor.selection.active) : [];
    if (!found.length) {
      vscode.window.showInformationMessage(
        'Schematron: there is no Schematron error with a known rule under the cursor.');
      return undefined;
    }
    const pick = found.length === 1 ? found[0] : (await vscode.window.showQuickPick(
      found.map(r => ({ label: r.message, r })), { placeHolder: 'Which rule?' }))?.r;
    if (!pick) { return undefined; }
    target = pick.location;
  }
  const shown = await vscode.window.showTextDocument(target.uri, { preview: true });
  shown.selection = new vscode.Selection(target.range.start, target.range.start);
  shown.revealRange(target.range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  return target;
}

/** The lightbulb: "Go to the rule (smed-schema.xml, line 186)". */
const ruleActions: vscode.CodeActionProvider = {
  provideCodeActions(doc, range) {
    return rulesAt(doc.uri, range.start).map(r => {
      const a = new vscode.CodeAction(`Go to ${r.message.replace(/^The rule: /, 'the rule: ')}`,
                                      vscode.CodeActionKind.Empty);
      a.command = { command: 'schematron.goToRule', title: a.title, arguments: [r.location] };
      return a;
    });
  },
};
