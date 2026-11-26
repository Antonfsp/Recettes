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

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecipeInput {
    pub id: Option<i64>,
    pub title: String,
    pub description: Option<String>,
    #[serde(rename = "yield")]
    pub recipe_yield: Option<i64>,
    pub prep_time_minutes: Option<i64>,
    pub cook_time_minutes: Option<i64>,
    pub steps: Vec<String>,
    pub tags: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recipe {
    pub id: i64,
    pub title: String,
    pub description: Option<String>,
    #[serde(rename = "yield")]
    pub recipe_yield: Option<i64>,
    pub prep_time_minutes: Option<i64>,
    pub cook_time_minutes: Option<i64>,
    pub steps: Vec<String>,
    pub tags: Vec<String>,
    pub ingredient_line_count: usize,
    pub is_complete: bool,
}

pub struct RecipeStore {
    database_path: PathBuf,
}

impl RecipeStore {
    pub fn new(database_path: impl Into<PathBuf>) -> Self {
        Self {
            database_path: database_path.into(),
        }
    }

    pub fn initialize(&self) -> Result<(), String> {
        if let Some(parent) = self.database_path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }

        self.connection()?
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS recipes (
                    id INTEGER PRIMARY KEY,
                    title TEXT NOT NULL,
                    description TEXT,
                    recipe_yield INTEGER CHECK (recipe_yield IS NULL OR recipe_yield > 0),
                    prep_time_minutes INTEGER CHECK (prep_time_minutes IS NULL OR prep_time_minutes >= 0),
                    cook_time_minutes INTEGER CHECK (cook_time_minutes IS NULL OR cook_time_minutes >= 0)
                );
                CREATE TABLE IF NOT EXISTS recipe_steps (
                    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                    position INTEGER NOT NULL,
                    text TEXT NOT NULL,
                    PRIMARY KEY (recipe_id, position)
                );
                CREATE TABLE IF NOT EXISTS recipe_tags (
                    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                    position INTEGER NOT NULL,
                    text TEXT NOT NULL,
                    PRIMARY KEY (recipe_id, position)
                );
                ",
            )
            .map_err(|error| error.to_string())
    }

    pub fn list(&self, query: Option<&str>) -> Result<Vec<Recipe>, String> {
        let connection = self.connection()?;
        let mut statement = connection
            .prepare("SELECT id FROM recipes")
            .map_err(|error| error.to_string())?;
        let ids = statement
            .query_map([], |row| row.get::<_, i64>(0))
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;

        let mut recipes = ids
            .into_iter()
            .map(|id| Self::load(&connection, id))
            .collect::<Result<Vec<_>, _>>()?;

        if let Some(query) = query.map(str::trim).filter(|query| !query.is_empty()) {
            let query = query.to_lowercase();
            recipes.retain(|recipe| recipe.title.to_lowercase().contains(&query));
        }

        Ok(recipes)
    }

    pub fn save(&self, input: RecipeInput) -> Result<Recipe, String> {
        if input.title.trim().is_empty() {
            return Err("Recipe title is required.".into());
        }
        if input
            .recipe_yield
            .is_some_and(|yield_count| yield_count <= 0)
        {
            return Err("Recipe yield must be a positive whole number.".into());
        }
        if input
            .prep_time_minutes
            .into_iter()
            .chain(input.cook_time_minutes)
            .any(|minutes| minutes < 0)
        {
            return Err("Recipe times cannot be negative.".into());
        }

        let mut connection = self.connection()?;
        let transaction = connection
            .transaction()
            .map_err(|error| error.to_string())?;

        let id = if let Some(id) = input.id {
            let updated = transaction
                .execute(
                    "UPDATE recipes
                     SET title = ?1, description = ?2, recipe_yield = ?3,
                         prep_time_minutes = ?4, cook_time_minutes = ?5
                     WHERE id = ?6",
                    params![
                        input.title,
                        input.description,
                        input.recipe_yield,
                        input.prep_time_minutes,
                        input.cook_time_minutes,
                        id
                    ],
                )
                .map_err(|error| error.to_string())?;
            if updated == 0 {
                return Err("Recipe not found.".into());
            }
            id
        } else {
            transaction
                .execute(
                    "INSERT INTO recipes
                     (title, description, recipe_yield, prep_time_minutes, cook_time_minutes)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![
                        input.title,
                        input.description,
                        input.recipe_yield,
                        input.prep_time_minutes,
                        input.cook_time_minutes
                    ],
                )
                .map_err(|error| error.to_string())?;
            transaction.last_insert_rowid()
        };

        transaction
            .execute("DELETE FROM recipe_steps WHERE recipe_id = ?1", [id])
            .map_err(|error| error.to_string())?;
        transaction
            .execute("DELETE FROM recipe_tags WHERE recipe_id = ?1", [id])
            .map_err(|error| error.to_string())?;

        for (position, step) in input
            .steps
            .iter()
            .filter(|step| !step.trim().is_empty())
            .enumerate()
        {
            transaction
                .execute(
                    "INSERT INTO recipe_steps (recipe_id, position, text) VALUES (?1, ?2, ?3)",
                    params![id, position as i64, step],
                )
                .map_err(|error| error.to_string())?;
        }
        for (position, tag) in input
            .tags
            .iter()
            .map(|tag| tag.trim())
            .filter(|tag| !tag.is_empty())
            .enumerate()
        {
            transaction
                .execute(
                    "INSERT INTO recipe_tags (recipe_id, position, text) VALUES (?1, ?2, ?3)",
                    params![id, position as i64, tag],
                )
                .map_err(|error| error.to_string())?;
        }

        transaction.commit().map_err(|error| error.to_string())?;
        Self::load(&connection, id)
    }

    fn load(connection: &Connection, id: i64) -> Result<Recipe, String> {
        let (title, description, recipe_yield, prep_time_minutes, cook_time_minutes) = connection
            .query_row(
                "SELECT title, description, recipe_yield, prep_time_minutes, cook_time_minutes
                 FROM recipes WHERE id = ?1",
                [id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .map_err(|error| error.to_string())?;
        let steps = Self::load_texts(connection, "recipe_steps", id)?;
        let tags = Self::load_texts(connection, "recipe_tags", id)?;
        let ingredient_line_count = 0;

        Ok(Recipe {
            id,
            title,
            description,
            recipe_yield,
            prep_time_minutes,
            cook_time_minutes,
            steps,
            tags,
            ingredient_line_count,
            is_complete: recipe_yield.is_some_and(|yield_count| yield_count > 0)
                && ingredient_line_count > 0,
        })
    }

    fn load_texts(connection: &Connection, table: &str, id: i64) -> Result<Vec<String>, String> {
        let query = format!("SELECT text FROM {table} WHERE recipe_id = ?1 ORDER BY position");
        let mut statement = connection
            .prepare(&query)
            .map_err(|error| error.to_string())?;
        let texts = statement
            .query_map([id], |row| row.get(0))
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        Ok(texts)
    }

    fn connection(&self) -> Result<Connection, String> {
        let connection =
            Connection::open(&self.database_path).map_err(|error| error.to_string())?;
        connection
            .execute_batch("PRAGMA foreign_keys = ON")
            .map_err(|error| error.to_string())?;
        Ok(connection)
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

#[tauri::command]
fn list_recipes(store: State<'_, RecipeStore>) -> Result<Vec<Recipe>, String> {
    store.list(None)
}

#[tauri::command]
fn save_recipe(recipe: RecipeInput, store: State<'_, RecipeStore>) -> Result<Recipe, String> {
    store.save(recipe)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let database_path = data_dir.join("settings.sqlite");
            let settings_store = SettingsStore::new(&database_path);
            settings_store.initialize().map_err(std::io::Error::other)?;
            let recipe_store = RecipeStore::new(database_path);
            recipe_store.initialize().map_err(std::io::Error::other)?;
            app.manage(settings_store);
            app.manage(recipe_store);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            list_recipes,
            save_recipe
        ])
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

    #[test]
    fn recipes_persist_details_and_support_case_insensitive_title_search() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let store = RecipeStore::new(temporary_directory.path().join("recipes.sqlite"));
        store.initialize().expect("initialize recipes");

        let saved = store
            .save(RecipeInput {
                id: None,
                title: "Soupe aux légumes".into(),
                description: Some("Une soupe maison".into()),
                recipe_yield: Some(4),
                prep_time_minutes: Some(15),
                cook_time_minutes: Some(30),
                steps: vec!["Couper les légumes".into(), "Laisser mijoter".into()],
                tags: vec!["hiver".into(), "facile".into()],
            })
            .expect("save recipe");

        store
            .save(RecipeInput {
                id: None,
                title: "Tarte aux pommes".into(),
                description: None,
                recipe_yield: None,
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
            })
            .expect("save another recipe");

        let reopened_store = RecipeStore::new(temporary_directory.path().join("recipes.sqlite"));
        let recipes = reopened_store.list(Some("sOuPe")).expect("search recipes");

        assert_eq!(recipes.len(), 1);
        assert_eq!(recipes[0], saved);
        assert_eq!(recipes[0].steps, ["Couper les légumes", "Laisser mijoter"]);
        assert_eq!(recipes[0].tags, ["hiver", "facile"]);
        assert!(!recipes[0].is_complete);

        let all_recipes = reopened_store.list(None).expect("list recipes");
        assert_eq!(all_recipes.len(), 2);
    }

    #[test]
    fn recipe_edits_replace_details_and_reject_invalid_required_values() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let store = RecipeStore::new(temporary_directory.path().join("recipes.sqlite"));
        store.initialize().expect("initialize recipes");
        let saved = store
            .save(RecipeInput {
                id: None,
                title: "Soupe".into(),
                description: None,
                recipe_yield: None,
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
            })
            .expect("save recipe");

        let updated = store
            .save(RecipeInput {
                id: Some(saved.id),
                title: "Soupe aux légumes".into(),
                description: Some("Description".into()),
                recipe_yield: Some(2),
                prep_time_minutes: Some(10),
                cook_time_minutes: Some(20),
                steps: vec!["Étape 1".into()],
                tags: vec!["rapide".into()],
            })
            .expect("update recipe");

        assert_eq!(updated.title, "Soupe aux légumes");
        assert_eq!(updated.recipe_yield, Some(2));
        assert_eq!(updated.steps, ["Étape 1"]);
        assert_eq!(updated.tags, ["rapide"]);
        assert!(store
            .save(RecipeInput {
                id: None,
                title: "   ".into(),
                description: None,
                recipe_yield: None,
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
            })
            .is_err());
        assert!(store
            .save(RecipeInput {
                id: None,
                title: "Invalid yield".into(),
                description: None,
                recipe_yield: Some(0),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
            })
            .is_err());
    }
}
