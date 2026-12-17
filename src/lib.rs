//! Native bindings for the same workspace, source linter and CLI used by aplint.
use aplint::{Linter, Workspace, config::Config};
use napi::{Error, Result};
use napi_derive::napi;
use std::path::Path;

fn error(e: impl std::fmt::Display) -> Error {
    Error::from_reason(format!("{e:#}"))
}

fn config(path: Option<&str>, isolated: Option<bool>) -> Result<Config> {
    let cwd = std::env::current_dir().map_err(error)?;
    match (path, isolated.unwrap_or_default()) {
        (Some(_), true) => Err(error("config and isolated are mutually exclusive")),
        (Some(path), false) => Config::load(Path::new(path)).map_err(error),
        (None, true) => Ok(Config::new(&cwd)),
        (None, false) => Config::discover(&cwd).map_err(error),
    }
}

#[napi(object)]
pub struct LintOptions {
    pub paths: Vec<String>,
    pub config: Option<String>,
    pub isolated: Option<bool>,
    pub select: Option<Vec<String>>,
    pub ignore: Option<Vec<String>>,
    pub manifests: Option<Vec<String>>,
}

#[napi(object)]
pub struct SourceOptions {
    pub path: String,
    pub source: String,
    pub config: Option<String>,
    pub isolated: Option<bool>,
    pub select: Option<Vec<String>>,
    pub ignore: Option<Vec<String>>,
}

#[napi(object)]
pub struct RuleOptions {
    pub config: Option<String>,
    pub isolated: Option<bool>,
    pub select: Option<Vec<String>>,
    pub ignore: Option<Vec<String>>,
}

#[napi(object)]
pub struct Diagnostic {
    pub path: String,
    pub line: u32,
    pub column: u32,
    pub code: String,
    pub rule: String,
    pub category: String,
    pub severity: String,
    pub message: String,
}

fn diagnostics(items: Vec<aplint::diagnostic::Diagnostic>) -> Result<Vec<Diagnostic>> {
    items
        .into_iter()
        .map(|d| {
            Ok(Diagnostic {
                path: d.path,
                line: d.line.try_into().map_err(error)?,
                column: d.column.try_into().map_err(error)?,
                code: d.code.into(),
                rule: d.rule.into(),
                category: d.category.into(),
                severity: d.severity.as_str().into(),
                message: d.message,
            })
        })
        .collect()
}

#[napi(object)]
pub struct LintResult {
    pub diagnostics: Vec<Diagnostic>,
    pub files_checked: u32,
    pub warnings: Vec<String>,
}

#[napi(object)]
pub struct RuleInfo {
    pub code: String,
    pub name: String,
    pub category: String,
    pub severity: String,
    pub description: String,
    pub aliases: Vec<String>,
    pub pmd: Option<String>,
    pub help_url: String,
}

/// Lint files and directories using Salesforce project and subflow resolution.
#[napi]
pub async fn lint(options: LintOptions) -> Result<LintResult> {
    tokio::task::spawn_blocking(move || {
        if options.paths.is_empty() {
            return Err(error("paths must contain at least one file or directory"));
        }
        let config = config(options.config.as_deref(), options.isolated)?;
        let workspace = Workspace::with_selectors(
            config,
            options.select.as_deref().unwrap_or_default(),
            options.ignore.as_deref().unwrap_or_default(),
        )
        .map_err(error)?
        .with_manifests(options.manifests.as_deref().unwrap_or_default())
        .map_err(error)?;
        let report = workspace.lint(&options.paths).map_err(error)?;
        Ok(LintResult {
            diagnostics: diagnostics(report.diagnostics)?,
            files_checked: report.files_checked.try_into().map_err(error)?,
            warnings: report.warnings,
        })
    })
    .await
    .map_err(error)?
}

/// Check one source string. Use lint for cross-file analysis.
#[napi]
pub async fn lint_source(options: SourceOptions) -> Result<Vec<Diagnostic>> {
    tokio::task::spawn_blocking(move || {
        let config = config(options.config.as_deref(), options.isolated)?;
        let selected = config
            .selected_rules(
                options.select.as_deref().unwrap_or_default(),
                options.ignore.as_deref().unwrap_or_default(),
            )
            .map_err(error)?;
        let path = Path::new(&options.path);
        if config.is_excluded(path) {
            return Ok(Vec::new());
        }
        let ignored = config.ignored_codes(path);
        let linter = Linter::with_options(selected, config.options);
        let mut findings = linter.lint(&options.path, &options.source);
        findings.retain(|d| !ignored.contains(&d.code));
        diagnostics(findings)
    })
    .await
    .map_err(error)?
}

/// Return metadata for the selected rules in code order.
#[napi]
pub fn rules(options: Option<RuleOptions>) -> Result<Vec<RuleInfo>> {
    let opts = options.as_ref();
    let config = config(
        opts.and_then(|o| o.config.as_deref()),
        opts.and_then(|o| o.isolated),
    )?;
    let selected = config
        .selected_rules(
            opts.and_then(|o| o.select.as_deref()).unwrap_or_default(),
            opts.and_then(|o| o.ignore.as_deref()).unwrap_or_default(),
        )
        .map_err(error)?;
    Ok(selected
        .into_iter()
        .map(|rule| {
            let m = rule.meta();
            RuleInfo {
                code: m.code.into(),
                name: m.name.into(),
                category: m.category.as_str().into(),
                severity: m.severity.as_str().into(),
                description: m.description.into(),
                aliases: m.aliases().iter().map(|s| (*s).to_owned()).collect(),
                pmd: m.pmd_ref(),
                help_url: m.help_url(),
            }
        })
        .collect())
}

/// Invoke the native CLI synchronously without an executable name or child process.
#[napi]
pub fn run_cli(args: Vec<String>) -> Result<u8> {
    aplint::run_cli(args).map_err(error)
}

/// Version of the embedded aplint engine.
#[napi]
pub fn version() -> &'static str {
    "0.7.1"
}
