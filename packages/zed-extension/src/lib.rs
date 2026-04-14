use std::fs;
use zed_extension_api::{self as zed, serde_json, Command, LanguageServerId, Result, Worktree};

struct VueI18nLensExtension {
    cached_server_path: Option<String>,
}

const SERVER_PKG: &str = "vue-i18n-lens-lsp";
const SERVER_ENTRY_REL: &str = "node_modules/vue-i18n-lens-lsp/out/server.js";

impl zed::Extension for VueI18nLensExtension {
    fn new() -> Self {
        Self {
            cached_server_path: None,
        }
    }

    fn language_server_command(
        &mut self,
        language_server_id: &LanguageServerId,
        _worktree: &Worktree,
    ) -> Result<Command> {
        let server_path = self.ensure_installed(language_server_id)?;

        Ok(Command {
            command: zed::node_binary_path()?,
            args: vec![server_path, "--stdio".to_string()],
            env: Default::default(),
        })
    }

    fn language_server_initialization_options(
        &mut self,
        _language_server_id: &LanguageServerId,
        worktree: &Worktree,
    ) -> Result<Option<serde_json::Value>> {
        let settings = zed::settings::LspSettings::for_worktree("vue-i18n-lens", worktree)
            .ok()
            .and_then(|s| s.settings);

        Ok(settings)
    }
}

impl VueI18nLensExtension {
    fn ensure_installed(&mut self, language_server_id: &LanguageServerId) -> Result<String> {
        // Return cached path if it still exists on disk
        if let Some(path) = &self.cached_server_path {
            if fs::metadata(path).map_or(false, |m| m.is_file()) {
                return Ok(path.clone());
            }
        }

        // The Command cwd is the user's project, so we need an absolute path.
        // fs operations in the WASM sandbox are relative to the extension work dir.
        let work_dir = std::env::current_dir()
            .map_err(|e| format!("failed to get extension work dir: {e}"))?;
        let server_abs = work_dir.join(SERVER_ENTRY_REL);
        let server_path = server_abs
            .to_str()
            .ok_or("non-utf8 path")?
            .to_string();

        // Already installed from a previous run
        if fs::metadata(SERVER_ENTRY_REL).is_ok() {
            self.cached_server_path = Some(server_path.clone());
            return Ok(server_path);
        }

        // Install from npm
        zed::set_language_server_installation_status(
            language_server_id,
            &zed::LanguageServerInstallationStatus::CheckingForUpdate,
        );

        let version = zed::npm_package_latest_version(SERVER_PKG)
            .map_err(|e| format!("failed to fetch latest {SERVER_PKG} version: {e}"))?;

        let needs_install = zed::npm_package_installed_version(SERVER_PKG)
            .ok()
            .flatten()
            .map_or(true, |installed| installed != version);

        if needs_install {
            zed::set_language_server_installation_status(
                language_server_id,
                &zed::LanguageServerInstallationStatus::Downloading,
            );

            zed::npm_install_package(SERVER_PKG, &version)
                .map_err(|e| format!("failed to install {SERVER_PKG}@{version}: {e}"))?;
        }

        self.cached_server_path = Some(server_path.clone());
        Ok(server_path)
    }
}

zed::register_extension!(VueI18nLensExtension);
