use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{Manager, State};

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub language_preference: LanguagePreference,
    pub theme_preference: ThemePreference,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LanguagePreference {
    System,
    #[serde(rename = "en")]
    English,
    #[serde(rename = "fr")]
    French,
}

impl LanguagePreference {
    fn as_str(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::English => "en",
            Self::French => "fr",
        }
    }

    fn from_str(value: &str) -> Result<Self, String> {
        match value {
            "system" => Ok(Self::System),
            "en" => Ok(Self::English),
            "fr" => Ok(Self::French),
            _ => Err(format!("Unsupported language preference: {value}")),
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemePreference {
    System,
    Light,
    Dark,
}

impl ThemePreference {
    fn as_str(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Light => "light",
            Self::Dark => "dark",
        }
    }

    fn from_str(value: &str) -> Result<Self, String> {
        match value {
            "system" => Ok(Self::System),
            "light" => Ok(Self::Light),
            "dark" => Ok(Self::Dark),
            _ => Err(format!("Unsupported theme preference: {value}")),
        }
    }
}

pub struct SettingsStore {
    database_path: PathBuf,
}

impl SettingsStore {
    pub fn new(database_path: impl Into<PathBuf>) -> Self {
        Self {
            database_path: database_path.into(),
        }
    }

    pub fn initialize(&self) -> Result<(), String> {
        if let Some(parent) = self.database_path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }

        let connection = self.connection()?;
        connection
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS settings (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    language_preference TEXT NOT NULL DEFAULT 'system'
                        CHECK (language_preference IN ('system', 'en', 'fr')),
                    theme_preference TEXT NOT NULL DEFAULT 'system'
                        CHECK (theme_preference IN ('system', 'light', 'dark'))
                );
                INSERT OR IGNORE INTO settings (id) VALUES (1);
                ",
            )
            .map_err(|error| error.to_string())
    }

    pub fn load(&self) -> Result<Settings, String> {
        let connection = self.connection()?;
        let (language, theme): (String, String) = connection
            .query_row(
                "SELECT language_preference, theme_preference FROM settings WHERE id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(|error| error.to_string())?;

        Ok(Settings {
            language_preference: LanguagePreference::from_str(&language)?,
            theme_preference: ThemePreference::from_str(&theme)?,
        })
    }

    pub fn save(&self, settings: Settings) -> Result<(), String> {
        let connection = self.connection()?;
        connection
            .execute(
                "UPDATE settings SET language_preference = ?1, theme_preference = ?2 WHERE id = 1",
                params![
                    settings.language_preference.as_str(),
                    settings.theme_preference.as_str()
                ],
            )
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    fn connection(&self) -> Result<Connection, String> {
        Connection::open(&self.database_path).map_err(|error| error.to_string())
    }
}

#[tauri::command]
fn load_settings(store: State<'_, SettingsStore>) -> Result<Settings, String> {
    store.load()
}

#[tauri::command]
fn save_settings(
    language_preference: LanguagePreference,
    theme_preference: ThemePreference,
    store: State<'_, SettingsStore>,
) -> Result<Settings, String> {
    let settings = Settings {
        language_preference,
        theme_preference,
    };
    store.save(settings)?;
    Ok(settings)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let store = SettingsStore::new(data_dir.join("settings.sqlite"));
            store.initialize().map_err(std::io::Error::other)?;
            app.manage(store);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![load_settings, save_settings])
        .run(tauri::generate_context!())
        .expect("error while running Recettes");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_preferences_persist_in_the_local_sqlite_database() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let store = SettingsStore::new(&database_path);
        store.initialize().expect("initialize settings");

        store
            .save(Settings {
                language_preference: LanguagePreference::French,
                theme_preference: ThemePreference::Dark,
            })
            .expect("save settings");

        let reopened_store = SettingsStore::new(database_path);
        assert_eq!(
            reopened_store.load().expect("load settings"),
            Settings {
                language_preference: LanguagePreference::French,
                theme_preference: ThemePreference::Dark,
            }
        );
    }
}
