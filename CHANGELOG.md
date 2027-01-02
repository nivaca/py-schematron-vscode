# Changelog

All notable changes to the Schematron Validator extension. Each version
bundles its own copy of `py-schematron.py`; its version is given where it
changed. The releases, with their `.vsix` files, are on
[GitHub](https://github.com/nivaca/py-schematron-vscode/releases); until
0.5.12 they were published in
[py-schematron](https://github.com/nivaca/py-schematron/releases).

## 0.14.1 — 2027-01-01 (py-schematron.py 2.11)

- The documentation was revised, in English and in Spanish: plainer wording,
  no contractions, and curly quotes in the Spanish.
- Its copy of `py-schematron.py` is that of 2.11, which works as 2.10.

## 0.14.0 — 2026-12-29 (py-schematron.py 2.10)

- Python 3.14 or later is enough (it was 3.15), for `py-schematron.py`, the
  installers that the extension runs and the release script.
- The Zenodo deposit holds the source of the tag as a `.zip`
  (`py-schematron-vscode-VERSION-source.zip`, made by `git archive`), with
  its signature, a signed `SHA256SUMS` and the public key; before, it was a
  `.tar.gz`. `dist/` no longer keeps a copy of it: the ZIP of the release,
  kept there, has the same files. `tools/zenodo.py` still takes a deposit
  with a `.tar.gz`, as older drafts have.
- The release script (`tools/release.py`) makes the tag with the address of
  the signing key as the tagger's, so that GitHub shows the tag as verified.

## 0.13.1 — 2026-12-01 (py-schematron.py 2.9)

- Releases are published on GitHub only; the Codeberg repository is no
  longer kept up to date. The About text, the setup dialog and its error
  message name GitHub only.

- The copy of py-schematron.py is that of py-schematron 2.9, and the
  copies of its installer, `tools/release.py` and `tools/zenodo.py` come
  from it too: the installer downloads from GitHub alone.

- The tests on Windows and macOS run only when the workflow is started by
  hand.

- The README's "Validating against an ODD" says that the setup command
  downloads the TEI stylesheets, which the extension then finds.

## 0.13.0 — 2026-12-01 (py-schematron.py 2.8)

- The copy of the installers comes from py-schematron with its new `--link`
  mode (for clones; the extension does not use it).

- **The command *Schematron: Install saxonche and lxml…* installs the
  two libraries.** The extension now carries a copy of py-schematron's
  installers (`installers/`, in the `.vsix`), and the command runs it,
  after asking: `install.sh` with `sh`, or `install.ps1` with PowerShell
  on Windows. It needs Python 3.15 or later and the internet. The error
  that says a library is missing offers it as its first button, *Install
  Automatically…*. While it works, a notification can cancel it, and all
  that the installer prints goes to Output › Schematron, line by line. If
  it fails, the error gives the installer's own reason (its last lines),
  and the output lists the common causes; if it works, the open documents
  are validated again, or a message says that `schematron.pythonPath`
  still names another Python, and offers to empty it. The README's
  "Before you start" explains it step by step, with a table of failures.
- The copy of py-schematron.py also finds the TEI stylesheets that the
  installer downloaded, so ODD schemas work after the installation.
- Four unit tests more (22), and an integration test that runs the real
  installer into a temporary home folder (`SCHEMATRON_IT_SETUP=1`).

- The copy of py-schematron.py agrees in number in its text report when
  there is one offender ("1 infracción", not "1 infracciones").

## 0.12.2 — 2026-11-27 (py-schematron.py 2.7)

- `tools/zenodo.py`: the description of the deposit is now the whole README
  of the tag, in HTML. The draft also gets the contributor (the project
  leader), the languages, the copyright, the repository on GitHub, the
  programming language and the development status, these last through
  Zenodo's records API (its deposit API does not take them). The token can
  be kept in the desktop keyring
  (`secret-tool store --label="Zenodo token" service zenodo`) instead of
  `$ZENODO_TOKEN`; `tools/zenodo.py check-token` says whether there is one.

- `tools/zenodo.py` prepares the deposit of a release for Zenodo. `collect`
  puts in `build/zenodo/` the tree of the tag as
  `py-schematron-vscode-VERSION-source.tar.gz`, with its signature, a signed
  `SHA256SUMS` of the deposit and the public key, and checks every signature
  with only that key (`--packages` adds the files of the release). `upload`
  sends it to Zenodo as a draft, a new version of the deposit if there is
  one already, and never publishes it. `tools/release.py` now collects the
  deposit after the tag and uploads it as a draft, unless `--no-zenodo`. The
  metadata are in `.zenodo.json`.
- `tools/zenodo.py`: the description of the deposit leaves out the line
  that points to the README in other languages and the Screenshots section,
  whose images Zenodo does not show.
- `tools/release.py` now publishes each release on Zenodo
  (`tools/zenodo.py upload --publish`), instead of leaving a draft;
  `--zenodo-draft` still leaves one. `tools/zenodo.py publish` publishes a
  draft already there (by default the one waiting with the project's title).
- `tools/release.py` makes the `.vsix`, its signature and `SHA256SUMS` in
  `build/release/` (`npm run package` puts it there too), and
  `tools/zenodo.py` the deposit in `build/zenodo/`; both are published from
  there and deleted at the end of the release. Only the `.vsix`, the zip
  of the source and the source archive of the deposit (`.tar.gz`) are kept
  in `dist/`, the newest of each, in place of older ones; the signatures
  and `SHA256SUMS` are not.
- Each release has a zip of the extension's source too,
  `py-schematron-vscode-v.VERSION.zip` (`git archive` of the tagged
  commit), signed and listed in `SHA256SUMS` like the `.vsix`.

## 0.12.1 — 2026-11-21 (py-schematron.py 2.7)

- `docs/THIRD-PARTY.md` (and `docs/THIRD-PARTY_es.md`, in Spanish): the
  open-source software the extension uses, and the licence of each: VS
  Code, Python, saxonche, lxml, jing, the TEI Stylesheets, and the npm
  packages and tools used to build and test it. None of it is in the
  `.vsix`.
- Carries py-schematron.py 2.7.

## 0.12.0 — 2026-11-19 (py-schematron.py 2.6)

- **jing on Windows.** `schematron.jingPath` can name a `jing.jar`, which
  the extension runs with Java (`java -jar`): Windows has no `jing`
  command, so the RelaxNG layer could not run there before. Its default is
  now empty, meaning `$JING`, or the `jing.jar` named by `$JING_JAR` (as
  `py-schematron-all` does), or the `jing` command; a value already set
  keeps working as before.
- Carries py-schematron.py 2.6.

## 0.11.1 — 2026-11-19 (py-schematron.py 2.2)

- The tests run on GitHub on Windows too at every push, and on macOS for
  each release, besides Linux: the unit tests and the extension inside a
  real VS Code. Two unit tests no longer assume Unix paths.
- Carries py-schematron.py 2.2.

## 0.11.0 — 2026-11-19 (py-schematron.py 2.1)

- **No Python to set up by hand.** py-schematron 2.1 has an installer for
  Linux, macOS and Windows that makes a Python environment with saxonche
  and lxml. While `schematron.pythonPath` is empty, now its default, the
  extension uses that environment's Python if it is installed, and
  `python3` otherwise. A path already set keeps working as before.
- The setup steps (*Before you start*) start with the installer; the
  manual virtual environment remains as an alternative. The error
  messages about Python point to the installer too.
- Carries py-schematron.py 2.1.

## 0.10.0 — 2026-11-19 (py-schematron.py 2.0)

- The program behind the extension is renamed **py-schematron** (it was
  py-xmlvalidate), and so is this repository: nivaca/py-schematron-vscode
  on Codeberg and GitHub; the old addresses redirect to it. The extension
  keeps its name, Schematron Validator (`NicolasVaughan.validate-schematron`),
  and its settings; the bundled program is now
  `validator/py-schematron.py`. If `schematron.validatorPath` points to a
  copy of the old `py-xmlvalidate.py`, point it to `py-schematron.py`.
- Carries py-schematron.py 2.0.

## 0.9.0 — 2026-11-19 (py-xmlvalidate.py 1.21)

- The extension no longer reads the program's Spanish messages on stderr:
  the program's fatal errors come from its JSON, word for word, and
  **Refresh Schema** learns of a download from the report's events. With
  an older `py-xmlvalidate.py` (named in `schematron.validatorPath`),
  stderr is still read as before.
- **Go to Rule.** Each Schematron error links to the assert or report
  that reported it, in the ODD or RelaxNG it came from (the file you edit,
  not the `.sch` made from it): under the error, in the hover and in the
  Problems panel. **Schematron: Go to Rule** and the lightbulb open it for
  the error under the cursor. A rule that failed to evaluate is linked the
  same way. Needs py-xmlvalidate.py 1.21, which says where each rule is.
- The tests run on GitHub every Monday too.

## 0.8.0 — 2026-11-18 (py-xmlvalidate.py 1.20)

- **Restricted Mode.** The extension declares what it does in a folder that
  is not trusted: it still validates, but it ignores the folder's own
  values for `schematron.pythonPath`, `schematron.validatorPath` and
  `schematron.jingPath`, so a downloaded folder cannot make it run a
  program of its choosing. VS Code shows this in the Restricted Mode
  dialog. Virtual workspaces are declared unsupported.
- The publishing workflow creates the extension's namespace on Open VSX the
  first time, so publishing there needs only the `OVSX_PAT` secret.
- Carries py-xmlvalidate.py 1.20, whose `-o` finds the TEI Stylesheets
  through `--stylesheets`, `TEI_STYLESHEETS` or ODD2RNG's configuration.
  **Schematron: About** shows which folder it uses.
- The unit tests run on GitHub at every push, and `tools/release.py` makes
  a release in one command.

## 0.7.0 — 2026-11-18 (py-xmlvalidate.py 1.19)

- **Schematron: About** shows what the extension is (its version, author,
  licence and repository) and what its `py-xmlvalidate.py` says of itself
  (the program's new `--about`: its version, and the Python and libraries
  it runs with), with buttons to open the repository or copy the details.

## 0.6.1 — 2026-11-18 (py-xmlvalidate.py 1.18)

- Carries py-xmlvalidate.py 1.18: variables (`<let>`) declared at schema or
  pattern level are evaluated with the document's root as context, as ISO
  Schematron says, and a rule that cannot be evaluated makes the program
  exit 3. The extension shows the same problems as before; schemas with
  variables at those levels now get the standard behaviour.

## 0.6.0 — 2026-11-18 (py-xmlvalidate.py 1.17)

- The extension has a repository of its own, py-xmlvalidate-vscode, which
  carries its own copy of `py-xmlvalidate.py`; packaging bundles that copy.
  Its history came along: each version has its tag, `vVERSION`. The
  extension's name and ID (NicolasVaughan.validate-schematron) and its
  settings do not change.
- *Setup Guide* opens this repository's README.

## 0.5.12 — 2026-11-17 (py-xmlvalidate.py 1.16)

- Faster again on large documents: py-xmlvalidate.py 1.16 evaluates each
  rule in one call for all the elements it applies to, instead of one call
  per element. A 26,000-line edition went from 11.5 s to 1.9 s (measured
  back to back on the same machine). The results are the same.

## 0.5.11 — 2026-11-17 (py-xmlvalidate.py 1.15)

- Faster checks of large documents: py-xmlvalidate.py 1.15 evaluates all
  the tests of a rule together, computing the rule's variables once per
  element instead of once per test. A 26,000-line edition is now checked
  in about 3.5 s instead of 13.9 s, which matters most while you type.
  The results are the same.

## 0.5.10 — 2026-11-17 (py-xmlvalidate.py 1.13)

- The bundled script takes the project's name: **py-xmlvalidate.py** (it
  was xmlvalidate.py). If you set `schematron.validatorPath` to your own
  copy of the script, point it to `py-xmlvalidate.py`. The extension's
  name, ID and title stay the same.

## 0.5.9 — 2026-11-17

- The extension's title names the project: *Schematron Validator
  (py-xmlvalidate)*. Its name and its ID, `NicolasVaughan.validate-schematron`,
  stay the same, so it updates as usual.
- The README names the project py-xmlvalidate, whose program is
  `xmlvalidate.py`, and the release zip it mentions is now
  `py-xmlvalidate-v.*.zip`.

## 0.5.8 — 2026-11-17 (xmlvalidate.py 1.12)

- The bundled script is renamed **xmlvalidate.py** (it was validate.py),
  to match the project's new name, py-xmlvalidate. The extension's title
  becomes *Schematron Validator (xmlvalidate.py)*; its name and its ID,
  `NicolasVaughan.validate-schematron`, stay the same, so it updates as
  usual. If you set `schematron.validatorPath` to your own copy of the
  script, point it to `xmlvalidate.py`.

## 0.5.7 — 2026-11-17

- Links point to the repositories' new name, py-xmlvalidate: the README,
  the **Setup Guide** button and command, and the repository in the
  extension's details. The extension keeps its name and its ID,
  `NicolasVaughan.validate-schematron`.

## 0.5.6 — 2026-11-14

- validate.py 1.11, which needs Python 3.15 or later: with an older
  Python it now says so at once (*validate.py necesita Python 3.15 o
  posterior*), and the extension shows that message, instead of failing
  later in a less clear way. **Before you start** asks for Python 3.15
  (it said 3.9).

## 0.5.5 — 2026-11-12

- Clear setup instructions for newcomers: the README opens with
  **Before you start**, four steps to install Python and the two libraries
  the extension needs (saxonche and lxml), with the commands for Linux,
  macOS and Windows, an optional section on jing, and what to do when
  something goes wrong.
- The notification shown when the Python interpreter lacks the libraries
  has a **Setup Guide** button that opens those steps; so does the error
  shown when a chosen interpreter lacks them, and the new command
  **Schematron: Setup Guide**.
- The extension's description and the `schematron.pythonPath` setting say
  what is required.

## 0.5.4 — 2026-11-12

- Published on the Visual Studio Marketplace, under the publisher
  NicolasVaughan. The extension's ID is now
  `NicolasVaughan.validate-schematron`. If you installed an earlier version
  from a `.vsix` (ID `nivaca.validate-schematron`), uninstall it first, or
  both will run.
- Links point to the repositories' new name, py-validate.

## 0.5.3 — 2026-11-12

- This changelog, shown on the extension's page.
- Packaged with vsce 4.1.0. Releases now also include a zip of validate.py
  and its documentation, and the extension can be published to the
  Marketplace from GitHub Actions.

## 0.5.2 — 2026-11-12

- The project is now free software under the GNU General Public License,
  version 3 or later (GPL-3.0-or-later). Earlier versions were released
  under the MIT licence, and copies of them keep it.

## 0.5.1 — 2026-11-12

- The README opens with a screenshot of the extension at work.

## 0.5.0 — 2026-11-12

- New command **Schematron: Refresh Schema**: downloads the active file's
  remote schema again (it is otherwise cached for good), rebuilds the rules
  from it, and validates the open files again. For a local schema it says
  there is nothing to download: changes to it are picked up by themselves.

## 0.4.2 — 2026-11-12

- An icon, and a matching banner colour for the extension's page.

## 0.4.1 — 2026-11-12

- Errors in XML that is not well-formed are labelled **XML**. For a tag
  mismatch (such as `<notde>` for `<note>`), the line where the unclosed
  tag was opened is flagged too, not only where the parser noticed it.
- jing keeps running on text that is not well-formed: its errors usually
  point straight at the misspelt element.
- Errors are always visibly underlined: RelaxNG errors underline the
  offending start tag, and no underline is zero characters wide (they were
  invisible when a tag ended its line).

## 0.4.0 — 2026-11-12 (validate.py 1.8)

- Validates **as you type**, unsaved changes included, once typing pauses:
  settings `schematron.validateOnChange` (on by default) and
  `schematron.changeDelayMs` (500 ms by default). The text is validated from
  a private temporary copy; your file is never written.
- **Schematron: Validate Current File** includes unsaved changes.
- validate.py 1.8: `--as`, and a document that is not (yet) well-formed
  gets an ordinary error on its line instead of a failure.

## 0.3.1 — 2026-11-12 (validate.py 1.7)

- Fixes "no es XML bien formado: Premature end of data" when several files
  were validated at once: validate.py 1.7 writes its caches atomically, and
  replaces a damaged cached schema by itself.

## 0.3.0 — 2026-11-12 (validate.py 1.6)

- A status bar item for the current file: a spinner while validating, a
  tick when it is clean, the number of problems, or a red "failed" when
  validation could not run. Click it for the output log.
- validate.py 1.6: messages show element names (`<name/>`) and attribute
  values (`<value-of>`) correctly.

## 0.2.0 — 2026-11-12

- When the Python interpreter lacks saxonche or lxml, the message names the
  interpreter that was tried, and a notification (shown once) offers
  **Choose Interpreter…** and **Open Settings**.
- New command **Schematron: Select Python Interpreter…**: picks a Python,
  checks that it can import saxonche and lxml, and saves it.
- Changing any `schematron.*` setting validates the open files again.

## 0.1.0 — 2026-11-12 (validate.py 1.5)

- First release. Validates XML files with an `<?xml-model?>` on open and on
  save with `validate.py --json`, and with jing when the schema is RelaxNG,
  and shows the results as diagnostics in the editor and the Problems
  panel. Settings for the Python interpreter, the schema, jing, and when to
  validate.
