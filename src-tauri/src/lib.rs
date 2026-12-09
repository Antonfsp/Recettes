#[cfg(test)]
use printpdf::*;
use rusqlite::backup::Backup;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{Manager, State};

mod pdf;

fn copy_sqlite_library(
    source_path: &std::path::Path,
    destination_path: &std::path::Path,
) -> Result<(), String> {
    let source = Connection::open(source_path).map_err(|error| error.to_string())?;
    if destination_path.exists() {
        std::fs::remove_file(destination_path).map_err(|error| error.to_string())?;
    }
    let mut destination = Connection::open(destination_path).map_err(|error| error.to_string())?;
    let backup = Backup::new(&source, &mut destination).map_err(|error| error.to_string())?;
    backup
        .run_to_completion(32, Duration::from_millis(10), None)
        .map_err(|error| error.to_string())
}

fn validate_library_database(database_path: &std::path::Path) -> Result<(), String> {
    let connection = Connection::open(database_path).map_err(|error| error.to_string())?;
    for table in [
        "recipes",
        "recipe_steps",
        "recipe_tags",
        "ingredients",
        "recipe_ingredient_lines",
        "events",
        "meal_services",
        "courses",
        "event_recipe_entries",
    ] {
        let exists: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [table],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if exists == 0 {
            return Err(format!(
                "The selected file is not a Recettes library backup (missing {table})."
            ));
        }
    }
    Ok(())
}

fn save_library_backup_file(
    database_path: &std::path::Path,
    backup_path: &std::path::Path,
) -> Result<(), String> {
    copy_sqlite_library(database_path, backup_path)
}

fn restore_library_backup_file(
    database_path: &std::path::Path,
    backup_path: &std::path::Path,
) -> Result<(), String> {
    let file_name = database_path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("library.sqlite");
    let temporary_path = database_path.with_file_name(format!("{file_name}.restore"));
    copy_sqlite_library(backup_path, &temporary_path)?;
    validate_library_database(&temporary_path)?;

    if let Ok(current) = Connection::open(database_path) {
        let _ = ensure_settings_export_template_column(&current);
        let settings = current
            .query_row(
                "SELECT language_preference, theme_preference, export_template
                 FROM settings WHERE id = 1",
                [],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                },
            )
            .ok();
        if let Some((language, theme, template)) = settings {
            if let Ok(restored) = Connection::open(&temporary_path) {
                let _ = ensure_settings_export_template_column(&restored);
                let _ = restored.execute(
                    "UPDATE settings
                     SET language_preference = ?1, theme_preference = ?2, export_template = ?3
                     WHERE id = 1",
                    params![language, theme, template],
                );
            }
        }
    }

    if database_path.exists() {
        std::fs::remove_file(database_path).map_err(|error| error.to_string())?;
    }
    std::fs::rename(&temporary_path, database_path).map_err(|error| error.to_string())?;

    // A restored backup may predate the current schema: migrate it in place so the
    // running app keeps working without a restart.
    SettingsStore::new(database_path).initialize()?;
    RecipeStore::new(database_path).initialize()?;
    EventStore::new(database_path).initialize()
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub language_preference: LanguagePreference,
    pub theme_preference: ThemePreference,
    pub export_template: ExportTemplate,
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

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub enum ExportTemplate {
    #[serde(rename = "cookbook")]
    Cookbook,
    #[serde(rename = "kitchen_sheet")]
    KitchenSheet,
}

impl ExportTemplate {
    fn as_str(self) -> &'static str {
        match self {
            Self::Cookbook => "cookbook",
            Self::KitchenSheet => "kitchen_sheet",
        }
    }

    fn from_str(value: &str) -> Result<Self, String> {
        match value {
            "cookbook" => Ok(Self::Cookbook),
            "kitchen_sheet" => Ok(Self::KitchenSheet),
            _ => Err(format!("Unsupported export template: {value}")),
        }
    }
}

impl Default for ExportTemplate {
    fn default() -> Self {
        Self::Cookbook
    }
}

fn ensure_settings_export_template_column(connection: &Connection) -> Result<(), String> {
    let table_exists: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'settings'",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if table_exists == 0 {
        return Ok(());
    }

    let mut statement = connection
        .prepare("PRAGMA table_info(settings)")
        .map_err(|error| error.to_string())?;
    let columns = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?;
    let mut has_export_template = false;
    for column in columns {
        if column.map_err(|error| error.to_string())? == "export_template" {
            has_export_template = true;
        }
    }
    if has_export_template {
        return Ok(());
    }

    connection
        .execute(
            "ALTER TABLE settings ADD COLUMN export_template TEXT NOT NULL DEFAULT 'cookbook'
                 CHECK (export_template IN ('cookbook', 'kitchen_sheet'))",
            [],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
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
                        CHECK (theme_preference IN ('system', 'light', 'dark')),
                    export_template TEXT NOT NULL DEFAULT 'cookbook'
                        CHECK (export_template IN ('cookbook', 'kitchen_sheet'))
                );
                INSERT OR IGNORE INTO settings (id) VALUES (1);
                ",
            )
            .map_err(|error| error.to_string())?;
        ensure_settings_export_template_column(&connection)
    }

    pub fn load(&self) -> Result<Settings, String> {
        let connection = self.connection()?;
        let (language, theme, template): (String, String, String) = connection
            .query_row(
                "SELECT language_preference, theme_preference, export_template
                 FROM settings WHERE id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .map_err(|error| error.to_string())?;

        Ok(Settings {
            language_preference: LanguagePreference::from_str(&language)?,
            theme_preference: ThemePreference::from_str(&theme)?,
            export_template: ExportTemplate::from_str(&template)?,
        })
    }

    pub fn save(&self, settings: Settings) -> Result<(), String> {
        let connection = self.connection()?;
        connection
            .execute(
                "UPDATE settings
                 SET language_preference = ?1, theme_preference = ?2, export_template = ?3
                 WHERE id = 1",
                params![
                    settings.language_preference.as_str(),
                    settings.theme_preference.as_str(),
                    settings.export_template.as_str()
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
    pub ingredient_lines: Vec<RecipeIngredientLineInput>,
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
    pub ingredient_lines: Vec<RecipeIngredientLine>,
    pub ingredient_line_count: usize,
    pub is_complete: bool,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ingredient {
    pub id: i64,
    pub name: String,
    pub is_archived: bool,
    pub default_amount: Option<IngredientDefaultAmount>,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum IngredientDefaultAmountKind {
    Unit,
    QualitativePreset,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IngredientDefaultAmountInput {
    pub kind: IngredientDefaultAmountKind,
    pub unit: Option<IngredientUnit>,
    pub qualitative_preset_id: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IngredientDefaultAmount {
    pub kind: IngredientDefaultAmountKind,
    pub unit: Option<IngredientUnit>,
    pub qualitative_preset_id: Option<i64>,
    pub qualitative_amount: Option<String>,
    pub is_archived: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UnitOrigin {
    BuiltInCount,
    CustomCount,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Unit {
    pub id: i64,
    pub origin: UnitOrigin,
    pub label: String,
    pub is_archived: bool,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchivedUnit {
    pub unit: Unit,
    pub reference_count: usize,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QualitativeAmountPreset {
    pub id: i64,
    pub label: String,
    pub is_archived: bool,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchivedQualitativeAmountPreset {
    pub preset: QualitativeAmountPreset,
    pub reference_count: usize,
}

const BUILT_IN_COUNT_UNITS: [&str; 7] =
    ["piece", "clove", "can", "bunch", "slice", "leaf", "sprig"];
const FIXED_METRIC_LABELS: [&str; 4] = ["g", "kg", "ml", "l"];

fn unit_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Unit> {
    Ok(Unit {
        id: row.get(0)?,
        origin: if row.get::<_, bool>(1)? {
            UnitOrigin::BuiltInCount
        } else {
            UnitOrigin::CustomCount
        },
        label: row.get(2)?,
        is_archived: row.get(3)?,
    })
}

fn qualitative_amount_preset_from_row(
    row: &rusqlite::Row<'_>,
) -> rusqlite::Result<QualitativeAmountPreset> {
    Ok(QualitativeAmountPreset {
        id: row.get(0)?,
        label: row.get(1)?,
        is_archived: row.get(2)?,
    })
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchivedRecipe {
    pub recipe: Recipe,
    pub reference_count: usize,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchivedIngredient {
    pub ingredient: Ingredient,
    pub reference_count: usize,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum IngredientUnitKind {
    Mass,
    Volume,
    BuiltInCount,
    CustomCount,
}

impl IngredientUnitKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Mass => "mass",
            Self::Volume => "volume",
            Self::BuiltInCount => "built_in_count",
            Self::CustomCount => "custom_count",
        }
    }

    fn from_str(value: &str) -> Result<Self, String> {
        match value {
            "mass" => Ok(Self::Mass),
            "volume" => Ok(Self::Volume),
            "built_in_count" => Ok(Self::BuiltInCount),
            "custom_count" => Ok(Self::CustomCount),
            _ => Err("Unsupported stored ingredient unit.".into()),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IngredientUnit {
    pub kind: IngredientUnitKind,
    pub value: String,
}

impl IngredientUnit {
    pub fn identity_key(&self) -> String {
        match self.kind {
            IngredientUnitKind::Mass => format!("mass:{}", self.value),
            IngredientUnitKind::Volume => format!("volume:{}", self.value),
            IngredientUnitKind::BuiltInCount => format!("count:builtin:{}", self.value),
            IngredientUnitKind::CustomCount => {
                format!("count:custom:{}", normalize_label(&self.value))
            }
        }
    }

    fn validate(&self) -> Result<String, String> {
        let valid = match self.kind {
            IngredientUnitKind::Mass => matches!(self.value.as_str(), "g" | "kg"),
            IngredientUnitKind::Volume => matches!(self.value.as_str(), "ml" | "l"),
            IngredientUnitKind::BuiltInCount => matches!(
                self.value.as_str(),
                "piece" | "clove" | "can" | "bunch" | "slice" | "leaf" | "sprig"
            ),
            IngredientUnitKind::CustomCount => !normalize_label(&self.value).is_empty(),
        };
        if !valid {
            return Err("Unsupported ingredient unit.".into());
        }

        Ok(if self.kind == IngredientUnitKind::CustomCount {
            self.value.trim().to_owned()
        } else {
            self.value.clone()
        })
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecipeIngredientLineInput {
    pub ingredient_id: i64,
    pub quantity: Option<String>,
    pub qualitative_amount: Option<String>,
    pub unit: Option<IngredientUnit>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecipeIngredientLine {
    pub position: usize,
    pub ingredient: Ingredient,
    pub quantity: Option<String>,
    pub qualitative_amount: Option<String>,
    pub unit: Option<IngredientUnit>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventDateRange {
    pub start: String,
    pub end: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventRecipeEntryInput {
    pub id: Option<i64>,
    pub recipe_id: i64,
    pub guest_count: Option<i64>,
    pub position: usize,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseInput {
    pub id: Option<i64>,
    pub name: String,
    pub guest_count: Option<i64>,
    pub position: usize,
    pub entries: Vec<EventRecipeEntryInput>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaledIngredientLine {
    pub position: usize,
    pub ingredient: Ingredient,
    pub display_quantity: Option<String>,
    pub qualitative_amount: Option<String>,
    pub unit: Option<IngredientUnit>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingLine {
    pub position: usize,
    pub ingredient: Ingredient,
    pub display_quantity: Option<String>,
    pub qualitative_amount: Option<String>,
    pub unit: Option<IngredientUnit>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingTotal {
    pub numeric_lines: Vec<ShoppingLine>,
    pub qualitative_lines: Vec<ShoppingLine>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MealServiceShoppingList {
    pub id: i64,
    pub name: String,
    pub numeric_lines: Vec<ShoppingLine>,
    pub qualitative_lines: Vec<ShoppingLine>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingList {
    pub meal_services: Vec<MealServiceShoppingList>,
    pub event_total: ShoppingTotal,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventRecipeEntry {
    pub id: i64,
    pub recipe_id: i64,
    pub recipe_title: String,
    pub guest_count: Option<i64>,
    pub effective_guest_count: i64,
    pub position: usize,
    pub ingredient_lines: Vec<ScaledIngredientLine>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Course {
    pub id: i64,
    pub name: String,
    pub guest_count: Option<i64>,
    pub effective_guest_count: i64,
    pub position: usize,
    pub entries: Vec<EventRecipeEntry>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MealServiceInput {
    pub id: Option<i64>,
    pub name: String,
    pub date_time: Option<String>,
    pub guest_count: Option<i64>,
    pub position: usize,
    pub courses: Vec<CourseInput>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MealService {
    pub id: i64,
    pub name: String,
    pub date_time: Option<String>,
    pub guest_count: Option<i64>,
    pub effective_guest_count: i64,
    pub position: usize,
    pub courses: Vec<Course>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventInput {
    pub id: Option<i64>,
    pub name: String,
    pub guest_count: i64,
    pub meal_services: Vec<MealServiceInput>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: i64,
    pub name: String,
    pub guest_count: i64,
    pub date_range: Option<EventDateRange>,
    pub meal_services: Vec<MealService>,
    pub shopping_list: ShoppingList,
}

pub struct EventStore {
    database_path: PathBuf,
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

        let mut connection = self.connection()?;
        connection.execute_batch(
            "
                CREATE TABLE IF NOT EXISTS recipes (
                    id INTEGER PRIMARY KEY,
                    title TEXT NOT NULL,
                    description TEXT,
                    recipe_yield INTEGER CHECK (recipe_yield IS NULL OR recipe_yield > 0),
                    prep_time_minutes INTEGER CHECK (prep_time_minutes IS NULL OR prep_time_minutes >= 0),
                    cook_time_minutes INTEGER CHECK (cook_time_minutes IS NULL OR cook_time_minutes >= 0),
                    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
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
                CREATE TABLE IF NOT EXISTS ingredients (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
                    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
                );
                CREATE TABLE IF NOT EXISTS recipe_ingredient_lines (
                    id INTEGER PRIMARY KEY,
                    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                    position INTEGER NOT NULL,
                    ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
                    quantity TEXT,
                    qualitative_amount TEXT,
                    unit_kind TEXT,
                    unit_value TEXT,
                    CHECK (
                        ((unit_kind IS NULL) = (unit_value IS NULL))
                        AND (
                            (quantity IS NOT NULL AND qualitative_amount IS NULL)
                            OR
                            (quantity IS NULL AND qualitative_amount IS NOT NULL
                                AND unit_kind IS NULL AND unit_value IS NULL)
                        )
                    ),
                    UNIQUE (recipe_id, position)
                );
                CREATE TABLE IF NOT EXISTS units (
                    id INTEGER PRIMARY KEY,
                    identity_key TEXT NOT NULL UNIQUE,
                    label TEXT NOT NULL CHECK (length(trim(label)) > 0),
                    is_builtin INTEGER NOT NULL DEFAULT 0 CHECK (is_builtin IN (0, 1)),
                    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
                );
                CREATE UNIQUE INDEX IF NOT EXISTS units_label_unique
                    ON units (lower(trim(label)));
                CREATE TABLE IF NOT EXISTS qualitative_amount_presets (
                    id INTEGER PRIMARY KEY,
                    label TEXT NOT NULL CHECK (length(trim(label)) > 0),
                    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
                );
                CREATE UNIQUE INDEX IF NOT EXISTS qualitative_amount_presets_label_unique
                    ON qualitative_amount_presets (lower(trim(label)));
                CREATE TABLE IF NOT EXISTS catalog_seed_state (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    seeded INTEGER NOT NULL DEFAULT 0 CHECK (seeded IN (0, 1))
                );
                INSERT OR IGNORE INTO catalog_seed_state (id, seeded) VALUES (1, 0);
                ",
        ).map_err(|error| error.to_string())?;
        ensure_archive_column(&connection, "recipes")?;
        ensure_archive_column(&connection, "ingredients")?;
        ensure_column(
            &connection,
            "ingredients",
            "default_unit_id",
            "INTEGER REFERENCES units(id)",
        )?;
        ensure_column(
            &connection,
            "ingredients",
            "default_qualitative_preset_id",
            "INTEGER REFERENCES qualitative_amount_presets(id)",
        )?;
        ensure_column(&connection, "ingredients", "default_unit_kind", "TEXT")?;
        ensure_column(&connection, "ingredients", "default_unit_value", "TEXT")?;
        migrate_default_amount_units(&connection)?;
        ensure_unitless_ingredient_lines(&connection)?;
        seed_unit_catalog(&mut connection)
    }

    pub fn list_ingredients(&self) -> Result<Vec<Ingredient>, String> {
        let connection = self.connection()?;
        let mut statement = connection
            .prepare(
                "SELECT id FROM ingredients WHERE archived = 0 ORDER BY name COLLATE NOCASE, name",
            )
            .map_err(|error| error.to_string())?;
        let ids = statement
            .query_map([], |row| row.get::<_, i64>(0))
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        ids.into_iter()
            .map(|id| Self::load_ingredient_from(&connection, id))
            .collect()
    }

    pub fn list_archived_ingredients(&self) -> Result<Vec<ArchivedIngredient>, String> {
        let connection = self.connection()?;
        let mut statement = connection
            .prepare(
                "SELECT i.id, COUNT(lines.id)
             FROM ingredients i
             LEFT JOIN recipe_ingredient_lines lines ON lines.ingredient_id = i.id
             WHERE i.archived = 1
             GROUP BY i.id
             ORDER BY i.name COLLATE NOCASE, i.name",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, usize>(1)?))
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        rows.into_iter()
            .map(|(id, reference_count)| {
                Ok(ArchivedIngredient {
                    ingredient: Self::load_ingredient_from(&connection, id)?,
                    reference_count,
                })
            })
            .collect()
    }

    pub fn create_ingredient(&self, name: &str) -> Result<Ingredient, String> {
        self.create_ingredient_with_default(name, None)
    }

    pub fn create_ingredient_with_default(
        &self,
        name: &str,
        default_amount: Option<&IngredientDefaultAmountInput>,
    ) -> Result<Ingredient, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("Ingredient name is required.".into());
        }
        let connection = self.connection()?;
        let (unit_kind, unit_value, preset_id) = match default_amount {
            Some(default_amount) => validate_default_amount(&connection, default_amount)?,
            None => (None, None, None),
        };
        connection
            .execute(
                "INSERT INTO ingredients
                     (name, default_unit_kind, default_unit_value, default_qualitative_preset_id)
                 VALUES (?1, ?2, ?3, ?4)",
                params![name, unit_kind, unit_value, preset_id],
            )
            .map_err(|error| error.to_string())?;
        Self::load_ingredient_from(&connection, connection.last_insert_rowid())
    }

    pub fn set_ingredient_default_amount(
        &self,
        id: i64,
        default_amount: Option<&IngredientDefaultAmountInput>,
    ) -> Result<Ingredient, String> {
        let connection = self.connection()?;
        let (unit_kind, unit_value, preset_id) = match default_amount {
            Some(default_amount) => validate_default_amount(&connection, default_amount)?,
            None => (None, None, None),
        };
        let updated = connection
            .execute(
                "UPDATE ingredients
                 SET default_unit_kind = ?1,
                     default_unit_value = ?2,
                     default_qualitative_preset_id = ?3
                 WHERE id = ?4",
                params![unit_kind, unit_value, preset_id, id],
            )
            .map_err(|error| error.to_string())?;
        if updated == 0 {
            return Err("Ingredient not found.".into());
        }
        Self::load_ingredient_from(&connection, id)
    }

    pub fn rename_ingredient(&self, id: i64, name: &str) -> Result<Ingredient, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("Ingredient name is required.".into());
        }
        let connection = self.connection()?;
        let updated = connection
            .execute(
                "UPDATE ingredients SET name = ?1 WHERE id = ?2",
                params![name, id],
            )
            .map_err(|error| error.to_string())?;
        if updated == 0 {
            return Err("Ingredient not found.".into());
        }
        Self::load_ingredient_from(&connection, id)
    }

    pub fn list_units(&self) -> Result<Vec<Unit>, String> {
        let connection = self.connection()?;
        let mut statement = connection
            .prepare("SELECT id, is_builtin, label, archived FROM units WHERE archived = 0")
            .map_err(|error| error.to_string())?;
        let mut units = statement
            .query_map([], unit_from_row)
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        units.sort_by_key(|unit| match unit.origin {
            UnitOrigin::BuiltInCount => (
                0,
                BUILT_IN_COUNT_UNITS
                    .iter()
                    .position(|key| *key == unit.label)
                    .unwrap_or(usize::MAX),
                String::new(),
            ),
            UnitOrigin::CustomCount => (1, 0, unit.label.to_lowercase()),
        });
        Ok(units)
    }

    pub fn list_archived_units(&self) -> Result<Vec<ArchivedUnit>, String> {
        let connection = self.connection()?;
        let mut statement = connection
            .prepare("SELECT id, is_builtin, label, archived FROM units WHERE archived = 1")
            .map_err(|error| error.to_string())?;
        let units = statement
            .query_map([], unit_from_row)
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        units
            .into_iter()
            .map(|unit| {
                Ok(ArchivedUnit {
                    reference_count: unit_reference_count(&connection, &unit)?,
                    unit,
                })
            })
            .collect()
    }

    pub fn create_unit(&self, label: &str) -> Result<Unit, String> {
        let label = validate_catalog_label(label)?;
        if FIXED_METRIC_LABELS
            .iter()
            .any(|fixed| fixed.eq_ignore_ascii_case(&label))
        {
            return Err("A count unit cannot use a fixed metric label.".into());
        }
        let connection = self.connection()?;
        let exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM units WHERE lower(trim(label)) = lower(trim(?1)))",
                [&label],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if exists {
            return Err("A unit with this label already exists.".into());
        }
        connection
            .execute(
                "INSERT INTO units (identity_key, label, is_builtin, archived)
                 VALUES (?1, ?2, 0, 0)",
                params![format!("custom:{}", label.to_lowercase()), label],
            )
            .map_err(|error| error.to_string())?;
        Self::load_unit(&connection, connection.last_insert_rowid())
    }

    pub fn rename_unit(&self, id: i64, label: &str) -> Result<Unit, String> {
        let label = validate_catalog_label(label)?;
        let mut connection = self.connection()?;
        let unit = Self::load_unit(&connection, id)?;
        if unit.origin == UnitOrigin::BuiltInCount {
            return Err("Built-in units cannot be renamed.".into());
        }
        if FIXED_METRIC_LABELS
            .iter()
            .any(|fixed| fixed.eq_ignore_ascii_case(&label))
        {
            return Err("A count unit cannot use a fixed metric label.".into());
        }
        let exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM units
                 WHERE lower(trim(label)) = lower(trim(?1)) AND id <> ?2)",
                params![&label, id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if exists {
            return Err("A unit with this label already exists.".into());
        }

        let transaction = connection
            .transaction()
            .map_err(|error| error.to_string())?;
        transaction
            .execute(
                "UPDATE units SET label = ?1, identity_key = ?2 WHERE id = ?3",
                params![label, format!("custom:{}", label.to_lowercase()), id],
            )
            .map_err(|error| error.to_string())?;
        transaction
            .execute(
                "UPDATE recipe_ingredient_lines
                 SET unit_value = ?1
                 WHERE unit_kind = 'custom_count'
                   AND lower(trim(unit_value)) = lower(trim(?2))",
                params![label, unit.label],
            )
            .map_err(|error| error.to_string())?;
        transaction
            .execute(
                "UPDATE ingredients
                 SET default_unit_value = ?1
                 WHERE default_unit_kind = 'custom_count'
                   AND lower(trim(default_unit_value)) = lower(trim(?2))",
                params![label, unit.label],
            )
            .map_err(|error| error.to_string())?;
        transaction.commit().map_err(|error| error.to_string())?;
        Self::load_unit(&connection, id)
    }

    pub fn archive_unit(&self, id: i64) -> Result<Unit, String> {
        self.update_archive_status("units", id, true)?;
        Self::load_unit(&self.connection()?, id)
    }

    pub fn restore_unit(&self, id: i64) -> Result<Unit, String> {
        self.update_archive_status("units", id, false)?;
        Self::load_unit(&self.connection()?, id)
    }

    pub fn delete_archived_unit(&self, id: i64) -> Result<(), String> {
        let connection = self.connection()?;
        let unit = Self::load_unit(&connection, id)?;
        if !unit.is_archived {
            return Err("Only archived units can be permanently deleted.".into());
        }
        if unit_reference_count(&connection, &unit)? > 0 {
            return Err("Unit is still referenced.".into());
        }
        connection
            .execute("DELETE FROM units WHERE id = ?1", [id])
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn list_qualitative_amount_presets(&self) -> Result<Vec<QualitativeAmountPreset>, String> {
        let connection = self.connection()?;
        let mut statement = connection
            .prepare(
                "SELECT id, label, archived FROM qualitative_amount_presets
                 WHERE archived = 0 ORDER BY label COLLATE NOCASE, label",
            )
            .map_err(|error| error.to_string())?;
        let presets = statement
            .query_map([], qualitative_amount_preset_from_row)
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        Ok(presets)
    }

    pub fn list_archived_qualitative_amount_presets(
        &self,
    ) -> Result<Vec<ArchivedQualitativeAmountPreset>, String> {
        let connection = self.connection()?;
        let mut statement = connection
            .prepare(
                "SELECT id, label, archived FROM qualitative_amount_presets
                 WHERE archived = 1 ORDER BY label COLLATE NOCASE, label",
            )
            .map_err(|error| error.to_string())?;
        let presets = statement
            .query_map([], |row| {
                Ok(QualitativeAmountPreset {
                    id: row.get(0)?,
                    label: row.get(1)?,
                    is_archived: row.get(2)?,
                })
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        presets
            .into_iter()
            .map(|preset| {
                Ok(ArchivedQualitativeAmountPreset {
                    reference_count: preset_reference_count(&connection, preset.id)?,
                    preset,
                })
            })
            .collect()
    }

    pub fn create_qualitative_amount_preset(
        &self,
        label: &str,
    ) -> Result<QualitativeAmountPreset, String> {
        let label = validate_catalog_label(label)?;
        let connection = self.connection()?;
        let exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM qualitative_amount_presets
                 WHERE lower(trim(label)) = lower(trim(?1)))",
                [&label],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if exists {
            return Err("A qualitative amount with this label already exists.".into());
        }
        connection
            .execute(
                "INSERT INTO qualitative_amount_presets (label, archived) VALUES (?1, 0)",
                [&label],
            )
            .map_err(|error| error.to_string())?;
        Self::load_qualitative_amount_preset(&connection, connection.last_insert_rowid())
    }

    pub fn rename_qualitative_amount_preset(
        &self,
        id: i64,
        label: &str,
    ) -> Result<QualitativeAmountPreset, String> {
        let label = validate_catalog_label(label)?;
        let connection = self.connection()?;
        Self::load_qualitative_amount_preset(&connection, id)?;
        let exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM qualitative_amount_presets
                 WHERE lower(trim(label)) = lower(trim(?1)) AND id <> ?2)",
                params![&label, id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if exists {
            return Err("A qualitative amount with this label already exists.".into());
        }
        connection
            .execute(
                "UPDATE qualitative_amount_presets SET label = ?1 WHERE id = ?2",
                params![label, id],
            )
            .map_err(|error| error.to_string())?;
        Self::load_qualitative_amount_preset(&connection, id)
    }

    pub fn archive_qualitative_amount_preset(
        &self,
        id: i64,
    ) -> Result<QualitativeAmountPreset, String> {
        self.update_archive_status("qualitative_amount_presets", id, true)?;
        Self::load_qualitative_amount_preset(&self.connection()?, id)
    }

    pub fn restore_qualitative_amount_preset(
        &self,
        id: i64,
    ) -> Result<QualitativeAmountPreset, String> {
        self.update_archive_status("qualitative_amount_presets", id, false)?;
        Self::load_qualitative_amount_preset(&self.connection()?, id)
    }

    pub fn delete_archived_qualitative_amount_preset(&self, id: i64) -> Result<(), String> {
        let connection = self.connection()?;
        let preset = Self::load_qualitative_amount_preset(&connection, id)?;
        if !preset.is_archived {
            return Err("Only archived qualitative amounts can be permanently deleted.".into());
        }
        if preset_reference_count(&connection, id)? > 0 {
            return Err("Qualitative amount is still referenced.".into());
        }
        connection
            .execute("DELETE FROM qualitative_amount_presets WHERE id = ?1", [id])
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    fn load_unit(connection: &Connection, id: i64) -> Result<Unit, String> {
        connection
            .query_row(
                "SELECT id, is_builtin, label, archived FROM units WHERE id = ?1",
                [id],
                |row| {
                    Ok(Unit {
                        id: row.get(0)?,
                        origin: if row.get::<_, bool>(1)? {
                            UnitOrigin::BuiltInCount
                        } else {
                            UnitOrigin::CustomCount
                        },
                        label: row.get(2)?,
                        is_archived: row.get(3)?,
                    })
                },
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Unit not found.".to_owned())
    }

    fn load_qualitative_amount_preset(
        connection: &Connection,
        id: i64,
    ) -> Result<QualitativeAmountPreset, String> {
        connection
            .query_row(
                "SELECT id, label, archived FROM qualitative_amount_presets WHERE id = ?1",
                [id],
                |row| {
                    Ok(QualitativeAmountPreset {
                        id: row.get(0)?,
                        label: row.get(1)?,
                        is_archived: row.get(2)?,
                    })
                },
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Qualitative amount not found.".to_owned())
    }

    pub fn list(&self, query: Option<&str>) -> Result<Vec<Recipe>, String> {
        self.list_by_archive_status(query, false)
    }

    fn list_by_archive_status(
        &self,
        query: Option<&str>,
        archived: bool,
    ) -> Result<Vec<Recipe>, String> {
        let connection = self.connection()?;
        let mut statement = connection
            .prepare("SELECT id FROM recipes WHERE archived = ?1")
            .map_err(|error| error.to_string())?;
        let ids = statement
            .query_map([archived], |row| row.get::<_, i64>(0))
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;

        let mut recipes = ids
            .into_iter()
            .map(|id| Self::load(&connection, id))
            .collect::<Result<Vec<_>, _>>()?;

        if let Some(query) = query.map(str::trim).filter(|query| !query.is_empty()) {
            let terms = query
                .split_whitespace()
                .map(str::to_lowercase)
                .collect::<Vec<_>>();
            let mut ranked = recipes
                .into_iter()
                .filter_map(|recipe| Self::search_rank(&recipe, &terms).map(|rank| (rank, recipe)))
                .collect::<Vec<_>>();
            ranked.sort_by(|(left_rank, left), (right_rank, right)| {
                left_rank
                    .cmp(right_rank)
                    .then_with(|| left.title.to_lowercase().cmp(&right.title.to_lowercase()))
                    .then_with(|| left.title.cmp(&right.title))
                    .then_with(|| left.id.cmp(&right.id))
            });
            recipes = ranked.into_iter().map(|(_, recipe)| recipe).collect();
        } else {
            recipes.sort_by(|left, right| {
                left.title
                    .to_lowercase()
                    .cmp(&right.title.to_lowercase())
                    .then_with(|| left.title.cmp(&right.title))
                    .then_with(|| left.id.cmp(&right.id))
            });
        }

        Ok(recipes)
    }

    pub fn list_archived_recipes(
        &self,
        query: Option<&str>,
    ) -> Result<Vec<ArchivedRecipe>, String> {
        let recipes = self.list_by_archive_status(query, true)?;
        let connection = self.connection()?;
        recipes
            .into_iter()
            .map(|recipe| {
                let reference_count: usize = connection
                    .query_row(
                        "SELECT COUNT(*) FROM event_recipe_entries WHERE recipe_id = ?1",
                        [recipe.id],
                        |row| row.get(0),
                    )
                    .map_err(|error| error.to_string())?;
                Ok(ArchivedRecipe {
                    recipe,
                    reference_count,
                })
            })
            .collect()
    }

    pub fn archive_recipe(&self, id: i64) -> Result<Recipe, String> {
        self.update_archive_status("recipes", id, true)?;
        Self::load(&self.connection()?, id)
    }

    pub fn restore_recipe(&self, id: i64) -> Result<Recipe, String> {
        self.update_archive_status("recipes", id, false)?;
        Self::load(&self.connection()?, id)
    }

    pub fn delete_archived_recipe(&self, id: i64) -> Result<(), String> {
        self.delete_archived_item(
            "recipes",
            id,
            "SELECT COUNT(*) FROM event_recipe_entries WHERE recipe_id = ?1",
        )
    }

    pub fn archive_ingredient(&self, id: i64) -> Result<Ingredient, String> {
        self.update_archive_status("ingredients", id, true)?;
        self.load_ingredient(id)
    }

    pub fn restore_ingredient(&self, id: i64) -> Result<Ingredient, String> {
        self.update_archive_status("ingredients", id, false)?;
        self.load_ingredient(id)
    }

    pub fn delete_archived_ingredient(&self, id: i64) -> Result<(), String> {
        self.delete_archived_item(
            "ingredients",
            id,
            "SELECT COUNT(*) FROM recipe_ingredient_lines WHERE ingredient_id = ?1",
        )
    }

    fn update_archive_status(&self, table: &str, id: i64, archived: bool) -> Result<(), String> {
        let connection = self.connection()?;
        let changed = connection
            .execute(
                &format!("UPDATE {table} SET archived = ?1 WHERE id = ?2"),
                params![archived, id],
            )
            .map_err(|error| error.to_string())?;
        if changed == 0 {
            return Err("Catalog item not found.".into());
        }
        Ok(())
    }

    fn delete_archived_item(
        &self,
        table: &str,
        id: i64,
        reference_query: &str,
    ) -> Result<(), String> {
        let mut connection = self.connection()?;
        connection
            .execute_batch("PRAGMA foreign_keys = ON")
            .map_err(|error| error.to_string())?;
        let transaction = connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|error| error.to_string())?;
        let archived: Option<bool> = transaction
            .query_row(
                &format!("SELECT archived FROM {table} WHERE id = ?1"),
                [id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        let archived = archived.ok_or("Catalog item not found.")?;
        if !archived {
            return Err("Only archived catalog items can be permanently deleted.".into());
        }
        let references: usize = transaction
            .query_row(reference_query, [id], |row| row.get(0))
            .map_err(|error| error.to_string())?;
        if references > 0 {
            return Err("Catalog item is still referenced.".into());
        }
        transaction
            .execute(&format!("DELETE FROM {table} WHERE id = ?1"), [id])
            .map_err(|error| error.to_string())?;
        transaction.commit().map_err(|error| error.to_string())
    }

    fn load_ingredient(&self, id: i64) -> Result<Ingredient, String> {
        Self::load_ingredient_from(&self.connection()?, id)
    }

    fn load_ingredient_from(connection: &Connection, id: i64) -> Result<Ingredient, String> {
        let (id, name, is_archived, unit_kind, unit_value, preset_id) = connection
            .query_row(
                "SELECT id, name, archived, default_unit_kind, default_unit_value,
                        default_qualitative_preset_id
                 FROM ingredients WHERE id = ?1",
                [id],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, bool>(2)?,
                        row.get::<_, Option<String>>(3)?,
                        row.get::<_, Option<String>>(4)?,
                        row.get::<_, Option<i64>>(5)?,
                    ))
                },
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Ingredient not found.".to_owned())?;
        Ok(Ingredient {
            id,
            name,
            is_archived,
            default_amount: load_default_amount(connection, unit_kind, unit_value, preset_id)?,
        })
    }

    fn search_rank(recipe: &Recipe, terms: &[String]) -> Option<u8> {
        let matches = |value: &str| {
            let value = value.to_lowercase();
            terms.iter().any(|term| value.contains(term))
        };
        if matches(&recipe.title) {
            Some(0)
        } else if recipe
            .ingredient_lines
            .iter()
            .any(|line| matches(&line.ingredient.name))
        {
            Some(1)
        } else if recipe.tags.iter().any(|tag| matches(tag)) {
            Some(2)
        } else {
            None
        }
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
        let ingredient_lines = input
            .ingredient_lines
            .iter()
            .map(validate_ingredient_line)
            .collect::<Result<Vec<_>, _>>()?;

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

        let will_be_complete = input
            .recipe_yield
            .is_some_and(|yield_count| yield_count > 0)
            && !ingredient_lines.is_empty();
        if !will_be_complete && input.id.is_some() {
            let referenced: bool = transaction
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM event_recipe_entries WHERE recipe_id = ?1)",
                    [id],
                    |row| row.get(0),
                )
                .map_err(|error| error.to_string())?;
            if referenced {
                return Err(
                    "A Recipe used by an Event must keep a yield and at least one ingredient line."
                        .into(),
                );
            }
        }

        transaction
            .execute("DELETE FROM recipe_steps WHERE recipe_id = ?1", [id])
            .map_err(|error| error.to_string())?;
        transaction
            .execute("DELETE FROM recipe_tags WHERE recipe_id = ?1", [id])
            .map_err(|error| error.to_string())?;
        transaction
            .execute(
                "DELETE FROM recipe_ingredient_lines WHERE recipe_id = ?1",
                [id],
            )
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
        for (position, (line, validated)) in input
            .ingredient_lines
            .iter()
            .zip(ingredient_lines)
            .enumerate()
        {
            transaction
                .execute(
                    "INSERT INTO recipe_ingredient_lines
                     (recipe_id, position, ingredient_id, quantity, qualitative_amount,
                      unit_kind, unit_value)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        id,
                        position as i64,
                        line.ingredient_id,
                        validated.quantity,
                        validated.qualitative_amount,
                        validated.unit_kind,
                        validated.unit_value
                    ],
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
        let ingredient_lines = Self::load_ingredient_lines(connection, id)?;
        let ingredient_line_count = ingredient_lines.len();

        Ok(Recipe {
            id,
            title,
            description,
            recipe_yield,
            prep_time_minutes,
            cook_time_minutes,
            steps,
            tags,
            ingredient_lines,
            ingredient_line_count,
            is_complete: recipe_yield.is_some_and(|yield_count| yield_count > 0)
                && ingredient_line_count > 0,
        })
    }

    pub(crate) fn load_ingredient_lines(
        connection: &Connection,
        recipe_id: i64,
    ) -> Result<Vec<RecipeIngredientLine>, String> {
        let mut statement = connection
            .prepare(
                "SELECT l.position, i.id, i.name, i.archived, l.quantity, l.qualitative_amount,
                        l.unit_kind, l.unit_value, i.default_unit_kind, i.default_unit_value,
                        i.default_qualitative_preset_id
                 FROM recipe_ingredient_lines l
                 JOIN ingredients i ON i.id = l.ingredient_id
                 WHERE l.recipe_id = ?1 ORDER BY l.position",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([recipe_id], |row| {
                Ok((
                    row.get::<_, usize>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, bool>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, Option<String>>(5)?,
                    row.get::<_, Option<String>>(6)?,
                    row.get::<_, Option<String>>(7)?,
                    row.get::<_, Option<String>>(8)?,
                    row.get::<_, Option<String>>(9)?,
                    row.get::<_, Option<i64>>(10)?,
                ))
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;

        rows.into_iter()
            .map(
                |(
                    position,
                    ingredient_id,
                    name,
                    is_archived,
                    quantity,
                    qualitative_amount,
                    kind,
                    value,
                    default_unit_kind,
                    default_unit_value,
                    default_qualitative_preset_id,
                )| {
                    let unit = match (kind, value) {
                        (Some(kind), Some(value)) => Some(IngredientUnit {
                            kind: IngredientUnitKind::from_str(&kind)?,
                            value,
                        }),
                        (None, None) => None,
                        _ => return Err("Invalid stored ingredient unit.".into()),
                    };
                    Ok(RecipeIngredientLine {
                        position,
                        ingredient: Ingredient {
                            id: ingredient_id,
                            name,
                            is_archived,
                            default_amount: load_default_amount(
                                connection,
                                default_unit_kind,
                                default_unit_value,
                                default_qualitative_preset_id,
                            )?,
                        },
                        quantity,
                        qualitative_amount,
                        unit,
                    })
                },
            )
            .collect()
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

impl EventStore {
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
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL CHECK (length(trim(name)) > 0),
                guest_count INTEGER NOT NULL CHECK (guest_count > 0)
            );
            CREATE TABLE IF NOT EXISTS meal_services (
                id INTEGER PRIMARY KEY,
                event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                name TEXT NOT NULL CHECK (length(trim(name)) > 0),
                date_time TEXT,
                guest_count INTEGER CHECK (guest_count IS NULL OR guest_count > 0),
                position INTEGER NOT NULL,
                UNIQUE (event_id, position)
            );
            CREATE TABLE IF NOT EXISTS courses (
                id INTEGER PRIMARY KEY,
                meal_service_id INTEGER NOT NULL REFERENCES meal_services(id) ON DELETE CASCADE,
                name TEXT NOT NULL CHECK (length(trim(name)) > 0),
                guest_count INTEGER CHECK (guest_count IS NULL OR guest_count > 0),
                position INTEGER NOT NULL,
                UNIQUE (meal_service_id, position)
            );
            CREATE TABLE IF NOT EXISTS event_recipe_entries (
                id INTEGER PRIMARY KEY,
                course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                recipe_id INTEGER NOT NULL REFERENCES recipes(id),
                guest_count INTEGER CHECK (guest_count IS NULL OR guest_count > 0),
                position INTEGER NOT NULL,
                UNIQUE (course_id, position)
            );
            ",
            )
            .map_err(|error| error.to_string())
    }

    pub fn save(&self, input: EventInput) -> Result<Event, String> {
        if input.name.trim().is_empty() {
            return Err("Event name is required.".into());
        }
        if input.guest_count <= 0 {
            return Err("Event guest count must be a positive whole number.".into());
        }
        for service in &input.meal_services {
            if service.name.trim().is_empty() {
                return Err("Meal-service name is required.".into());
            }
            if service.guest_count.is_some_and(|count| count <= 0) {
                return Err("Meal-service guest count must be a positive whole number.".into());
            }
            for course in &service.courses {
                if course.name.trim().is_empty() {
                    return Err("Course name is required.".into());
                }
                if course.guest_count.is_some_and(|count| count <= 0) {
                    return Err("Course guest count must be a positive whole number.".into());
                }
                for entry in &course.entries {
                    if entry.guest_count.is_some_and(|count| count <= 0) {
                        return Err(
                            "Recipe-entry guest count must be a positive whole number.".into()
                        );
                    }
                }
            }
        }

        let mut connection = self.connection()?;
        let transaction = connection
            .transaction()
            .map_err(|error| error.to_string())?;
        let event_id = if let Some(id) = input.id {
            let updated = transaction
                .execute(
                    "UPDATE events SET name = ?1, guest_count = ?2 WHERE id = ?3",
                    params![input.name.trim(), input.guest_count, id],
                )
                .map_err(|error| error.to_string())?;
            if updated == 0 {
                return Err("Event not found.".into());
            }
            id
        } else {
            transaction
                .execute(
                    "INSERT INTO events (name, guest_count) VALUES (?1, ?2)",
                    params![input.name.trim(), input.guest_count],
                )
                .map_err(|error| error.to_string())?;
            transaction.last_insert_rowid()
        };

        for service in &input.meal_services {
            for course in &service.courses {
                for entry in &course.entries {
                    let (recipe_yield, line_count): (Option<i64>, i64) = transaction.query_row(
                        "SELECT r.recipe_yield,
                                (SELECT COUNT(*) FROM recipe_ingredient_lines WHERE recipe_id = r.id)
                         FROM recipes r WHERE r.id = ?1",
                        [entry.recipe_id],
                        |row| Ok((row.get(0)?, row.get(1)?)),
                    ).map_err(|error| error.to_string())?;
                    if !recipe_yield.is_some_and(|yield_count| yield_count > 0) || line_count == 0 {
                        return Err("Only complete Recipes can be added to an Event.".into());
                    }
                }
            }
        }

        transaction
            .execute("DELETE FROM meal_services WHERE event_id = ?1", [event_id])
            .map_err(|error| error.to_string())?;

        for service in &input.meal_services {
            transaction
                .execute(
                    "INSERT INTO meal_services
                 (event_id, name, date_time, guest_count, position)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![
                        event_id,
                        service.name.trim(),
                        service
                            .date_time
                            .as_deref()
                            .filter(|value| !value.trim().is_empty()),
                        service.guest_count,
                        service.position as i64
                    ],
                )
                .map_err(|error| error.to_string())?;
            let service_id = transaction.last_insert_rowid();
            for course in &service.courses {
                transaction
                    .execute(
                        "INSERT INTO courses
                     (meal_service_id, name, guest_count, position)
                     VALUES (?1, ?2, ?3, ?4)",
                        params![
                            service_id,
                            course.name.trim(),
                            course.guest_count,
                            course.position as i64
                        ],
                    )
                    .map_err(|error| error.to_string())?;
                let course_id = transaction.last_insert_rowid();
                for entry in &course.entries {
                    transaction
                        .execute(
                            "INSERT INTO event_recipe_entries
                         (course_id, recipe_id, guest_count, position)
                         VALUES (?1, ?2, ?3, ?4)",
                            params![
                                course_id,
                                entry.recipe_id,
                                entry.guest_count,
                                entry.position as i64,
                            ],
                        )
                        .map_err(|error| error.to_string())?;
                }
            }
        }
        transaction.commit().map_err(|error| error.to_string())?;
        Self::load(&connection, event_id)
    }

    pub fn list(&self) -> Result<Vec<Event>, String> {
        let connection = self.connection()?;
        let mut statement = connection
            .prepare("SELECT id FROM events")
            .map_err(|error| error.to_string())?;
        let ids = statement
            .query_map([], |row| row.get::<_, i64>(0))
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;

        let mut events = ids
            .into_iter()
            .map(|id| Self::load(&connection, id))
            .collect::<Result<Vec<_>, _>>()?;

        events.sort_by(|left, right| {
            let left_range = left.date_range.as_ref();
            let right_range = right.date_range.as_ref();
            match (left_range, right_range) {
                (Some(left_range), Some(right_range)) => left_range
                    .start
                    .cmp(&right_range.start)
                    .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase())),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => left.name.to_lowercase().cmp(&right.name.to_lowercase()),
            }
        });
        Ok(events)
    }

    pub fn delete(&self, id: i64) -> Result<(), String> {
        let connection = self.connection()?;
        let deleted = connection
            .execute("DELETE FROM events WHERE id = ?1", [id])
            .map_err(|error| error.to_string())?;
        if deleted == 0 {
            return Err("Event not found.".into());
        }
        Ok(())
    }

    fn load(connection: &Connection, id: i64) -> Result<Event, String> {
        let (name, guest_count): (String, i64) = connection
            .query_row(
                "SELECT name, guest_count FROM events WHERE id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(|error| error.to_string())?;

        let mut statement = connection
            .prepare(
                "SELECT id, name, date_time, guest_count, position
             FROM meal_services WHERE event_id = ?1
             ORDER BY CASE WHEN date_time IS NULL THEN 1 ELSE 0 END,
                      date_time ASC, position ASC",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<i64>>(3)?,
                    row.get::<_, usize>(4)?,
                ))
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;

        let mut dated = Vec::new();
        let mut undated = Vec::new();
        let mut meal_services = Vec::new();
        for (service_id, name, date_time, service_guest_count, position) in rows {
            let effective_guest_count = service_guest_count.unwrap_or(guest_count);
            let course_rows = {
                let mut course_statement = connection
                    .prepare(
                        "SELECT id, name, guest_count, position
                     FROM courses WHERE meal_service_id = ?1 ORDER BY position",
                    )
                    .map_err(|error| error.to_string())?;
                let rows = course_statement
                    .query_map([service_id], |row| {
                        Ok((
                            row.get::<_, i64>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, Option<i64>>(2)?,
                            row.get::<_, usize>(3)?,
                        ))
                    })
                    .map_err(|error| error.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|error| error.to_string())?;
                rows
            };
            let mut courses = Vec::new();
            for (course_id, name, course_guest_count, position) in course_rows {
                let course_effective_guest_count =
                    course_guest_count.unwrap_or(effective_guest_count);
                courses.push(Course {
                    id: course_id,
                    name,
                    guest_count: course_guest_count,
                    effective_guest_count: course_effective_guest_count,
                    position,
                    entries: Self::load_entries(
                        &connection,
                        course_id,
                        course_effective_guest_count,
                    )?,
                });
            }

            let service = MealService {
                id: service_id,
                name,
                date_time: date_time.clone(),
                guest_count: service_guest_count,
                effective_guest_count,
                position,
                courses,
            };
            if let Some(date) = date_time {
                dated.push(date);
            } else {
                undated.push(());
            }
            meal_services.push(service);
        }
        let date_range = if dated.is_empty() {
            None
        } else {
            Some(EventDateRange {
                start: dated.iter().min().unwrap().clone(),
                end: dated.iter().max().unwrap().clone(),
            })
        };
        let shopping_list = build_shopping_list(connection, &meal_services)?;
        let _ = undated;
        Ok(Event {
            id,
            name,
            guest_count,
            date_range,
            meal_services,
            shopping_list,
        })
    }

    fn load_entries(
        connection: &Connection,
        course_id: i64,
        course_guest_count: i64,
    ) -> Result<Vec<EventRecipeEntry>, String> {
        let mut statement = connection
            .prepare(
                "SELECT e.id, e.recipe_id, e.guest_count, e.position, r.title, r.recipe_yield
             FROM event_recipe_entries e
             JOIN recipes r ON r.id = e.recipe_id
             WHERE e.course_id = ?1 ORDER BY e.position",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([course_id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, Option<i64>>(2)?,
                    row.get::<_, usize>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, Option<i64>>(5)?,
                ))
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;

        rows.into_iter()
            .map(
                |(id, recipe_id, guest_count, position, recipe_title, recipe_yield)| {
                    let effective_guest_count = guest_count.unwrap_or(course_guest_count);
                    let recipe_yield = recipe_yield.ok_or("Linked Recipe is incomplete.")?;
                    let ingredient_lines =
                        RecipeStore::load_ingredient_lines(connection, recipe_id)?
                            .into_iter()
                            .enumerate()
                            .map(|(line_position, line)| {
                                let display_quantity = match line.quantity.as_deref() {
                                    Some(quantity) => Some(scale_quantity_for_display(
                                        quantity,
                                        recipe_yield,
                                        effective_guest_count,
                                        line.unit.as_ref(),
                                    )?),
                                    None => None,
                                };
                                Ok(ScaledIngredientLine {
                                    position: line_position,
                                    ingredient: line.ingredient,
                                    display_quantity,
                                    qualitative_amount: line.qualitative_amount,
                                    unit: line.unit,
                                })
                            })
                            .collect::<Result<Vec<_>, String>>()?;
                    Ok(EventRecipeEntry {
                        id,
                        recipe_id,
                        recipe_title,
                        guest_count,
                        effective_guest_count,
                        position,
                        ingredient_lines,
                    })
                },
            )
            .collect()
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

fn ensure_archive_column(connection: &Connection, table: &str) -> Result<(), String> {
    let mut statement = connection
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|error| error.to_string())?;
    let columns = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    if !columns.iter().any(|column| column == "archived") {
        connection
            .execute_batch(&format!(
                "ALTER TABLE {table} ADD COLUMN archived INTEGER NOT NULL DEFAULT 0
                 CHECK (archived IN (0, 1))"
            ))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn ensure_column(
    connection: &Connection,
    table: &str,
    column: &str,
    definition: &str,
) -> Result<(), String> {
    let mut statement = connection
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|error| error.to_string())?;
    let columns = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    if !columns.iter().any(|existing| existing == column) {
        connection
            .execute_batch(&format!(
                "ALTER TABLE {table} ADD COLUMN {column} {definition}"
            ))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn migrate_default_amount_units(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "UPDATE ingredients
             SET default_unit_kind = (
                     SELECT CASE WHEN u.is_builtin = 1
                                 THEN 'built_in_count' ELSE 'custom_count' END
                     FROM units u WHERE u.id = ingredients.default_unit_id
                 ),
                 default_unit_value = (
                     SELECT u.label FROM units u WHERE u.id = ingredients.default_unit_id
                 )
             WHERE default_unit_id IS NOT NULL
               AND default_unit_kind IS NULL
               AND default_unit_value IS NULL;
             UPDATE ingredients SET default_unit_id = NULL WHERE default_unit_id IS NOT NULL;",
        )
        .map_err(|error| error.to_string())
}

fn ensure_unitless_ingredient_lines(connection: &Connection) -> Result<(), String> {
    let table_sql: String = connection
        .query_row(
            "SELECT sql FROM sqlite_master
             WHERE type = 'table' AND name = 'recipe_ingredient_lines'",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if !table_sql.contains("unit_kind IS NOT NULL AND unit_value IS NOT NULL") {
        return Ok(());
    }

    let transaction = connection
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    transaction
        .execute_batch(
            "CREATE TABLE recipe_ingredient_lines_rebuilt (
                 id INTEGER PRIMARY KEY,
                 recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                 position INTEGER NOT NULL,
                 ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
                 quantity TEXT,
                 qualitative_amount TEXT,
                 unit_kind TEXT,
                 unit_value TEXT,
                 CHECK (
                     ((unit_kind IS NULL) = (unit_value IS NULL))
                     AND (
                         (quantity IS NOT NULL AND qualitative_amount IS NULL)
                         OR
                         (quantity IS NULL AND qualitative_amount IS NOT NULL
                             AND unit_kind IS NULL AND unit_value IS NULL)
                     )
                 ),
                 UNIQUE (recipe_id, position)
             );
             INSERT INTO recipe_ingredient_lines_rebuilt
                 (id, recipe_id, position, ingredient_id, quantity, qualitative_amount,
                  unit_kind, unit_value)
             SELECT id, recipe_id, position, ingredient_id, quantity, qualitative_amount,
                    unit_kind, unit_value
             FROM recipe_ingredient_lines;
             DROP TABLE recipe_ingredient_lines;
             ALTER TABLE recipe_ingredient_lines_rebuilt RENAME TO recipe_ingredient_lines;",
        )
        .map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())
}

fn seed_unit_catalog(connection: &mut Connection) -> Result<(), String> {
    let seeded: bool = connection
        .query_row(
            "SELECT seeded FROM catalog_seed_state WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if seeded {
        return Ok(());
    }

    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    for key in BUILT_IN_COUNT_UNITS {
        transaction
            .execute(
                "INSERT OR IGNORE INTO units (identity_key, label, is_builtin, archived)
                 VALUES (?1, ?2, 1, 0)",
                params![format!("builtin:{key}"), key],
            )
            .map_err(|error| error.to_string())?;
    }
    transaction
        .execute(
            "INSERT OR IGNORE INTO units (identity_key, label, is_builtin, archived)
             SELECT 'custom:' || lower(trim(unit_value)), trim(unit_value), 0, 0
             FROM recipe_ingredient_lines
             WHERE unit_kind = 'custom_count'
               AND length(trim(unit_value)) > 0
               AND lower(trim(unit_value)) NOT IN ('g', 'kg', 'ml', 'l')
             GROUP BY lower(trim(unit_value))",
            [],
        )
        .map_err(|error| error.to_string())?;
    transaction
        .execute("UPDATE catalog_seed_state SET seeded = 1 WHERE id = 1", [])
        .map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())
}

fn validate_catalog_label(label: &str) -> Result<String, String> {
    let label = label.trim();
    if label.is_empty() {
        return Err("A label is required.".into());
    }
    Ok(label.to_owned())
}

fn validate_default_amount(
    connection: &Connection,
    default_amount: &IngredientDefaultAmountInput,
) -> Result<(Option<String>, Option<String>, Option<i64>), String> {
    match default_amount.kind {
        IngredientDefaultAmountKind::Unit => {
            let unit = default_amount
                .unit
                .as_ref()
                .ok_or("Ingredient default unit is required.")?;
            let value = unit.validate()?;
            if matches!(
                unit.kind,
                IngredientUnitKind::BuiltInCount | IngredientUnitKind::CustomCount
            ) {
                let exists: bool = connection
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM units
                         WHERE is_builtin = ?1 AND lower(trim(label)) = lower(trim(?2)))",
                        params![unit.kind == IngredientUnitKind::BuiltInCount, value],
                        |row| row.get(0),
                    )
                    .map_err(|error| error.to_string())?;
                if !exists {
                    return Err("Ingredient default unit not found.".into());
                }
            }
            Ok((Some(unit.kind.as_str().to_owned()), Some(value), None))
        }
        IngredientDefaultAmountKind::QualitativePreset => {
            let preset_id = default_amount
                .qualitative_preset_id
                .ok_or("Ingredient default qualitative amount is required.")?;
            let exists: bool = connection
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM qualitative_amount_presets WHERE id = ?1)",
                    [preset_id],
                    |row| row.get(0),
                )
                .map_err(|error| error.to_string())?;
            if !exists {
                return Err("Ingredient default amount not found.".into());
            }
            Ok((None, None, Some(preset_id)))
        }
    }
}

fn load_default_amount(
    connection: &Connection,
    unit_kind: Option<String>,
    unit_value: Option<String>,
    preset_id: Option<i64>,
) -> Result<Option<IngredientDefaultAmount>, String> {
    match (unit_kind, unit_value) {
        (Some(kind), Some(value)) => {
            let kind = IngredientUnitKind::from_str(&kind)?;
            let is_archived = match kind {
                IngredientUnitKind::Mass | IngredientUnitKind::Volume => false,
                IngredientUnitKind::BuiltInCount | IngredientUnitKind::CustomCount => {
                    catalog_unit_is_archived(connection, kind, &value)?
                }
            };
            return Ok(Some(IngredientDefaultAmount {
                kind: IngredientDefaultAmountKind::Unit,
                unit: Some(IngredientUnit { kind, value }),
                qualitative_preset_id: None,
                qualitative_amount: None,
                is_archived,
            }));
        }
        (None, None) => {}
        _ => return Err("Invalid stored ingredient default unit.".into()),
    }
    if let Some(preset_id) = preset_id {
        let preset = RecipeStore::load_qualitative_amount_preset(connection, preset_id)?;
        return Ok(Some(IngredientDefaultAmount {
            kind: IngredientDefaultAmountKind::QualitativePreset,
            unit: None,
            qualitative_preset_id: Some(preset.id),
            qualitative_amount: Some(preset.label),
            is_archived: preset.is_archived,
        }));
    }
    Ok(None)
}

fn catalog_unit_is_archived(
    connection: &Connection,
    kind: IngredientUnitKind,
    value: &str,
) -> Result<bool, String> {
    connection
        .query_row(
            "SELECT archived FROM units
             WHERE is_builtin = ?1 AND lower(trim(label)) = lower(trim(?2))
             LIMIT 1",
            params![kind == IngredientUnitKind::BuiltInCount, value],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())
        .map(|archived| archived.unwrap_or(false))
}

fn unit_reference_count(connection: &Connection, unit: &Unit) -> Result<usize, String> {
    let (unit_kind, unit_value) = match unit.origin {
        UnitOrigin::BuiltInCount => ("built_in_count", unit.label.as_str()),
        UnitOrigin::CustomCount => ("custom_count", unit.label.as_str()),
    };
    let lines: usize = connection
        .query_row(
            "SELECT COUNT(*) FROM recipe_ingredient_lines
             WHERE unit_kind = ?1 AND lower(trim(unit_value)) = lower(trim(?2))",
            params![unit_kind, unit_value],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    let defaults: usize = connection
        .query_row(
            "SELECT COUNT(*) FROM ingredients
             WHERE default_unit_kind = ?1
               AND lower(trim(default_unit_value)) = lower(trim(?2))",
            params![unit_kind, unit_value],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    Ok(lines + defaults)
}

fn preset_reference_count(connection: &Connection, preset_id: i64) -> Result<usize, String> {
    connection
        .query_row(
            "SELECT COUNT(*) FROM ingredients WHERE default_qualitative_preset_id = ?1",
            [preset_id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())
}

struct ValidatedIngredientLine {
    quantity: Option<String>,
    qualitative_amount: Option<String>,
    unit_kind: Option<String>,
    unit_value: Option<String>,
}

fn validate_ingredient_line(
    line: &RecipeIngredientLineInput,
) -> Result<ValidatedIngredientLine, String> {
    match (
        line.quantity.as_deref(),
        line.qualitative_amount.as_deref(),
        line.unit.as_ref(),
    ) {
        (Some(quantity), None, Some(unit)) => {
            let quantity = normalize_decimal(quantity)?;
            let unit_value = unit.validate()?;
            Ok(ValidatedIngredientLine {
                quantity: Some(quantity),
                qualitative_amount: None,
                unit_kind: Some(unit.kind.as_str().to_owned()),
                unit_value: Some(unit_value),
            })
        }
        (Some(quantity), None, None) => Ok(ValidatedIngredientLine {
            quantity: Some(normalize_decimal(quantity)?),
            qualitative_amount: None,
            unit_kind: None,
            unit_value: None,
        }),
        (None, Some(amount), None) if !amount.trim().is_empty() => Ok(ValidatedIngredientLine {
            quantity: None,
            qualitative_amount: Some(amount.trim().to_owned()),
            unit_kind: None,
            unit_value: None,
        }),
        _ => Err(
            "Ingredient lines require either a numeric amount or a qualitative amount."
                .into(),
        ),
    }
}

fn normalize_decimal(value: &str) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() || (value.contains(',') && value.contains('.')) {
        return Err("Ingredient quantity must be a decimal number.".into());
    }
    let value = value.replace(',', ".");
    let mut parts = value.split('.');
    let integer = parts.next().unwrap_or_default();
    let fraction = parts.next();
    if parts.next().is_some()
        || (integer.is_empty() && fraction.is_none())
        || !integer.chars().all(|character| character.is_ascii_digit())
        || fraction.is_some_and(|fraction| {
            fraction.is_empty() || !fraction.chars().all(|c| c.is_ascii_digit())
        })
    {
        return Err("Ingredient quantity must be a decimal number.".into());
    }
    let integer = if integer.is_empty() { "0" } else { integer };
    Ok(match fraction {
        Some(fraction) => format!("{integer}.{fraction}"),
        None => integer.to_owned(),
    })
}

#[derive(Clone)]
struct NumericAccumulator {
    key: String,
    ingredient: Ingredient,
    unit: Option<IngredientUnit>,
    numerator: i128,
    denominator: i128,
}

fn exact_scaled_fraction(
    quantity: &str,
    recipe_yield: i64,
    guest_count: i64,
) -> Result<(i128, i128), String> {
    let (integer, fraction) = quantity.split_once('.').unwrap_or((quantity, ""));
    let integer = if integer.is_empty() { "0" } else { integer };
    let mut numerator = integer
        .parse::<i128>()
        .map_err(|_| "Ingredient quantity must be a decimal number.".to_string())?;
    let mut denominator: i128 = 1;
    for digit in fraction.chars() {
        let digit = digit
            .to_digit(10)
            .ok_or("Ingredient quantity must be a decimal number.")?;
        numerator = numerator
            .checked_mul(10)
            .and_then(|value| value.checked_add(i128::from(digit)))
            .ok_or("Scaled ingredient quantity is too large.")?;
        denominator = denominator
            .checked_mul(10)
            .ok_or("Scaled ingredient quantity is too large.")?;
    }
    let numerator = numerator
        .checked_mul(i128::from(guest_count))
        .ok_or("Scaled ingredient quantity is too large.")?;
    let denominator = denominator
        .checked_mul(i128::from(recipe_yield))
        .ok_or("Scaled ingredient quantity is too large.")?;
    Ok((numerator, denominator))
}

fn greatest_common_divisor(left: i128, right: i128) -> i128 {
    let mut left = left.abs();
    let mut right = right.abs();
    while right != 0 {
        let remainder = left % right;
        left = right;
        right = remainder;
    }
    left
}

fn add_fraction(accumulator: &mut (i128, i128), left: i128, right: i128) {
    let divisor = greatest_common_divisor(accumulator.1, right);
    let left_scale = right / divisor;
    let right_scale = accumulator.1 / divisor;
    let mut numerator = accumulator.0 * left_scale + left * right_scale;
    let mut denominator = accumulator.1 * left_scale;
    let divisor = greatest_common_divisor(numerator, denominator);
    numerator /= divisor;
    denominator /= divisor;
    *accumulator = (numerator, denominator);
}

fn format_exact_fraction(numerator: i128, denominator: i128) -> Result<String, String> {
    let rounded = numerator
        .checked_mul(200)
        .and_then(|value| value.checked_add(denominator))
        .ok_or("Scaled ingredient quantity is too large.")?;
    let doubled_denominator = denominator
        .checked_mul(2)
        .ok_or("Scaled ingredient quantity is too large.")?;
    let rounded = rounded / doubled_denominator;
    let whole = rounded / 100;
    let fraction = rounded % 100;
    if fraction == 0 {
        Ok(whole.to_string())
    } else if fraction % 10 == 0 {
        Ok(format!("{whole}.{}", fraction / 10))
    } else {
        Ok(format!("{whole}.{fraction:02}"))
    }
}

fn round_half_up_fraction(numerator: i128, denominator: i128) -> Result<i128, String> {
    let rounded = numerator
        .checked_mul(2)
        .and_then(|value| value.checked_add(denominator))
        .ok_or("Scaled ingredient quantity is too large.")?;
    let doubled_denominator = denominator
        .checked_mul(2)
        .ok_or("Scaled ingredient quantity is too large.")?;
    Ok(rounded / doubled_denominator)
}

fn rounded_mass_volume_base_above_threshold(
    numerator: i128,
    denominator: i128,
) -> Result<Option<i128>, String> {
    let threshold = denominator
        .checked_mul(20)
        .ok_or("Scaled ingredient quantity is too large.")?;
    if numerator <= threshold {
        return Ok(None);
    }
    let step_denominator = denominator
        .checked_mul(10)
        .ok_or("Scaled ingredient quantity is too large.")?;
    let steps = round_half_up_fraction(numerator, step_denominator)?;
    Ok(Some(
        steps
            .checked_mul(10)
            .ok_or("Scaled ingredient quantity is too large.")?,
    ))
}

fn rounded_count_half_units(numerator: i128, denominator: i128) -> Result<i128, String> {
    let doubled = numerator
        .checked_mul(2)
        .ok_or("Scaled ingredient quantity is too large.")?;
    let half_units = round_half_up_fraction(doubled, denominator)?;
    Ok(if half_units == 0 && numerator != 0 {
        1
    } else {
        half_units
    })
}

fn format_half_units(half_units: i128) -> String {
    let whole = half_units / 2;
    if half_units % 2 == 0 {
        whole.to_string()
    } else {
        format!("{whole}.5")
    }
}

fn format_shopping_mass_volume(
    numerator: i128,
    denominator: i128,
    small_unit: &str,
    large_unit: &str,
) -> Result<(String, String), String> {
    match rounded_mass_volume_base_above_threshold(numerator, denominator)? {
        Some(rounded_base) if rounded_base >= 1000 => Ok((
            format_exact_fraction(rounded_base, 1000)?,
            large_unit.into(),
        )),
        Some(rounded_base) => Ok((rounded_base.to_string(), small_unit.into())),
        None => Ok((
            format_exact_fraction(numerator, denominator)?,
            small_unit.into(),
        )),
    }
}

fn build_shopping_list(
    connection: &Connection,
    meal_services: &[MealService],
) -> Result<ShoppingList, String> {
    let mut services = Vec::new();
    let mut event_entries: Vec<(
        Ingredient,
        Option<String>,
        Option<String>,
        Option<IngredientUnit>,
    )> = Vec::new();

    for service in meal_services {
        let mut service_entries = Vec::new();
        for course in &service.courses {
            for entry in &course.entries {
                let recipe_yield: i64 = connection
                    .query_row(
                        "SELECT recipe_yield FROM recipes WHERE id = ?1",
                        [entry.recipe_id],
                        |row| row.get(0),
                    )
                    .map_err(|error| error.to_string())?;
                for line in RecipeStore::load_ingredient_lines(connection, entry.recipe_id)? {
                    if let Some(quantity) = line.quantity {
                        let (numerator, denominator) = exact_scaled_fraction(
                            &quantity,
                            recipe_yield,
                            entry.effective_guest_count,
                        )?;
                        let item = (
                            line.ingredient,
                            Some(format!("{numerator}/{denominator}")),
                            None,
                            line.unit,
                        );
                        service_entries.push(item.clone());
                        event_entries.push(item);
                    } else if let Some(text) = line.qualitative_amount {
                        let item = (line.ingredient, None, Some(text), None);
                        service_entries.push(item.clone());
                        event_entries.push(item);
                    }
                }
            }
        }
        let converted = shopping_total_from_fraction_strings(&service_entries)?;
        services.push(MealServiceShoppingList {
            id: service.id,
            name: service.name.clone(),
            numeric_lines: converted.numeric_lines,
            qualitative_lines: converted.qualitative_lines,
        });
    }

    let event_total = shopping_total_from_fraction_strings(&event_entries)?;
    Ok(ShoppingList {
        meal_services: services,
        event_total,
    })
}

fn shopping_total_from_fraction_strings(
    entries: &[(
        Ingredient,
        Option<String>,
        Option<String>,
        Option<IngredientUnit>,
    )],
) -> Result<ShoppingTotal, String> {
    let mut numeric: Vec<NumericAccumulator> = Vec::new();
    let mut qualitative: Vec<ShoppingLine> = Vec::new();

    for (ingredient, quantity, qualitative_amount, unit) in entries {
        if let Some(text) = qualitative_amount {
            qualitative.push(ShoppingLine {
                position: qualitative.len(),
                ingredient: ingredient.clone(),
                display_quantity: None,
                qualitative_amount: Some(text.clone()),
                unit: None,
            });
            continue;
        }
        let Some(quantity) = quantity else {
            continue;
        };
        let (numerator, denominator) = quantity
            .split_once('/')
            .ok_or("Invalid shopping fraction.")?;
        let numerator = numerator
            .parse::<i128>()
            .map_err(|_| "Invalid shopping fraction.")?;
        let denominator = denominator
            .parse::<i128>()
            .map_err(|_| "Invalid shopping fraction.")?;
        let (key, normalized_unit, base_numerator) = match unit {
            None => (format!("unitless:{}", ingredient.id), None, numerator),
            Some(unit) => {
                let (key, unit, base) = match unit.kind {
                    IngredientUnitKind::Mass => {
                        let base = if unit.value == "kg" {
                            numerator * 1000
                        } else {
                            numerator
                        };
                        (
                            format!("mass:{}", ingredient.id),
                            IngredientUnit {
                                kind: unit.kind,
                                value: if unit.value == "kg" {
                                    "kg".into()
                                } else {
                                    "g".into()
                                },
                            },
                            base,
                        )
                    }
                    IngredientUnitKind::Volume => {
                        let base = if unit.value == "l" {
                            numerator * 1000
                        } else {
                            numerator
                        };
                        (
                            format!("volume:{}", ingredient.id),
                            IngredientUnit {
                                kind: unit.kind,
                                value: if unit.value == "l" {
                                    "l".into()
                                } else {
                                    "ml".into()
                                },
                            },
                            base,
                        )
                    }
                    IngredientUnitKind::BuiltInCount => (
                        format!("count:builtin:{}:{}", unit.value, ingredient.id),
                        unit.clone(),
                        numerator,
                    ),
                    IngredientUnitKind::CustomCount => (
                        format!(
                            "count:custom:{}:{}",
                            normalize_label(&unit.value),
                            ingredient.id
                        ),
                        IngredientUnit {
                            kind: unit.kind,
                            value: unit.value.trim().to_owned(),
                        },
                        numerator,
                    ),
                };
                (key, Some(unit), base)
            }
        };
        if let Some(accumulator) = numeric.iter_mut().find(|item| item.key == key) {
            let mut sum = (accumulator.numerator, accumulator.denominator);
            add_fraction(&mut sum, base_numerator, denominator);
            accumulator.numerator = sum.0;
            accumulator.denominator = sum.1;
        } else {
            numeric.push(NumericAccumulator {
                key,
                ingredient: ingredient.clone(),
                unit: normalized_unit,
                numerator: base_numerator,
                denominator,
            });
        }
    }

    let mut numeric_lines = Vec::new();
    for accumulator in numeric {
        let (display_quantity, unit) = match accumulator.unit {
            None => (
                format_half_units(rounded_count_half_units(
                    accumulator.numerator,
                    accumulator.denominator,
                )?),
                None,
            ),
            Some(unit) => {
                let kind = unit.kind;
                let (display_quantity, unit_value) = match kind {
                    IngredientUnitKind::Mass => format_shopping_mass_volume(
                        accumulator.numerator,
                        accumulator.denominator,
                        "g",
                        "kg",
                    )?,
                    IngredientUnitKind::Volume => format_shopping_mass_volume(
                        accumulator.numerator,
                        accumulator.denominator,
                        "ml",
                        "l",
                    )?,
                    IngredientUnitKind::BuiltInCount | IngredientUnitKind::CustomCount => (
                        format_half_units(rounded_count_half_units(
                            accumulator.numerator,
                            accumulator.denominator,
                        )?),
                        unit.value.clone(),
                    ),
                };
                (display_quantity, Some(IngredientUnit { kind, value: unit_value }))
            }
        };
        numeric_lines.push(ShoppingLine {
            position: numeric_lines.len(),
            ingredient: accumulator.ingredient,
            display_quantity: Some(display_quantity),
            qualitative_amount: None,
            unit,
        });
    }
    Ok(ShoppingTotal {
        numeric_lines,
        qualitative_lines: qualitative,
    })
}

fn scale_quantity_for_display(
    quantity: &str,
    recipe_yield: i64,
    guest_count: i64,
    unit: Option<&IngredientUnit>,
) -> Result<String, String> {
    let (numerator, denominator) = exact_scaled_fraction(quantity, recipe_yield, guest_count)?;
    let Some(unit) = unit else {
        return format_exact_fraction(numerator, denominator);
    };
    match unit.kind {
        IngredientUnitKind::Mass | IngredientUnitKind::Volume => {
            let factor: i128 = if matches!(unit.value.as_str(), "kg" | "l") {
                1000
            } else {
                1
            };
            let base_numerator = numerator
                .checked_mul(factor)
                .ok_or("Scaled ingredient quantity is too large.")?;
            match rounded_mass_volume_base_above_threshold(base_numerator, denominator)? {
                Some(rounded_base) => format_exact_fraction(rounded_base, factor),
                None => format_exact_fraction(numerator, denominator),
            }
        }
        IngredientUnitKind::BuiltInCount | IngredientUnitKind::CustomCount => Ok(
            format_half_units(rounded_count_half_units(numerator, denominator)?),
        ),
    }
}

fn normalize_label(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

#[tauri::command]
fn load_settings(store: State<'_, SettingsStore>) -> Result<Settings, String> {
    store.load()
}

#[tauri::command]
fn save_settings(
    language_preference: LanguagePreference,
    theme_preference: ThemePreference,
    export_template: ExportTemplate,
    store: State<'_, SettingsStore>,
) -> Result<Settings, String> {
    let settings = Settings {
        language_preference,
        theme_preference,
        export_template,
    };
    store.save(settings)?;
    Ok(settings)
}

fn library_database_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|error| error.to_string())
        .map(|data_dir| data_dir.join("settings.sqlite"))
}

#[tauri::command]
fn save_library_backup(output_path: String, app: tauri::AppHandle) -> Result<(), String> {
    let database_path = library_database_path(&app)?;
    save_library_backup_file(&database_path, &std::path::PathBuf::from(output_path))
}

#[tauri::command]
fn restore_library_backup(input_path: String, app: tauri::AppHandle) -> Result<(), String> {
    let database_path = library_database_path(&app)?;
    restore_library_backup_file(&database_path, &std::path::PathBuf::from(input_path))
}

#[tauri::command]
fn list_recipes(
    query: Option<String>,
    store: State<'_, RecipeStore>,
) -> Result<Vec<Recipe>, String> {
    store.list(query.as_deref())
}

#[tauri::command]
fn list_archived_recipes(
    query: Option<String>,
    store: State<'_, RecipeStore>,
) -> Result<Vec<ArchivedRecipe>, String> {
    store.list_archived_recipes(query.as_deref())
}

#[tauri::command]
fn save_recipe(recipe: RecipeInput, store: State<'_, RecipeStore>) -> Result<Recipe, String> {
    store.save(recipe)
}

#[tauri::command]
fn archive_recipe(id: i64, store: State<'_, RecipeStore>) -> Result<Recipe, String> {
    store.archive_recipe(id)
}

#[tauri::command]
fn restore_recipe(id: i64, store: State<'_, RecipeStore>) -> Result<Recipe, String> {
    store.restore_recipe(id)
}

#[tauri::command]
fn delete_archived_recipe(id: i64, store: State<'_, RecipeStore>) -> Result<(), String> {
    store.delete_archived_recipe(id)
}

#[tauri::command]
fn list_ingredients(store: State<'_, RecipeStore>) -> Result<Vec<Ingredient>, String> {
    store.list_ingredients()
}

#[tauri::command]
fn list_archived_ingredients(
    store: State<'_, RecipeStore>,
) -> Result<Vec<ArchivedIngredient>, String> {
    store.list_archived_ingredients()
}

#[tauri::command]
fn create_ingredient(
    name: String,
    default_amount: Option<IngredientDefaultAmountInput>,
    store: State<'_, RecipeStore>,
) -> Result<Ingredient, String> {
    store.create_ingredient_with_default(&name, default_amount.as_ref())
}

#[tauri::command]
fn set_ingredient_default_amount(
    id: i64,
    default_amount: Option<IngredientDefaultAmountInput>,
    store: State<'_, RecipeStore>,
) -> Result<Ingredient, String> {
    store.set_ingredient_default_amount(id, default_amount.as_ref())
}

#[tauri::command]
fn list_units(store: State<'_, RecipeStore>) -> Result<Vec<Unit>, String> {
    store.list_units()
}

#[tauri::command]
fn list_archived_units(store: State<'_, RecipeStore>) -> Result<Vec<ArchivedUnit>, String> {
    store.list_archived_units()
}

#[tauri::command]
fn create_unit(label: String, store: State<'_, RecipeStore>) -> Result<Unit, String> {
    store.create_unit(&label)
}

#[tauri::command]
fn rename_unit(id: i64, label: String, store: State<'_, RecipeStore>) -> Result<Unit, String> {
    store.rename_unit(id, &label)
}

#[tauri::command]
fn archive_unit(id: i64, store: State<'_, RecipeStore>) -> Result<Unit, String> {
    store.archive_unit(id)
}

#[tauri::command]
fn restore_unit(id: i64, store: State<'_, RecipeStore>) -> Result<Unit, String> {
    store.restore_unit(id)
}

#[tauri::command]
fn delete_archived_unit(id: i64, store: State<'_, RecipeStore>) -> Result<(), String> {
    store.delete_archived_unit(id)
}

#[tauri::command]
fn list_qualitative_amount_presets(
    store: State<'_, RecipeStore>,
) -> Result<Vec<QualitativeAmountPreset>, String> {
    store.list_qualitative_amount_presets()
}

#[tauri::command]
fn list_archived_qualitative_amount_presets(
    store: State<'_, RecipeStore>,
) -> Result<Vec<ArchivedQualitativeAmountPreset>, String> {
    store.list_archived_qualitative_amount_presets()
}

#[tauri::command]
fn create_qualitative_amount_preset(
    label: String,
    store: State<'_, RecipeStore>,
) -> Result<QualitativeAmountPreset, String> {
    store.create_qualitative_amount_preset(&label)
}

#[tauri::command]
fn rename_qualitative_amount_preset(
    id: i64,
    label: String,
    store: State<'_, RecipeStore>,
) -> Result<QualitativeAmountPreset, String> {
    store.rename_qualitative_amount_preset(id, &label)
}

#[tauri::command]
fn archive_qualitative_amount_preset(
    id: i64,
    store: State<'_, RecipeStore>,
) -> Result<QualitativeAmountPreset, String> {
    store.archive_qualitative_amount_preset(id)
}

#[tauri::command]
fn restore_qualitative_amount_preset(
    id: i64,
    store: State<'_, RecipeStore>,
) -> Result<QualitativeAmountPreset, String> {
    store.restore_qualitative_amount_preset(id)
}

#[tauri::command]
fn delete_archived_qualitative_amount_preset(
    id: i64,
    store: State<'_, RecipeStore>,
) -> Result<(), String> {
    store.delete_archived_qualitative_amount_preset(id)
}

#[tauri::command]
fn archive_ingredient(id: i64, store: State<'_, RecipeStore>) -> Result<Ingredient, String> {
    store.archive_ingredient(id)
}

#[tauri::command]
fn restore_ingredient(id: i64, store: State<'_, RecipeStore>) -> Result<Ingredient, String> {
    store.restore_ingredient(id)
}

#[tauri::command]
fn delete_archived_ingredient(id: i64, store: State<'_, RecipeStore>) -> Result<(), String> {
    store.delete_archived_ingredient(id)
}

#[tauri::command]
fn rename_ingredient(
    id: i64,
    name: String,
    store: State<'_, RecipeStore>,
) -> Result<Ingredient, String> {
    store.rename_ingredient(id, &name)
}

#[tauri::command]
fn list_events(store: State<'_, EventStore>) -> Result<Vec<Event>, String> {
    store.list()
}

#[tauri::command]
fn save_event(event: EventInput, store: State<'_, EventStore>) -> Result<Event, String> {
    store.save(event)
}

#[tauri::command]
fn delete_event(id: i64, store: State<'_, EventStore>) -> Result<(), String> {
    store.delete(id)
}

fn pdf_unit_label(unit: &IngredientUnit, language: &str, quantity: &str) -> String {
    let singular = quantity
        .parse::<f64>()
        .map(|value| value == 1.0)
        .unwrap_or(false);
    match unit.kind {
        IngredientUnitKind::BuiltInCount => {
            let (singular_label, plural_label) = if language == "fr" {
                match unit.value.as_str() {
                    "piece" => ("pièce", "pièces"),
                    "clove" => ("gousse", "gousses"),
                    "can" => ("boîte", "boîtes"),
                    "bunch" => ("botte", "bottes"),
                    "slice" => ("tranche", "tranches"),
                    "leaf" => ("feuille", "feuilles"),
                    "sprig" => ("brin", "brins"),
                    _ => return unit.value.clone(),
                }
            } else {
                match unit.value.as_str() {
                    "piece" => ("piece", "pieces"),
                    "clove" => ("clove", "cloves"),
                    "can" => ("can", "cans"),
                    "bunch" => ("bunch", "bunches"),
                    "slice" => ("slice", "slices"),
                    "leaf" => ("leaf", "leaves"),
                    "sprig" => ("sprig", "sprigs"),
                    _ => return unit.value.clone(),
                }
            };
            if singular {
                singular_label.to_owned()
            } else {
                plural_label.to_owned()
            }
        }
        IngredientUnitKind::CustomCount => unit.value.clone(),
        _ => unit.value.clone(),
    }
}

fn pdf_decimal(quantity: &str, language: &str) -> String {
    let (integer, fraction) = quantity.split_once('.').unwrap_or((quantity, ""));
    let Ok(mut numerator) = integer.parse::<i128>() else {
        return quantity.to_string();
    };
    let mut denominator: i128 = 1;
    for digit in fraction.chars() {
        let Ok(digit) = digit.to_digit(10).ok_or("invalid").map(i128::from) else {
            return quantity.to_string();
        };
        let Some(next_numerator) = numerator
            .checked_mul(10)
            .and_then(|value| value.checked_add(digit))
        else {
            return quantity.to_string();
        };
        let Some(next_denominator) = denominator.checked_mul(10) else {
            return quantity.to_string();
        };
        numerator = next_numerator;
        denominator = next_denominator;
    }
    let Some(rounded) = numerator
        .checked_mul(200)
        .and_then(|value| value.checked_add(denominator))
        .and_then(|value| denominator.checked_mul(2).map(|double| value / double))
    else {
        return quantity.to_string();
    };
    let whole = rounded / 100;
    let remainder = rounded % 100;
    let decimal = if remainder == 0 {
        whole.to_string()
    } else if remainder % 10 == 0 {
        format!("{whole}.{}", remainder / 10)
    } else {
        format!("{whole}.{remainder:02}")
    };
    if language == "fr" {
        decimal.replace('.', ",")
    } else {
        decimal
    }
}

#[tauri::command]
fn export_recipe_pdf(
    recipe_id: i64,
    language: String,
    output_path: String,
    store: State<'_, RecipeStore>,
    settings: State<'_, SettingsStore>,
) -> Result<(), String> {
    let template = settings.load()?.export_template;
    let connection = store.connection().map_err(|error| error.to_string())?;

    export_recipe_pdf_to_connection(&connection, recipe_id, &language, &output_path, template)
}

fn load_recipe_steps(connection: &Connection, recipe_id: i64) -> Result<Vec<String>, String> {
    let mut steps = Vec::new();
    let mut statement = connection
        .prepare("SELECT text FROM recipe_steps WHERE recipe_id = ?1 ORDER BY position")
        .map_err(|error| error.to_string())?;
    for row in statement
        .query_map([recipe_id], |row| row.get::<_, String>(0))
        .map_err(|error| error.to_string())?
    {
        steps.push(row.map_err(|error| error.to_string())?);
    }
    Ok(steps)
}

fn load_recipe_tags(connection: &Connection, recipe_id: i64) -> Result<Vec<String>, String> {
    let mut tags = Vec::new();
    let mut statement = connection
        .prepare("SELECT text FROM recipe_tags WHERE recipe_id = ?1 ORDER BY position")
        .map_err(|error| error.to_string())?;
    for row in statement
        .query_map([recipe_id], |row| row.get::<_, String>(0))
        .map_err(|error| error.to_string())?
    {
        tags.push(row.map_err(|error| error.to_string())?);
    }
    Ok(tags)
}

fn base_recipe_ingredient(line: &RecipeIngredientLine, language: &str) -> pdf::PdfIngredient {
    if let Some(qualitative) = &line.qualitative_amount {
        return pdf::PdfIngredient {
            name: line.ingredient.name.clone(),
            quantity: None,
            unit: None,
            qualitative: Some(qualitative.clone()),
        };
    }
    let quantity = line
        .quantity
        .as_ref()
        .map(|value| pdf_decimal(value, language));
    let unit = line.quantity.as_ref().and_then(|value| {
        line.unit
            .as_ref()
            .map(|unit| pdf_unit_label(unit, language, value))
    });
    pdf::PdfIngredient {
        name: line.ingredient.name.clone(),
        quantity,
        unit,
        qualitative: None,
    }
}

fn scaled_recipe_ingredient(
    line: &RecipeIngredientLine,
    recipe_yield: i64,
    guest_count: i64,
    language: &str,
) -> Result<pdf::PdfIngredient, String> {
    if let Some(qualitative) = &line.qualitative_amount {
        return Ok(pdf::PdfIngredient {
            name: line.ingredient.name.clone(),
            quantity: None,
            unit: None,
            qualitative: Some(qualitative.clone()),
        });
    }
    let (quantity, unit) = if let Some(value) = &line.quantity {
        let scaled =
            scale_quantity_for_display(value, recipe_yield, guest_count, line.unit.as_ref())?;
        let quantity = pdf_decimal(&scaled, language);
        let unit = line
            .unit
            .as_ref()
            .map(|unit| pdf_unit_label(unit, language, &scaled));
        (Some(quantity), unit)
    } else {
        (None, None)
    };
    Ok(pdf::PdfIngredient {
        name: line.ingredient.name.clone(),
        quantity,
        unit,
        qualitative: None,
    })
}

fn shopping_ingredients(
    numeric_lines: &[ShoppingLine],
    qualitative_lines: &[ShoppingLine],
    language: &str,
) -> Result<Vec<pdf::PdfIngredient>, String> {
    let mut ingredients = Vec::new();
    for line in numeric_lines {
        let raw_amount = line
            .display_quantity
            .as_deref()
            .ok_or("Numeric shopping totals require a quantity.")?;
        ingredients.push(pdf::PdfIngredient {
            name: line.ingredient.name.clone(),
            quantity: Some(pdf_decimal(raw_amount, language)),
            unit: line
                .unit
                .as_ref()
                .map(|unit| pdf_unit_label(unit, language, raw_amount)),
            qualitative: None,
        });
    }
    for line in qualitative_lines {
        ingredients.push(pdf::PdfIngredient {
            name: line.ingredient.name.clone(),
            quantity: None,
            unit: None,
            qualitative: Some(
                line.qualitative_amount
                    .clone()
                    .ok_or("Qualitative shopping totals require an amount.")?,
            ),
        });
    }
    Ok(ingredients)
}

fn export_recipe_pdf_to_connection(
    connection: &Connection,
    recipe_id: i64,
    language: &str,
    output_path: &str,
    template: ExportTemplate,
) -> Result<(), String> {
    let (title, description, recipe_yield, prep_minutes, cook_minutes): (
        String,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
    ) = connection
        .query_row(
            "SELECT title, description, recipe_yield, prep_time_minutes, cook_time_minutes
             FROM recipes WHERE id = ?1",
            [recipe_id],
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
    let yield_count = recipe_yield.ok_or("This Recipe is incomplete.")?;
    let lines = RecipeStore::load_ingredient_lines(connection, recipe_id)?;
    if yield_count <= 0 || lines.is_empty() {
        return Err("This Recipe is incomplete.".into());
    }
    let steps = load_recipe_steps(connection, recipe_id)?;
    let tags = load_recipe_tags(connection, recipe_id)?;

    let french = language == "fr";
    let yield_label = if french { "Rendement" } else { "Yield" };
    let ingredients_label = if french {
        "Ingrédients"
    } else {
        "Ingredients"
    };
    let preparation_label = if french {
        "Préparation"
    } else {
        "Preparation"
    };
    let servings_label = if french { "couverts" } else { "servings" };
    let document = pdf::RecipeDocument {
        language: language.to_string(),
        eyebrow: if french { "Recette" } else { "Recipe" }.to_string(),
        title: title.clone(),
        description,
        quantity_label: yield_label.to_string(),
        quantity_display: Some(yield_count.to_string()),
        servings_word: servings_label.to_string(),
        prep_display: prep_minutes.map(format_minutes),
        cook_display: cook_minutes.map(format_minutes),
        ingredients_heading: ingredients_label.to_string(),
        preparation_heading: preparation_label.to_string(),
        ingredients: lines
            .iter()
            .map(|line| base_recipe_ingredient(line, language))
            .collect(),
        steps,
        tags,
        footer_note: title,
    };

    pdf::write_recipe(&document, template, output_path)
}

#[tauri::command]
fn export_event_recipe_pdf(
    entry_id: i64,
    language: String,
    output_path: String,
    store: State<'_, RecipeStore>,
    settings: State<'_, SettingsStore>,
) -> Result<(), String> {
    let template = settings.load()?.export_template;
    let connection = store.connection().map_err(|error| error.to_string())?;

    export_event_recipe_pdf_to_connection(&connection, entry_id, &language, &output_path, template)
}

#[allow(clippy::type_complexity)]
fn export_event_recipe_pdf_to_connection(
    connection: &Connection,
    entry_id: i64,
    language: &str,
    output_path: &str,
    template: ExportTemplate,
) -> Result<(), String> {
    let (
        event_name,
        service_name,
        course_name,
        recipe_id,
        title,
        description,
        recipe_yield,
        guest_count,
        prep_minutes,
        cook_minutes,
    ): (
        String,
        String,
        String,
        i64,
        String,
        Option<String>,
        Option<i64>,
        i64,
        Option<i64>,
        Option<i64>,
    ) = connection
        .query_row(
            "SELECT events.name, meal_services.name, courses.name, recipes.id, recipes.title,
                    recipes.description, recipes.recipe_yield,
                    COALESCE(event_recipe_entries.guest_count, courses.guest_count,
                             meal_services.guest_count, events.guest_count),
                    recipes.prep_time_minutes, recipes.cook_time_minutes
             FROM event_recipe_entries
             JOIN courses ON courses.id = event_recipe_entries.course_id
             JOIN meal_services ON meal_services.id = courses.meal_service_id
             JOIN events ON events.id = meal_services.event_id
             JOIN recipes ON recipes.id = event_recipe_entries.recipe_id
             WHERE event_recipe_entries.id = ?1",
            [entry_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                ))
            },
        )
        .map_err(|error| error.to_string())?;
    let recipe_yield = recipe_yield.ok_or("This Recipe is incomplete.")?;
    if recipe_yield <= 0 {
        return Err("This Recipe is incomplete.".into());
    }

    let lines = RecipeStore::load_ingredient_lines(connection, recipe_id)?;
    if lines.is_empty() {
        return Err("This Recipe is incomplete.".into());
    }
    let steps = load_recipe_steps(connection, recipe_id)?;
    let tags = load_recipe_tags(connection, recipe_id)?;

    let french = language == "fr";
    let guests_label = if french { "Couverts" } else { "Guests" };
    let servings_label = if french { "couverts" } else { "servings" };
    let ingredients_label = if french {
        "Ingrédients"
    } else {
        "Ingredients"
    };
    let preparation_label = if french {
        "Préparation"
    } else {
        "Preparation"
    };
    let document = pdf::RecipeDocument {
        language: language.to_string(),
        eyebrow: format!("{event_name} · {service_name} · {course_name}"),
        title: title.clone(),
        description,
        quantity_label: guests_label.to_string(),
        quantity_display: Some(guest_count.to_string()),
        servings_word: servings_label.to_string(),
        prep_display: prep_minutes.map(format_minutes),
        cook_display: cook_minutes.map(format_minutes),
        ingredients_heading: ingredients_label.to_string(),
        preparation_heading: preparation_label.to_string(),
        ingredients: lines
            .iter()
            .map(|line| scaled_recipe_ingredient(line, recipe_yield, guest_count, language))
            .collect::<Result<Vec<_>, _>>()?,
        steps,
        tags,
        footer_note: title,
    };

    pdf::write_recipe(&document, template, output_path)
}

fn format_minutes(minutes: i64) -> String {
    if minutes >= 60 {
        let hours = minutes / 60;
        let rest = minutes % 60;
        if rest == 0 {
            format!("{hours} h")
        } else {
            format!("{hours} h {rest:02} min")
        }
    } else {
        format!("{minutes} min")
    }
}

const MONTHS_EN: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const MONTHS_FR: [&str; 12] = [
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
];
const MONTHS_SHORT_EN: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const MONTHS_SHORT_FR: [&str; 12] = [
    "janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.",
    "déc.",
];
const WEEKDAYS_SHORT_EN: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_SHORT_FR: [&str; 7] = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];

fn parse_date(value: &str) -> Option<(i32, u32, u32)> {
    let date = value.split('T').next()?;
    let mut parts = date.split('-');
    let year = parts.next()?.parse().ok()?;
    let month: u32 = parts.next()?.parse().ok()?;
    let day: u32 = parts.next()?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    Some((year, month, day))
}

fn weekday_index(year: i32, month: u32, day: u32) -> usize {
    let offsets = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    let year = if month < 3 { year - 1 } else { year };
    ((year + year / 4 - year / 100 + year / 400 + offsets[(month - 1) as usize] + day as i32)
        .rem_euclid(7)) as usize
}

fn format_service_date(date: &str, language: &str) -> String {
    let french = language == "fr";
    let Some((year, month, day)) = parse_date(date) else {
        return match date.split_once('T') {
            Some((day, time)) => format!("{day} · {}", time.get(0..5).unwrap_or(time)),
            None => date.to_string(),
        };
    };
    let weekday = if french {
        WEEKDAYS_SHORT_FR[weekday_index(year, month, day)]
    } else {
        WEEKDAYS_SHORT_EN[weekday_index(year, month, day)]
    };
    let month_name = if french {
        MONTHS_SHORT_FR[(month - 1) as usize]
    } else {
        MONTHS_SHORT_EN[(month - 1) as usize]
    };
    let day_part = format!("{weekday} {day} {month_name}");
    match date.split_once('T').and_then(|(_, time)| time.get(0..5)) {
        Some(time) => format!("{day_part} · {time}"),
        None => day_part,
    }
}

fn format_date_range(range: &EventDateRange, language: &str) -> String {
    let french = language == "fr";
    let (Some((start_year, start_month, start_day)), Some((end_year, end_month, end_day))) =
        (parse_date(&range.start), parse_date(&range.end))
    else {
        let start = range.start.split('T').next().unwrap_or(&range.start);
        let end = range.end.split('T').next().unwrap_or(&range.end);
        return if start == end {
            start.to_string()
        } else {
            format!("{start} – {end}")
        };
    };
    let months = if french { MONTHS_FR } else { MONTHS_EN };
    if (start_year, start_month, start_day) == (end_year, end_month, end_day) {
        return format!(
            "{start_day} {} {start_year}",
            months[(start_month - 1) as usize]
        );
    }
    if start_year == end_year && start_month == end_month {
        return format!(
            "{start_day}–{end_day} {} {start_year}",
            months[(start_month - 1) as usize]
        );
    }
    if start_year == end_year {
        return format!(
            "{start_day} {} – {end_day} {} {start_year}",
            months[(start_month - 1) as usize],
            months[(end_month - 1) as usize]
        );
    }
    format!(
        "{start_day} {} {start_year} – {end_day} {} {end_year}",
        months[(start_month - 1) as usize],
        months[(end_month - 1) as usize]
    )
}

#[tauri::command]
fn export_event_pdf(
    event_id: i64,
    language: String,
    output_path: String,
    store: State<'_, EventStore>,
    settings: State<'_, SettingsStore>,
) -> Result<(), String> {
    let template = settings.load()?.export_template;
    let connection = store.connection().map_err(|error| error.to_string())?;

    export_event_pdf_to_connection(&connection, event_id, &language, &output_path, template)
}

fn export_event_pdf_to_connection(
    connection: &Connection,
    event_id: i64,
    language: &str,
    output_path: &str,
    template: ExportTemplate,
) -> Result<(), String> {
    let event = EventStore::load(connection, event_id)?;
    let french = language == "fr";
    let servings_label = if french { "couverts" } else { "guests" };
    let menu_label = if french { "Menu" } else { "Menu" };
    let no_services_label = if french {
        "Aucun service repas"
    } else {
        "No Meal services"
    };
    let no_entries_label = if french {
        "Aucune recette prévue"
    } else {
        "No Recipe entries"
    };
    let no_ingredients_label = if french {
        "Aucun ingrédient nécessaire"
    } else {
        "No ingredients required"
    };
    let shopping_label = if french {
        "Liste de courses"
    } else {
        "Shopping list"
    };
    let subtotal_label = if french { "Sous-total" } else { "Subtotal" };
    let event_total_label = if french {
        "Total combiné de l’événement"
    } else {
        "Combined Event total"
    };

    let services = event
        .meal_services
        .iter()
        .map(|service| pdf::EventServiceDocument {
            name: service.name.clone(),
            date: service
                .date_time
                .as_deref()
                .map(|date| format_service_date(date, language)),
            guests: service.effective_guest_count,
            courses: service
                .courses
                .iter()
                .map(|course| pdf::EventCourseDocument {
                    name: course.name.clone(),
                    recipes: course
                        .entries
                        .iter()
                        .map(|entry| entry.recipe_title.clone())
                        .collect(),
                })
                .collect(),
        })
        .collect();

    let mut shopping_groups = Vec::new();
    for service_total in &event.shopping_list.meal_services {
        shopping_groups.push(pdf::ShoppingGroupDocument {
            label: format!("{subtotal_label} · {}", service_total.name),
            ingredients: shopping_ingredients(
                &service_total.numeric_lines,
                &service_total.qualitative_lines,
                language,
            )?,
            is_total: false,
        });
    }
    shopping_groups.push(pdf::ShoppingGroupDocument {
        label: event_total_label.to_string(),
        ingredients: shopping_ingredients(
            &event.shopping_list.event_total.numeric_lines,
            &event.shopping_list.event_total.qualitative_lines,
            language,
        )?,
        is_total: true,
    });

    let document = pdf::EventDocument {
        language: language.to_string(),
        name: event.name.clone(),
        guest_count: event.guest_count,
        servings_word: servings_label.to_string(),
        menu_label: menu_label.to_string(),
        shopping_label: shopping_label.to_string(),
        no_services_label: no_services_label.to_string(),
        no_entries_label: no_entries_label.to_string(),
        no_ingredients_label: no_ingredients_label.to_string(),
        date_range: event
            .date_range
            .as_ref()
            .map(|range| format_date_range(range, language)),
        services,
        shopping_groups,
        footer_note: event.name,
    };

    pdf::write_event(&document, template, output_path)
}

fn handout_recipe_ingredient(
    line: &RecipeIngredientLine,
    recipe_yield: i64,
    servings: i64,
    language: &str,
) -> Result<pdf::PdfIngredient, String> {
    if let Some(qualitative) = &line.qualitative_amount {
        return Ok(pdf::PdfIngredient {
            name: line.ingredient.name.clone(),
            quantity: None,
            unit: None,
            qualitative: Some(qualitative.clone()),
        });
    }
    let Some(raw_quantity) = &line.quantity else {
        return Ok(pdf::PdfIngredient {
            name: line.ingredient.name.clone(),
            quantity: None,
            unit: None,
            qualitative: None,
        });
    };

    let (numerator, denominator) = exact_scaled_fraction(raw_quantity, recipe_yield, servings)?;
    let (display_raw, display_unit) = match line.unit.as_ref() {
        None => (format_exact_fraction(numerator, denominator)?, None),
        Some(unit) => match unit.kind {
            IngredientUnitKind::Mass | IngredientUnitKind::Volume => {
                let factor: i128 = if matches!(unit.value.as_str(), "kg" | "l") {
                    1000
                } else {
                    1
                };
                let base_numerator = numerator
                    .checked_mul(factor)
                    .ok_or("Scaled ingredient quantity is too large.")?;
                let (small_unit, large_unit) = match unit.kind {
                    IngredientUnitKind::Mass => ("g", "kg"),
                    _ => ("ml", "l"),
                };
                let (amount, normalized_unit_value) = format_shopping_mass_volume(
                    base_numerator,
                    denominator,
                    small_unit,
                    large_unit,
                )?;
                let normalized_unit = IngredientUnit {
                    kind: unit.kind,
                    value: normalized_unit_value,
                };
                (
                    amount.clone(),
                    Some(pdf_unit_label(&normalized_unit, language, &amount)),
                )
            }
            IngredientUnitKind::BuiltInCount | IngredientUnitKind::CustomCount => {
                let rounded = format_half_units(rounded_count_half_units(numerator, denominator)?);
                let label = pdf_unit_label(unit, language, &rounded);
                (rounded, Some(label))
            }
        },
    };

    Ok(pdf::PdfIngredient {
        name: line.ingredient.name.clone(),
        quantity: Some(pdf_decimal(&display_raw, language)),
        unit: display_unit,
        qualitative: None,
    })
}

#[tauri::command]
fn export_event_recipes_sheet_pdf(
    event_id: i64,
    recipe_ids: Vec<i64>,
    servings: i64,
    language: String,
    output_path: String,
    store: State<'_, EventStore>,
    settings: State<'_, SettingsStore>,
) -> Result<(), String> {
    let template = settings.load()?.export_template;
    let connection = store.connection().map_err(|error| error.to_string())?;

    export_event_recipes_sheet_pdf_to_connection(
        &connection,
        event_id,
        &recipe_ids,
        servings,
        &language,
        &output_path,
        template,
    )
}

fn export_event_recipes_sheet_pdf_to_connection(
    connection: &Connection,
    event_id: i64,
    recipe_ids: &[i64],
    servings: i64,
    language: &str,
    output_path: &str,
    template: ExportTemplate,
) -> Result<(), String> {
    if servings <= 0 {
        return Err("Enter a positive whole-number serving count.".into());
    }
    if recipe_ids.is_empty() {
        return Err("Select at least one Recipe to export.".into());
    }

    let event = EventStore::load(connection, event_id)?;
    let selected_set: HashSet<i64> = recipe_ids.iter().copied().collect();
    let mut seen_recipe_ids = HashSet::new();
    let mut ordered_recipe_ids = Vec::new();

    for service in &event.meal_services {
        for course in &service.courses {
            for entry in &course.entries {
                if seen_recipe_ids.insert(entry.recipe_id)
                    && selected_set.contains(&entry.recipe_id)
                {
                    ordered_recipe_ids.push(entry.recipe_id);
                }
            }
        }
    }

    if ordered_recipe_ids.len() != selected_set.len() {
        return Err("One or more selected Recipes do not belong to this Event.".into());
    }

    let french = language == "fr";
    let servings_word = match (french, servings == 1) {
        (true, true) => "couvert",
        (true, false) => "couverts",
        (false, true) => "serving",
        (false, false) => "servings",
    };
    let servings_summary = format!("{servings} {servings_word}");
    let ingredients_heading = if french {
        "Ingrédients"
    } else {
        "Ingredients"
    };
    let preparation_heading = if french {
        "Préparation"
    } else {
        "Preparation"
    };

    let mut cards = Vec::with_capacity(ordered_recipe_ids.len());
    for recipe_id in ordered_recipe_ids {
        let recipe = RecipeStore::load(connection, recipe_id)?;
        let recipe_yield = recipe.recipe_yield.ok_or("This Recipe is incomplete.")?;
        if recipe_yield <= 0 || recipe.ingredient_lines.is_empty() {
            return Err("This Recipe is incomplete.".into());
        }
        let ingredients = recipe
            .ingredient_lines
            .iter()
            .map(|line| handout_recipe_ingredient(line, recipe_yield, servings, language))
            .collect::<Result<Vec<_>, _>>()?;

        cards.push(pdf::RecipeSheetCard {
            title: recipe.title,
            servings_display: servings_summary.clone(),
            prep_display: recipe.prep_time_minutes.map(format_minutes),
            cook_display: recipe.cook_time_minutes.map(format_minutes),
            ingredients_heading: ingredients_heading.to_string(),
            preparation_heading: preparation_heading.to_string(),
            ingredients,
            steps: recipe.steps,
        });
    }

    let document = pdf::EventRecipesSheetDocument {
        language: language.to_string(),
        event_name: event.name,
        servings_summary,
        cards,
    };

    pdf::write_event_recipes_sheet(&document, template, output_path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let database_path = data_dir.join("settings.sqlite");
            let settings_store = SettingsStore::new(&database_path);
            settings_store.initialize().map_err(std::io::Error::other)?;
            let recipe_store = RecipeStore::new(&database_path);
            recipe_store.initialize().map_err(std::io::Error::other)?;
            let event_store = EventStore::new(&database_path);
            event_store.initialize().map_err(std::io::Error::other)?;
            app.manage(settings_store);
            app.manage(recipe_store);
            app.manage(event_store);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            save_library_backup,
            restore_library_backup,
            list_recipes,
            list_archived_recipes,
            save_recipe,
            archive_recipe,
            restore_recipe,
            delete_archived_recipe,
            list_ingredients,
            list_archived_ingredients,
            create_ingredient,
            set_ingredient_default_amount,
            archive_ingredient,
            restore_ingredient,
            delete_archived_ingredient,
            rename_ingredient,
            list_units,
            list_archived_units,
            create_unit,
            rename_unit,
            archive_unit,
            restore_unit,
            delete_archived_unit,
            list_qualitative_amount_presets,
            list_archived_qualitative_amount_presets,
            create_qualitative_amount_preset,
            rename_qualitative_amount_preset,
            archive_qualitative_amount_preset,
            restore_qualitative_amount_preset,
            delete_archived_qualitative_amount_preset,
            list_events,
            save_event,
            delete_event,
            export_recipe_pdf,
            export_event_recipe_pdf,
            export_event_pdf,
            export_event_recipes_sheet_pdf
        ])
        .run(tauri::generate_context!())
        .expect("error while running Recettes");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn numeric_ingredient_line(
        ingredient_id: i64,
        quantity: &str,
        kind: IngredientUnitKind,
        value: &str,
    ) -> RecipeIngredientLineInput {
        RecipeIngredientLineInput {
            ingredient_id,
            quantity: Some(quantity.into()),
            qualitative_amount: None,
            unit: Some(IngredientUnit {
                kind,
                value: value.into(),
            }),
        }
    }

    #[test]
    fn backs_up_and_restores_the_complete_local_library() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let backup_path = temporary_directory.path().join("library.recettes");

        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Ingredient");
        let bread = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Bread".into(),
                description: Some("Baked".into()),
                recipe_yield: Some(4),
                prep_time_minutes: Some(10),
                cook_time_minutes: Some(30),
                steps: vec!["Mix".into(), "Bake".into()],
                tags: vec!["basic".into()],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: flour.id,
                    quantity: Some("500".into()),
                    qualitative_amount: None,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::Mass,
                        value: "g".into(),
                    }),
                }],
            })
            .expect("save Recipe");
        recipe_store
            .archive_ingredient(flour.id)
            .expect("archive Ingredient");
        event_store
            .save(EventInput {
                id: None,
                name: "Dinner".into(),
                guest_count: 8,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Supper".into(),
                    date_time: Some("2026-12-02T19:00:00".into()),
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Main".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![EventRecipeEntryInput {
                            id: None,
                            recipe_id: bread.id,
                            guest_count: None,
                            position: 0,
                        }],
                    }],
                }],
            })
            .expect("save Event");

        save_library_backup_file(&database_path, &backup_path).expect("save backup");

        let connection = Connection::open(&database_path).expect("open library");
        connection
            .execute_batch(
                "DELETE FROM event_recipe_entries;
             DELETE FROM courses;
             DELETE FROM meal_services;
             DELETE FROM events;
             DELETE FROM recipe_ingredient_lines;
             DELETE FROM recipe_steps;
             DELETE FROM recipe_tags;
             DELETE FROM recipes;
             DELETE FROM ingredients;",
            )
            .expect("clear library");
        drop(connection);

        restore_library_backup_file(&database_path, &backup_path).expect("restore backup");

        let restored_recipes = RecipeStore::new(&database_path)
            .list(None)
            .expect("list restored Recipes");
        assert_eq!(restored_recipes.len(), 1);
        assert_eq!(restored_recipes[0].title, "Bread");
        assert!(
            restored_recipes[0].ingredient_lines[0]
                .ingredient
                .is_archived
        );
        assert_eq!(
            EventStore::new(&database_path)
                .list()
                .expect("list restored Events")
                .len(),
            1
        );
    }

    #[test]
    fn restoring_a_pre_catalog_backup_migrates_it_and_seeds_the_unit_catalog() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let backup_path = temporary_directory.path().join("legacy.recettes");

        let legacy = Connection::open(&backup_path).expect("open legacy backup");
        legacy
            .execute_batch(
                "CREATE TABLE recipes (
                     id INTEGER PRIMARY KEY,
                     title TEXT NOT NULL,
                     description TEXT,
                     recipe_yield INTEGER,
                     prep_time_minutes INTEGER,
                     cook_time_minutes INTEGER
                 );
                 CREATE TABLE recipe_steps (
                     recipe_id INTEGER NOT NULL,
                     position INTEGER NOT NULL,
                     text TEXT NOT NULL
                 );
                 CREATE TABLE recipe_tags (
                     recipe_id INTEGER NOT NULL,
                     position INTEGER NOT NULL,
                     text TEXT NOT NULL
                 );
                 CREATE TABLE ingredients (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
                 CREATE TABLE recipe_ingredient_lines (
                     id INTEGER PRIMARY KEY,
                     recipe_id INTEGER NOT NULL,
                     position INTEGER NOT NULL,
                     ingredient_id INTEGER NOT NULL,
                     quantity TEXT,
                     qualitative_amount TEXT,
                     unit_kind TEXT,
                     unit_value TEXT,
                     UNIQUE (recipe_id, position)
                 );
                 CREATE TABLE events (
                     id INTEGER PRIMARY KEY,
                     name TEXT NOT NULL,
                     guest_count INTEGER NOT NULL
                 );
                 CREATE TABLE meal_services (
                     id INTEGER PRIMARY KEY,
                     event_id INTEGER NOT NULL,
                     name TEXT NOT NULL,
                     date_time TEXT,
                     guest_count INTEGER,
                     position INTEGER NOT NULL
                 );
                 CREATE TABLE courses (
                     id INTEGER PRIMARY KEY,
                     meal_service_id INTEGER NOT NULL,
                     name TEXT NOT NULL,
                     guest_count INTEGER,
                     position INTEGER NOT NULL
                 );
                 CREATE TABLE event_recipe_entries (
                     id INTEGER PRIMARY KEY,
                     course_id INTEGER NOT NULL,
                     recipe_id INTEGER NOT NULL,
                     guest_count INTEGER,
                     position INTEGER NOT NULL
                 );
                 INSERT INTO recipes (id, title) VALUES (1, 'Legacy');
                 INSERT INTO ingredients (id, name) VALUES (1, 'Salt');
                 INSERT INTO recipe_ingredient_lines
                     (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
                 VALUES (1, 0, 1, '1', 'custom_count', 'pinch');",
            )
            .expect("create legacy backup");
        drop(legacy);

        restore_library_backup_file(&database_path, &backup_path).expect("restore legacy backup");

        let recipe_store = RecipeStore::new(&database_path);
        let restored = recipe_store.list(None).expect("list restored Recipes");
        assert_eq!(restored.len(), 1);
        assert_eq!(restored[0].title, "Legacy");

        let units = recipe_store.list_units().expect("list units after restore");
        assert!(units
            .iter()
            .any(|unit| unit.origin == UnitOrigin::BuiltInCount));
        assert!(units
            .iter()
            .any(|unit| unit.origin == UnitOrigin::CustomCount && unit.label == "pinch"));

        recipe_store
            .create_ingredient_with_default("Pepper", None)
            .expect("write to the migrated library");
    }

    #[test]
    fn exports_event_scaled_recipe_pdf_with_context_and_authored_instructions() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let salt = recipe_store.create_ingredient("Salt").expect("create Salt");
        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Pain français".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec!["Mixer la pâte".into(), "Cuire pendant 30 minutes".into()],
                tags: vec![],
                ingredient_lines: vec![
                    RecipeIngredientLineInput {
                        ingredient_id: flour.id,
                        quantity: Some("1".into()),
                        qualitative_amount: None,
                        unit: Some(IngredientUnit {
                            kind: IngredientUnitKind::Mass,
                            value: "kg".into(),
                        }),
                    },
                    RecipeIngredientLineInput {
                        ingredient_id: salt.id,
                        quantity: None,
                        qualitative_amount: Some("au goût".into()),
                        unit: None,
                    },
                ],
            })
            .expect("save complete Recipe");

        let event = event_store
            .save(EventInput {
                id: None,
                name: "Dîner d’été".into(),
                guest_count: 8,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Dîner".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Plat".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![EventRecipeEntryInput {
                            id: None,
                            recipe_id: recipe.id,
                            guest_count: Some(6),
                            position: 0,
                        }],
                    }],
                }],
            })
            .expect("save Event");
        let entry_id = event.meal_services[0].courses[0].entries[0].id;
        let output_path = temporary_directory.path().join("event-recipe.pdf");
        let connection = recipe_store.connection().expect("open test database");
        export_event_recipe_pdf_to_connection(
            &connection,
            entry_id,
            "fr",
            output_path.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .expect("export Event-scaled Recipe PDF");

        let pdf = std::fs::read(output_path).expect("read PDF");
        let parsed = PdfDocument::parse(&pdf, &PdfParseOptions::default(), &mut Vec::new())
            .expect("parse exported PDF");
        let text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");
        assert!(text.contains("DÎNER D’ÉTÉ"));
        assert!(text.contains("INGRÉDIENTS"));
        assert!(text.contains("PRÉPARATION"));
        assert!(text.contains("DÎNER"));
        assert!(text.contains("PLAT"));
        assert!(!text.contains("Événement:"));
        assert!(!text.contains("Service:"));
        assert!(!text.contains("Plat:"));
        assert!(text.contains("COUVERTS 6 COUVERTS"));
        assert!(text.contains("Flour"));
        assert!(text.contains("1,5 kg"));
        assert!(text.contains("Salt"));
        assert!(text.contains("au goût"));
        assert!(text.contains("Mixer la pâte"));
        assert!(text.find("Flour").unwrap() < text.find("Salt").unwrap());
        assert!(
            text.find("Mixer la pâte").unwrap() < text.find("Cuire pendant 30 minutes").unwrap()
        );
    }

    #[test]
    fn exports_event_planning_pdf_with_ordered_menu_and_service_totals() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let salt = recipe_store.create_ingredient("Salt").expect("create Salt");
        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Bread".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec!["PRIVATE METHOD".into()],
                tags: vec![],
                ingredient_lines: vec![
                    RecipeIngredientLineInput {
                        ingredient_id: flour.id,
                        quantity: Some("1".into()),
                        qualitative_amount: None,
                        unit: Some(IngredientUnit {
                            kind: IngredientUnitKind::Mass,
                            value: "kg".into(),
                        }),
                    },
                    RecipeIngredientLineInput {
                        ingredient_id: salt.id,
                        quantity: None,
                        qualitative_amount: Some("to taste".into()),
                        unit: None,
                    },
                ],
            })
            .expect("save complete Recipe");
        let event = event_store
            .save(EventInput {
                id: None,
                name: "Spring dinner".into(),
                guest_count: 10,
                meal_services: vec![
                    MealServiceInput {
                        id: None,
                        name: "Brunch".into(),
                        date_time: None,
                        guest_count: None,
                        position: 0,
                        courses: vec![CourseInput {
                            id: None,
                            name: "First course".into(),
                            guest_count: None,
                            position: 0,
                            entries: vec![EventRecipeEntryInput {
                                id: None,
                                recipe_id: recipe.id,
                                guest_count: Some(8),
                                position: 0,
                            }],
                        }],
                    },
                    MealServiceInput {
                        id: None,
                        name: "Dinner".into(),
                        date_time: None,
                        guest_count: Some(6),
                        position: 1,
                        courses: vec![CourseInput {
                            id: None,
                            name: "Main course".into(),
                            guest_count: None,
                            position: 0,
                            entries: vec![EventRecipeEntryInput {
                                id: None,
                                recipe_id: recipe.id,
                                guest_count: None,
                                position: 0,
                            }],
                        }],
                    },
                ],
            })
            .expect("save Event");

        let output_path = temporary_directory.path().join("event.pdf");
        let connection = recipe_store.connection().expect("open test database");
        export_event_pdf_to_connection(
            &connection,
            event.id,
            "en",
            output_path.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .expect("export Event planning PDF");

        let pdf = std::fs::read(output_path).expect("read PDF");
        let parsed = PdfDocument::parse(&pdf, &PdfParseOptions::default(), &mut Vec::new())
            .expect("parse exported PDF");
        let text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");
        assert!(text.contains("Spring dinner"));
        assert!(text.contains("Brunch"));
        assert!(text.contains("FIRST COURSE"));
        assert!(text.contains("Bread"));
        assert!(text.contains("Dinner"));
        assert!(text.contains("MAIN COURSE"));
        assert!(!text.contains("Event:"));
        assert!(!text.contains("Meal service:"));
        assert!(!text.contains("Course:"));
        assert!(text.contains("SUBTOTAL · BRUNCH"));
        assert!(text.contains("2 kg"));
        assert!(text.contains("SUBTOTAL · DINNER"));
        assert!(text.contains("1.5 kg"));
        assert!(text.contains("COMBINED EVENT TOTAL"));
        assert!(text.contains("3.5 kg"));
        assert!(text.contains("Bread"));
        assert!(text.contains("Flour"));
        assert!(text.find("Brunch").unwrap() < text.find("Dinner").unwrap());
        assert!(!text.contains("PRIVATE METHOD"));
    }

    #[test]
    fn exports_empty_event_planning_structure_with_localized_empty_requirements() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let event = event_store
            .save(EventInput {
                id: None,
                name: "Goûter".into(),
                guest_count: 4,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Collation".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Dessert".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![],
                    }],
                }],
            })
            .expect("save incomplete Event");

        let output_path = temporary_directory.path().join("empty-event.pdf");
        let connection = recipe_store.connection().expect("open test database");
        export_event_pdf_to_connection(
            &connection,
            event.id,
            "fr",
            output_path.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .expect("export incomplete Event");

        let pdf = std::fs::read(output_path).expect("read PDF");
        let parsed = PdfDocument::parse(&pdf, &PdfParseOptions::default(), &mut Vec::new())
            .expect("parse exported PDF");
        let text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");
        assert!(text.contains("Goûter"));
        assert!(text.contains("4 COUVERTS"));
        assert!(text.contains("Collation"));
        assert!(text.contains("DESSERT"));
        assert!(!text.contains("Événement:"));
        assert!(!text.contains("Service: Collation"));
        assert!(!text.contains("Plat: Dessert"));
        assert!(text.contains("Aucune recette prévue"));
        assert!(text.contains("SOUS-TOTAL · COLLATION"));
        assert!(text.contains("Aucun ingrédient nécessaire"));
        assert!(text.contains("TOTAL COMBINÉ DE L’ÉVÉNEMENT"));
    }

    #[test]
    fn exports_complete_recipe_pdf_at_base_yield_with_order_and_localized_labels() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let salt = recipe_store.create_ingredient("Salt").expect("create Salt");
        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Pain français".into(),
                description: Some("Une miche quotidienne".into()),
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec!["Mix ingredients".into(), "Bake for 30 minutes".into()],
                tags: vec![],
                ingredient_lines: vec![
                    RecipeIngredientLineInput {
                        ingredient_id: flour.id,
                        quantity: Some("500".into()),
                        qualitative_amount: None,
                        unit: Some(IngredientUnit {
                            kind: IngredientUnitKind::Mass,
                            value: "g".into(),
                        }),
                    },
                    RecipeIngredientLineInput {
                        ingredient_id: salt.id,
                        quantity: None,
                        qualitative_amount: Some("to taste".into()),
                        unit: None,
                    },
                ],
            })
            .expect("save complete Recipe");

        let output_path = temporary_directory.path().join("recipe.pdf");
        let connection = recipe_store.connection().expect("open test database");
        export_recipe_pdf_to_connection(
            &connection,
            recipe.id,
            "fr",
            output_path.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .expect("export PDF");

        let pdf = std::fs::read(output_path).expect("read PDF");
        assert!(pdf.starts_with(b"%PDF-"));
        let parsed = PdfDocument::parse(&pdf, &PdfParseOptions::default(), &mut Vec::new())
            .expect("parse exported PDF");
        let pdf_text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");
        assert!(pdf_text.contains("INGRÉDIENTS"));
        assert!(pdf_text.contains("Pain français"));
        assert!(pdf_text.contains("Une miche quotidienne"));
        assert!(pdf_text.contains("4 COUVERTS"));
        assert!(pdf_text.contains("Flour"));
        assert!(pdf_text.contains("500 g"));
        assert!(pdf_text.contains("Mix ingredients"));
        assert!(pdf_text.find("Flour").unwrap() < pdf_text.find("Salt").unwrap());
        assert!(
            pdf_text.find("Mix ingredients").unwrap()
                < pdf_text.find("Bake for 30 minutes").unwrap()
        );
    }

    #[test]
    fn exports_kitchen_sheet_recipe_pdf_with_table_and_numbered_method() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let salt = recipe_store.create_ingredient("Salt").expect("create Salt");
        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Kitchen bread".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: Some(15),
                cook_time_minutes: Some(40),
                steps: vec!["Mix ingredients".into(), "Bake for 30 minutes".into()],
                tags: vec!["Bread".into()],
                ingredient_lines: vec![
                    RecipeIngredientLineInput {
                        ingredient_id: flour.id,
                        quantity: Some("500".into()),
                        qualitative_amount: None,
                        unit: Some(IngredientUnit {
                            kind: IngredientUnitKind::Mass,
                            value: "g".into(),
                        }),
                    },
                    RecipeIngredientLineInput {
                        ingredient_id: salt.id,
                        quantity: None,
                        qualitative_amount: Some("to taste".into()),
                        unit: None,
                    },
                ],
            })
            .expect("save complete Recipe");

        let output_path = temporary_directory.path().join("kitchen-recipe.pdf");
        let connection = recipe_store.connection().expect("open test database");
        export_recipe_pdf_to_connection(
            &connection,
            recipe.id,
            "en",
            output_path.to_string_lossy().as_ref(),
            ExportTemplate::KitchenSheet,
        )
        .expect("export Kitchen sheet Recipe PDF");

        let pdf = std::fs::read(output_path).expect("read PDF");
        let parsed = PdfDocument::parse(&pdf, &PdfParseOptions::default(), &mut Vec::new())
            .expect("parse exported PDF");
        let text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");
        assert!(text.contains("Kitchen bread"));
        assert!(text.contains("INGREDIENTS"));
        assert!(text.contains("PREPARATION"));
        assert!(text.contains("Flour"));
        assert!(text.contains("500"));
        assert!(text.contains("g"));
        assert!(text.contains("Salt"));
        assert!(text.contains("to taste"));
        assert!(text.contains("Mix ingredients"));
        assert!(text.contains("Bake for 30 minutes"));
        assert!(text.contains("Tags"));
        assert!(text.contains("Bread"));
        assert!(!text.contains("• Flour: 500 g"));
    }

    #[test]
    fn formats_event_dates_and_durations_for_the_prototype_layouts() {
        assert_eq!(
            format_date_range(
                &EventDateRange {
                    start: "2026-10-12T19:30:00".into(),
                    end: "2026-10-13T12:30:00".into(),
                },
                "en"
            ),
            "12–13 October 2026"
        );
        assert_eq!(
            format_date_range(
                &EventDateRange {
                    start: "2026-10-12T19:30:00".into(),
                    end: "2026-10-12T23:00:00".into(),
                },
                "fr"
            ),
            "12 octobre 2026"
        );
        assert_eq!(
            format_service_date("2026-10-12T19:30:00", "en"),
            "Mon 12 Oct · 19:30"
        );
        assert_eq!(format_minutes(25), "25 min");
        assert_eq!(format_minutes(195), "3 h 15 min");
        assert_eq!(format_minutes(180), "3 h");
    }

    #[test]
    fn exports_kitchen_sheet_event_pdf_with_menu_and_shopping_tables() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Bread".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: flour.id,
                    quantity: Some("1".into()),
                    qualitative_amount: None,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::Mass,
                        value: "kg".into(),
                    }),
                }],
            })
            .expect("save complete Recipe");

        let event = event_store
            .save(EventInput {
                id: None,
                name: "Spring dinner".into(),
                guest_count: 8,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Brunch".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "First course".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![EventRecipeEntryInput {
                            id: None,
                            recipe_id: recipe.id,
                            guest_count: None,
                            position: 0,
                        }],
                    }],
                }],
            })
            .expect("save Event");

        let output_path = temporary_directory.path().join("kitchen-event.pdf");
        let connection = recipe_store.connection().expect("open test database");
        export_event_pdf_to_connection(
            &connection,
            event.id,
            "en",
            output_path.to_string_lossy().as_ref(),
            ExportTemplate::KitchenSheet,
        )
        .expect("export Kitchen sheet Event PDF");

        let pdf = std::fs::read(output_path).expect("read PDF");
        let parsed = PdfDocument::parse(&pdf, &PdfParseOptions::default(), &mut Vec::new())
            .expect("parse exported PDF");
        let text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");
        assert!(text.contains("Spring dinner"));
        assert!(text.contains("Brunch"));
        assert!(text.contains("First course"));
        assert!(text.contains("Bread"));
        assert!(text.contains("SUBTOTAL · BRUNCH"));
        assert!(text.contains("Flour"));
        assert!(text.contains("2"));
        assert!(text.contains("kg"));
        assert!(text.contains("COMBINED EVENT TOTAL"));
    }

    #[test]
    fn shopping_lists_aggregate_per_service_and_event_totals() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create flour");
        let salt = recipe_store.create_ingredient("Salt").expect("create salt");
        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Bread".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![
                    RecipeIngredientLineInput {
                        ingredient_id: flour.id,
                        quantity: Some("500".into()),
                        qualitative_amount: None,
                        unit: Some(IngredientUnit {
                            kind: IngredientUnitKind::Mass,
                            value: "g".into(),
                        }),
                    },
                    RecipeIngredientLineInput {
                        ingredient_id: salt.id,
                        quantity: None,
                        qualitative_amount: Some("to taste".into()),
                        unit: None,
                    },
                ],
            })
            .expect("save complete Recipe");

        let saved = event_store
            .save(EventInput {
                id: None,
                name: "Dinner".into(),
                guest_count: 8,
                meal_services: vec![
                    MealServiceInput {
                        id: None,
                        name: "Lunch".into(),
                        date_time: None,
                        guest_count: None,
                        position: 0,
                        courses: vec![CourseInput {
                            id: None,
                            name: "Main".into(),
                            guest_count: None,
                            position: 0,
                            entries: vec![EventRecipeEntryInput {
                                id: None,
                                recipe_id: recipe.id,
                                guest_count: None,
                                position: 0,
                            }],
                        }],
                    },
                    MealServiceInput {
                        id: None,
                        name: "Dinner".into(),
                        date_time: None,
                        guest_count: None,
                        position: 1,
                        courses: vec![CourseInput {
                            id: None,
                            name: "Main".into(),
                            guest_count: None,
                            position: 0,
                            entries: vec![EventRecipeEntryInput {
                                id: None,
                                recipe_id: recipe.id,
                                guest_count: None,
                                position: 0,
                            }],
                        }],
                    },
                ],
            })
            .expect("save Event");

        assert_eq!(saved.shopping_list.meal_services.len(), 2);
        assert_eq!(
            saved.shopping_list.meal_services[0].numeric_lines[0].display_quantity,
            Some("1".into())
        );
        assert_eq!(
            saved.shopping_list.meal_services[0].numeric_lines[0]
                .unit
                .as_ref()
                .unwrap()
                .value,
            "kg"
        );
        assert_eq!(
            saved.shopping_list.meal_services[0].qualitative_lines[0].qualitative_amount,
            Some("to taste".into())
        );
        assert_eq!(
            saved.shopping_list.event_total.numeric_lines[0].display_quantity,
            Some("2".into())
        );
        assert_eq!(
            saved.shopping_list.event_total.numeric_lines[0]
                .unit
                .as_ref()
                .unwrap()
                .value,
            "kg"
        );
        assert_eq!(saved.shopping_list.event_total.qualitative_lines.len(), 2);
    }

    #[test]
    fn unitless_numeric_ingredient_lines_are_saved_and_aggregated() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let egg = recipe_store.create_ingredient("Egg").expect("create egg");
        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Omelette".into(),
                description: None,
                recipe_yield: Some(2),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: egg.id,
                    quantity: Some("2".into()),
                    qualitative_amount: None,
                    unit: None,
                }],
            })
            .expect("save Recipe with a unitless line");
        assert_eq!(recipe.ingredient_lines[0].quantity, Some("2".into()));
        assert_eq!(recipe.ingredient_lines[0].unit, None);

        let saved = event_store
            .save(EventInput {
                id: None,
                name: "Brunch".into(),
                guest_count: 4,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Brunch".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Main".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![EventRecipeEntryInput {
                            id: None,
                            recipe_id: recipe.id,
                            guest_count: None,
                            position: 0,
                        }],
                    }],
                }],
            })
            .expect("save Event");

        let total_line = &saved.shopping_list.event_total.numeric_lines[0];
        assert_eq!(total_line.display_quantity, Some("4".into()));
        assert_eq!(total_line.unit, None);
    }

    #[test]
    fn legacy_ingredient_lines_accept_unitless_numeric_amounts_after_migration() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let connection = Connection::open(&database_path).expect("open legacy database");
        connection
            .execute_batch(
                "CREATE TABLE recipes (
                     id INTEGER PRIMARY KEY,
                     title TEXT NOT NULL,
                     description TEXT,
                     recipe_yield INTEGER,
                     prep_time_minutes INTEGER,
                     cook_time_minutes INTEGER
                 );
                 CREATE TABLE ingredients (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
                 CREATE TABLE recipe_ingredient_lines (
                     id INTEGER PRIMARY KEY,
                     recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                     position INTEGER NOT NULL,
                     ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
                     quantity TEXT,
                     qualitative_amount TEXT,
                     unit_kind TEXT,
                     unit_value TEXT,
                     CHECK (
                         (quantity IS NOT NULL AND qualitative_amount IS NULL
                             AND unit_kind IS NOT NULL AND unit_value IS NOT NULL)
                         OR
                         (quantity IS NULL AND qualitative_amount IS NOT NULL
                             AND unit_kind IS NULL AND unit_value IS NULL)
                     ),
                     UNIQUE (recipe_id, position)
                 );
                 INSERT INTO recipes (id, title) VALUES (1, 'Legacy');
                 INSERT INTO ingredients (id, name) VALUES (1, 'Egg');
                 INSERT INTO recipe_ingredient_lines
                     (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
                 VALUES (1, 0, 1, '2', 'built_in_count', 'piece');",
            )
            .expect("create legacy schema");
        drop(connection);

        let store = RecipeStore::new(&database_path);
        store.initialize().expect("migrate recipes");
        store.initialize().expect("reinitialize recipes");

        let connection = Connection::open(&database_path).expect("open migrated database");
        let preserved: (String, String, String) = connection
            .query_row(
                "SELECT quantity, unit_kind, unit_value FROM recipe_ingredient_lines
                 WHERE recipe_id = 1 AND position = 0",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("load preserved line");
        assert_eq!(preserved, ("2".into(), "built_in_count".into(), "piece".into()));

        connection
            .execute(
                "INSERT INTO recipe_ingredient_lines
                     (recipe_id, position, ingredient_id, quantity)
                 VALUES (1, 1, 1, '3')",
                [],
            )
            .expect("insert unitless numeric line");
    }

    #[test]
    fn legacy_default_unit_ids_migrate_to_unit_values() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let store = RecipeStore::new(&database_path);
        store.initialize().expect("initialize recipes");
        let ingredient = store.create_ingredient("Flour").expect("create Ingredient");
        let unit = store.create_unit("packet").expect("create unit");
        let connection = Connection::open(&database_path).expect("open database");
        connection
            .execute(
                "UPDATE ingredients SET default_unit_id = ?1 WHERE id = ?2",
                params![unit.id, ingredient.id],
            )
            .expect("set legacy default unit");
        drop(connection);

        store.initialize().expect("migrate default unit");

        let migrated = store
            .list_ingredients()
            .expect("list Ingredients")
            .into_iter()
            .find(|candidate| candidate.id == ingredient.id)
            .expect("reloaded Ingredient")
            .default_amount
            .expect("default amount");
        assert_eq!(migrated.unit.expect("default unit").value, "packet");
        let connection = Connection::open(&database_path).expect("open migrated database");
        let legacy_id: Option<i64> = connection
            .query_row(
                "SELECT default_unit_id FROM ingredients WHERE id = ?1",
                [ingredient.id],
                |row| row.get(0),
            )
            .expect("load legacy column");
        assert_eq!(legacy_id, None);
    }

    #[test]
    fn events_persist_meal_services_and_courses_with_guest_count_inheritance() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let store = EventStore::new(&database_path);
        RecipeStore::new(&database_path)
            .initialize()
            .expect("initialize recipes");
        store.initialize().expect("initialize events");

        let saved = store
            .save(EventInput {
                id: None,
                name: "Summer dinner".into(),
                guest_count: 12,
                meal_services: vec![
                    MealServiceInput {
                        id: None,
                        name: "Lunch".into(),
                        date_time: Some("2026-06-20T12:30:00".into()),
                        guest_count: None,
                        position: 0,
                        courses: vec![CourseInput {
                            id: None,
                            name: "Starter".into(),
                            guest_count: Some(10),
                            position: 0,
                            entries: vec![],
                        }],
                    },
                    MealServiceInput {
                        id: None,
                        name: "Dinner".into(),
                        date_time: Some("2026-06-20T19:00:00".into()),
                        guest_count: Some(8),
                        position: 1,
                        courses: vec![],
                    },
                ],
            })
            .expect("save Event");

        assert_eq!(saved.name, "Summer dinner");
        assert_eq!(saved.guest_count, 12);
        assert_eq!(
            saved.date_range,
            Some(EventDateRange {
                start: "2026-06-20T12:30:00".into(),
                end: "2026-06-20T19:00:00".into(),
            })
        );
        assert_eq!(saved.meal_services[0].effective_guest_count, 12);
        assert_eq!(saved.meal_services[0].courses[0].effective_guest_count, 10);
        assert_eq!(saved.meal_services[1].effective_guest_count, 8);

        let reopened_store = EventStore::new(&database_path);
        let reopened = reopened_store.list().expect("list Events");
        assert_eq!(reopened, vec![saved]);
    }

    #[test]
    fn event_entries_scale_the_current_recipe_for_each_guest_count() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create shared ingredient");
        let salt = recipe_store
            .create_ingredient("Salt")
            .expect("create second ingredient");
        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Bread".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![
                    RecipeIngredientLineInput {
                        ingredient_id: flour.id,
                        quantity: Some("1.25".into()),
                        qualitative_amount: None,
                        unit: Some(IngredientUnit {
                            kind: IngredientUnitKind::Mass,
                            value: "kg".into(),
                        }),
                    },
                    RecipeIngredientLineInput {
                        ingredient_id: salt.id,
                        quantity: None,
                        qualitative_amount: Some("to taste".into()),
                        unit: None,
                    },
                ],
            })
            .expect("save complete Recipe");

        let saved = event_store
            .save(EventInput {
                id: None,
                name: "Summer dinner".into(),
                guest_count: 12,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Dinner".into(),
                    date_time: Some("2020-06-20T19:00:00".into()),
                    guest_count: Some(8),
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Main".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![
                            EventRecipeEntryInput {
                                id: None,
                                recipe_id: recipe.id,
                                guest_count: None,
                                position: 0,
                            },
                            EventRecipeEntryInput {
                                id: None,
                                recipe_id: recipe.id,
                                guest_count: Some(2),
                                position: 1,
                            },
                        ],
                    }],
                }],
            })
            .expect("save Event with repeated Recipe entries");

        let course = &saved.meal_services[0].courses[0];
        assert_eq!(course.effective_guest_count, 8);
        assert_eq!(course.entries.len(), 2);
        assert_eq!(course.entries[0].recipe_id, recipe.id);
        assert_eq!(course.entries[0].recipe_title, "Bread");
        assert_eq!(course.entries[0].effective_guest_count, 8);
        assert_eq!(
            course.entries[0].ingredient_lines[0]
                .display_quantity
                .as_deref(),
            Some("2.5")
        );
        assert_eq!(
            course.entries[0].ingredient_lines[1]
                .qualitative_amount
                .as_deref(),
            Some("to taste")
        );
        assert_eq!(course.entries[1].effective_guest_count, 2);
        assert_eq!(
            course.entries[1].ingredient_lines[0]
                .display_quantity
                .as_deref(),
            Some("0.63")
        );
        assert_ne!(course.entries[0].id, course.entries[1].id);

        let reopened = EventStore::new(&database_path).list().expect("list Events");
        assert_eq!(reopened, vec![saved]);
    }

    #[test]
    fn event_scaled_recipe_lines_round_quantities_for_readability() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let water = recipe_store
            .create_ingredient("Water")
            .expect("create Water");
        let salt = recipe_store.create_ingredient("Salt").expect("create Salt");
        let sugar = recipe_store
            .create_ingredient("Sugar")
            .expect("create Sugar");
        let oil = recipe_store.create_ingredient("Oil").expect("create Oil");
        let eggs = recipe_store.create_ingredient("Eggs").expect("create Eggs");
        let pinches = recipe_store
            .create_ingredient("Pinch")
            .expect("create Pinch");
        let feathers = recipe_store
            .create_ingredient("Feather")
            .expect("create Feather");
        let pepper = recipe_store
            .create_ingredient("Pepper")
            .expect("create Pepper");

        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Scaled".into(),
                description: None,
                recipe_yield: Some(3),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![
                    numeric_ingredient_line(flour.id, "125", IngredientUnitKind::Mass, "g"),
                    numeric_ingredient_line(water.id, "700", IngredientUnitKind::Volume, "ml"),
                    numeric_ingredient_line(salt.id, "30", IngredientUnitKind::Mass, "g"),
                    numeric_ingredient_line(sugar.id, "0.228", IngredientUnitKind::Mass, "kg"),
                    numeric_ingredient_line(oil.id, "0.76", IngredientUnitKind::Volume, "l"),
                    numeric_ingredient_line(
                        eggs.id,
                        "20",
                        IngredientUnitKind::BuiltInCount,
                        "piece",
                    ),
                    numeric_ingredient_line(
                        pinches.id,
                        "4",
                        IngredientUnitKind::CustomCount,
                        "pinch",
                    ),
                    numeric_ingredient_line(
                        feathers.id,
                        "0.1",
                        IngredientUnitKind::CustomCount,
                        "feather",
                    ),
                    RecipeIngredientLineInput {
                        ingredient_id: pepper.id,
                        quantity: None,
                        qualitative_amount: Some("to taste".into()),
                        unit: None,
                    },
                ],
            })
            .expect("save Recipe with rounding cases");

        let saved = event_store
            .save(EventInput {
                id: None,
                name: "Rounding dinner".into(),
                guest_count: 1,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Dinner".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Main".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![EventRecipeEntryInput {
                            id: None,
                            recipe_id: recipe.id,
                            guest_count: None,
                            position: 0,
                        }],
                    }],
                }],
            })
            .expect("save Event");

        let lines = &saved.meal_services[0].courses[0].entries[0].ingredient_lines;
        let displays = lines
            .iter()
            .map(|line| line.display_quantity.as_deref())
            .collect::<Vec<_>>();
        assert_eq!(
            displays,
            [
                Some("40"),
                Some("230"),
                Some("10"),
                Some("0.08"),
                Some("0.25"),
                Some("6.5"),
                Some("1.5"),
                Some("0.5"),
                None,
            ]
        );
        assert_eq!(lines[3].unit.as_ref().unwrap().value, "kg");
        assert_eq!(lines[4].unit.as_ref().unwrap().value, "l");
        assert_eq!(lines[8].qualitative_amount.as_deref(), Some("to taste"));
    }

    #[test]
    fn event_shopping_list_rounds_subtotals_and_total_from_exact_values() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let water = recipe_store
            .create_ingredient("Water")
            .expect("create Water");
        let eggs = recipe_store.create_ingredient("Eggs").expect("create Eggs");
        let pinches = recipe_store
            .create_ingredient("Pinch")
            .expect("create Pinch");
        let feathers = recipe_store
            .create_ingredient("Feather")
            .expect("create Feather");
        let pepper = recipe_store
            .create_ingredient("Pepper")
            .expect("create Pepper");

        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Scaled".into(),
                description: None,
                recipe_yield: Some(3),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![
                    numeric_ingredient_line(flour.id, "2988", IngredientUnitKind::Mass, "g"),
                    numeric_ingredient_line(water.id, "1000", IngredientUnitKind::Volume, "ml"),
                    numeric_ingredient_line(
                        eggs.id,
                        "14",
                        IngredientUnitKind::BuiltInCount,
                        "piece",
                    ),
                    numeric_ingredient_line(
                        pinches.id,
                        "2",
                        IngredientUnitKind::CustomCount,
                        "pinch",
                    ),
                    numeric_ingredient_line(
                        feathers.id,
                        "0.1",
                        IngredientUnitKind::CustomCount,
                        "feather",
                    ),
                    RecipeIngredientLineInput {
                        ingredient_id: pepper.id,
                        quantity: None,
                        qualitative_amount: Some("to taste".into()),
                        unit: None,
                    },
                ],
            })
            .expect("save Recipe with rounding cases");

        let service = |position: usize, name: &str| MealServiceInput {
            id: None,
            name: name.into(),
            date_time: None,
            guest_count: None,
            position,
            courses: vec![CourseInput {
                id: None,
                name: "Main".into(),
                guest_count: None,
                position: 0,
                entries: vec![EventRecipeEntryInput {
                    id: None,
                    recipe_id: recipe.id,
                    guest_count: None,
                    position: 0,
                }],
            }],
        };

        let saved = event_store
            .save(EventInput {
                id: None,
                name: "Rounding dinner".into(),
                guest_count: 1,
                meal_services: vec![service(0, "Lunch"), service(1, "Dinner")],
            })
            .expect("save Event");

        let subtotal = &saved.shopping_list.meal_services[0];
        let subtotal_displays = subtotal
            .numeric_lines
            .iter()
            .map(|line| {
                (
                    line.display_quantity.as_deref(),
                    line.unit.as_ref().map(|unit| unit.value.as_str()),
                )
            })
            .collect::<Vec<_>>();
        assert_eq!(
            subtotal_displays,
            [
                (Some("1"), Some("kg")),
                (Some("330"), Some("ml")),
                (Some("4.5"), Some("piece")),
                (Some("0.5"), Some("pinch")),
                (Some("0.5"), Some("feather")),
            ]
        );
        assert_eq!(subtotal.qualitative_lines.len(), 1);

        let total = &saved.shopping_list.event_total;
        let total_displays = total
            .numeric_lines
            .iter()
            .map(|line| {
                (
                    line.display_quantity.as_deref(),
                    line.unit.as_ref().map(|unit| unit.value.as_str()),
                )
            })
            .collect::<Vec<_>>();
        assert_eq!(
            total_displays,
            [
                (Some("1.99"), Some("kg")),
                (Some("670"), Some("ml")),
                (Some("9.5"), Some("piece")),
                (Some("1.5"), Some("pinch")),
                (Some("0.5"), Some("feather")),
            ]
        );
        assert_eq!(total.qualitative_lines.len(), 2);
    }

    #[test]
    fn referenced_recipes_stay_complete_and_event_entries_follow_recipe_edits() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create shared ingredient");
        let recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Bread".into(),
                description: None,
                recipe_yield: Some(2),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: flour.id,
                    quantity: Some("3".into()),
                    qualitative_amount: None,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::Mass,
                        value: "g".into(),
                    }),
                }],
            })
            .expect("save complete Recipe");

        event_store
            .save(EventInput {
                id: None,
                name: "Old dinner".into(),
                guest_count: 4,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Dinner".into(),
                    date_time: Some("2020-06-20T19:00:00".into()),
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Main".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![EventRecipeEntryInput {
                            id: None,
                            recipe_id: recipe.id,
                            guest_count: None,
                            position: 0,
                        }],
                    }],
                }],
            })
            .expect("save past-dated Event");
        assert_eq!(
            event_store.list().expect("list Events")[0].meal_services[0].courses[0].entries[0]
                .ingredient_lines[0]
                .display_quantity
                .as_deref(),
            Some("6")
        );

        let cleared_yield = recipe_store.save(RecipeInput {
            id: Some(recipe.id),
            title: recipe.title.clone(),
            description: None,
            recipe_yield: None,
            prep_time_minutes: None,
            cook_time_minutes: None,
            steps: vec![],
            tags: vec![],
            ingredient_lines: recipe
                .ingredient_lines
                .iter()
                .map(|line| RecipeIngredientLineInput {
                    ingredient_id: line.ingredient.id,
                    quantity: line.quantity.clone(),
                    qualitative_amount: line.qualitative_amount.clone(),
                    unit: line.unit.clone(),
                })
                .collect(),
        });
        assert!(cleared_yield.is_err());

        let cleared_lines = recipe_store.save(RecipeInput {
            id: Some(recipe.id),
            title: recipe.title.clone(),
            description: None,
            recipe_yield: Some(2),
            prep_time_minutes: None,
            cook_time_minutes: None,
            steps: vec![],
            tags: vec![],
            ingredient_lines: vec![],
        });
        assert!(cleared_lines.is_err());

        recipe_store
            .save(RecipeInput {
                id: Some(recipe.id),
                title: "Bread".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: flour.id,
                    quantity: Some("1".into()),
                    qualitative_amount: None,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::Mass,
                        value: "g".into(),
                    }),
                }],
            })
            .expect("edit referenced Recipe");

        let events = event_store.list().expect("list Events after Recipe edit");
        assert_eq!(
            events[0].meal_services[0].courses[0].entries[0].ingredient_lines[0]
                .display_quantity
                .as_deref(),
            Some("1")
        );
    }

    #[test]
    fn event_entries_reject_recipes_without_a_yield_or_ingredient_lines() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let incomplete = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Unfinished soup".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![],
            })
            .expect("save incomplete Recipe");

        let save = event_store.save(EventInput {
            id: None,
            name: "Dinner".into(),
            guest_count: 4,
            meal_services: vec![MealServiceInput {
                id: None,
                name: "Dinner".into(),
                date_time: None,
                guest_count: None,
                position: 0,
                courses: vec![CourseInput {
                    id: None,
                    name: "Main".into(),
                    guest_count: None,
                    position: 0,
                    entries: vec![EventRecipeEntryInput {
                        id: None,
                        recipe_id: incomplete.id,
                        guest_count: None,
                        position: 0,
                    }],
                }],
            }],
        });
        assert!(save.is_err());
        assert!(event_store.list().expect("list Events").is_empty());
    }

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
                export_template: ExportTemplate::KitchenSheet,
            })
            .expect("save settings");

        let reopened_store = SettingsStore::new(database_path);
        assert_eq!(
            reopened_store.load().expect("load settings"),
            Settings {
                language_preference: LanguagePreference::French,
                theme_preference: ThemePreference::Dark,
                export_template: ExportTemplate::KitchenSheet,
            }
        );
    }

    #[test]
    fn adds_the_export_template_column_to_an_existing_settings_database() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let connection = Connection::open(&database_path).expect("open settings database");
        connection
            .execute_batch(
                "CREATE TABLE settings (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    language_preference TEXT NOT NULL DEFAULT 'system',
                    theme_preference TEXT NOT NULL DEFAULT 'system'
                );
                INSERT INTO settings (id) VALUES (1);",
            )
            .expect("create legacy settings table");
        drop(connection);

        let store = SettingsStore::new(&database_path);
        store.initialize().expect("migrate settings");

        assert_eq!(
            store
                .load()
                .expect("load migrated settings")
                .export_template,
            ExportTemplate::Cookbook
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
                ingredient_lines: vec![],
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
                ingredient_lines: vec![],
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
    fn archived_catalog_items_stay_referenced_restore_and_delete_only_when_unused() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = store.create_ingredient("Flour").expect("create ingredient");
        let recipe = store
            .save(RecipeInput {
                id: None,
                title: "Bread".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: flour.id,
                    quantity: Some("1".into()),
                    qualitative_amount: None,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::Mass,
                        value: "kg".into(),
                    }),
                }],
            })
            .expect("save recipe");
        let event = event_store
            .save(EventInput {
                id: None,
                name: "Dinner".into(),
                guest_count: 8,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Supper".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Main".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![EventRecipeEntryInput {
                            id: None,
                            recipe_id: recipe.id,
                            guest_count: None,
                            position: 0,
                        }],
                    }],
                }],
            })
            .expect("save Event");

        assert!(store.delete_archived_recipe(recipe.id).is_err());
        store.archive_recipe(recipe.id).expect("archive Recipe");
        assert!(store
            .list(Some("Bread"))
            .expect("search active Recipes")
            .is_empty());
        let archived_recipes = store
            .list_archived_recipes(Some("Bread"))
            .expect("list archived Recipes");
        assert_eq!(archived_recipes.len(), 1);
        assert_eq!(archived_recipes[0].recipe.id, recipe.id);
        assert_eq!(archived_recipes[0].reference_count, 1);
        assert!(store.delete_archived_recipe(recipe.id).is_err());
        let event_after_archive = event_store.list().expect("load existing Event");
        assert_eq!(event_after_archive[0].id, event.id);
        assert_eq!(
            event_after_archive[0].meal_services[0].courses[0].entries[0].recipe_title,
            "Bread"
        );

        store.restore_recipe(recipe.id).expect("restore Recipe");
        assert_eq!(store.list(None).expect("list restored Recipes").len(), 1);
        assert!(store
            .list_archived_recipes(None)
            .expect("list archived Recipes")
            .is_empty());

        store
            .archive_ingredient(flour.id)
            .expect("archive Ingredient");
        assert!(store
            .list_ingredients()
            .expect("list active Ingredients")
            .is_empty());
        let archived_ingredients = store
            .list_archived_ingredients()
            .expect("list archived Ingredients");
        assert_eq!(archived_ingredients.len(), 1);
        assert_eq!(archived_ingredients[0].ingredient.id, flour.id);
        assert_eq!(archived_ingredients[0].reference_count, 1);
        assert!(store.delete_archived_ingredient(flour.id).is_err());
        let recipe_after_archive = store
            .list(None)
            .expect("load Recipe with archived Ingredient");
        assert_eq!(
            recipe_after_archive[0].ingredient_lines[0].ingredient.name,
            "Flour"
        );
        assert_eq!(
            event_store
                .list()
                .expect("load Event with archived Ingredient")[0]
                .meal_services[0]
                .courses[0]
                .entries[0]
                .ingredient_lines[0]
                .ingredient
                .name,
            "Flour",
        );

        store
            .restore_ingredient(flour.id)
            .expect("restore Ingredient");
        assert_eq!(
            store.list_ingredients().expect("list restored Ingredients"),
            [flour]
        );

        let unused = store
            .create_ingredient("Unused")
            .expect("create unused Ingredient");
        store
            .archive_ingredient(unused.id)
            .expect("archive unused Ingredient");
        store
            .delete_archived_ingredient(unused.id)
            .expect("delete archived unused Ingredient");
        assert!(store
            .list_archived_ingredients()
            .expect("list archived Ingredients")
            .is_empty());

        let unused_recipe = store
            .save(RecipeInput {
                id: None,
                title: "Unused recipe".into(),
                description: None,
                recipe_yield: None,
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec!["Remove with the archived Recipe".into()],
                tags: vec![],
                ingredient_lines: vec![],
            })
            .expect("save unused Recipe");
        store
            .archive_recipe(unused_recipe.id)
            .expect("archive unused Recipe");
        store
            .delete_archived_recipe(unused_recipe.id)
            .expect("delete archived unused Recipe");
        let connection = store.connection().expect("reopen catalog database");
        let remaining_steps: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM recipe_steps WHERE recipe_id = ?1",
                [unused_recipe.id],
                |row| row.get(0),
            )
            .expect("check deleted Recipe details");
        assert_eq!(remaining_steps, 0);
    }

    #[test]
    fn existing_catalog_databases_gain_default_active_archive_columns() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let connection = Connection::open(&database_path).expect("open legacy database");
        connection
            .execute_batch(
                "CREATE TABLE recipes (
                 id INTEGER PRIMARY KEY,
                 title TEXT NOT NULL,
                 description TEXT,
                 recipe_yield INTEGER,
                 prep_time_minutes INTEGER,
                 cook_time_minutes INTEGER
             );
             CREATE TABLE ingredients (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
             INSERT INTO recipes (id, title) VALUES (1, 'Legacy bread');
             INSERT INTO ingredients (id, name) VALUES (1, 'Legacy flour');",
            )
            .expect("create legacy catalog schema");
        drop(connection);

        let store = RecipeStore::new(&database_path);
        store.initialize().expect("migrate catalog schema");
        EventStore::new(&database_path)
            .initialize()
            .expect("initialize event tables");

        assert_eq!(
            store.list(None).expect("list migrated Recipes")[0].title,
            "Legacy bread"
        );
        assert_eq!(
            store.list_ingredients().expect("list migrated Ingredients")[0].name,
            "Legacy flour"
        );
        assert!(store
            .list_archived_recipes(None)
            .expect("list archived Recipes")
            .is_empty());
        assert!(store
            .list_archived_ingredients()
            .expect("list archived Ingredients")
            .is_empty());
    }

    #[test]
    fn unit_catalog_seeds_builtin_counts_idempotently() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let store = RecipeStore::new(&database_path);
        store.initialize().expect("initialize recipes");
        store.initialize().expect("reinitialize recipes");

        let units = store.list_units().expect("list units");
        assert_eq!(
            units
                .iter()
                .map(|unit| (unit.origin, unit.label.as_str()))
                .collect::<Vec<_>>(),
            [
                (UnitOrigin::BuiltInCount, "piece"),
                (UnitOrigin::BuiltInCount, "clove"),
                (UnitOrigin::BuiltInCount, "can"),
                (UnitOrigin::BuiltInCount, "bunch"),
                (UnitOrigin::BuiltInCount, "slice"),
                (UnitOrigin::BuiltInCount, "leaf"),
                (UnitOrigin::BuiltInCount, "sprig"),
            ]
        );

        let clove_id = units
            .iter()
            .find(|unit| unit.label == "clove")
            .expect("built-in clove")
            .id;
        store.archive_unit(clove_id).expect("archive built-in unit");
        assert!(store
            .list_units()
            .expect("list units")
            .iter()
            .all(|unit| unit.id != clove_id));
        assert!(store
            .list_archived_units()
            .expect("list archived units")
            .iter()
            .any(|item| item.unit.id == clove_id));
        store
            .delete_archived_unit(clove_id)
            .expect("delete archived built-in unit");
        assert!(store
            .list_archived_units()
            .expect("list archived units")
            .iter()
            .all(|item| item.unit.id != clove_id));
    }

    #[test]
    fn unit_catalog_adopts_existing_custom_count_labels_once() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let connection = Connection::open(&database_path).expect("open legacy database");
        connection
            .execute_batch(
                "CREATE TABLE recipes (
                 id INTEGER PRIMARY KEY,
                 title TEXT NOT NULL,
                 description TEXT,
                 recipe_yield INTEGER,
                 prep_time_minutes INTEGER,
                 cook_time_minutes INTEGER
             );
             CREATE TABLE ingredients (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
             CREATE TABLE recipe_ingredient_lines (
                 id INTEGER PRIMARY KEY,
                 recipe_id INTEGER NOT NULL,
                 position INTEGER NOT NULL,
                 ingredient_id INTEGER NOT NULL,
                 quantity TEXT,
                 qualitative_amount TEXT,
                 unit_kind TEXT,
                 unit_value TEXT,
                 UNIQUE (recipe_id, position)
             );
             INSERT INTO recipes (id, title) VALUES (1, 'Legacy');
             INSERT INTO ingredients (id, name) VALUES (1, 'Salt'), (2, 'Pepper');
             INSERT INTO recipe_ingredient_lines
                 (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
             VALUES
                 (1, 0, 1, '1', 'custom_count', 'pinch'),
                 (1, 1, 2, '2', 'custom_count', 'Pinch'),
                 (1, 2, 1, '1', 'custom_count', 'dash'),
                 (1, 3, 2, '1', 'built_in_count', 'clove'),
                 (1, 4, 2, '1', 'custom_count', 'g');",
            )
            .expect("create legacy catalog data");
        connection
            .execute(
                "INSERT INTO recipe_ingredient_lines
                     (recipe_id, position, ingredient_id, qualitative_amount)
                 VALUES (1, 5, 1, 'to taste')",
                [],
            )
            .expect("create legacy qualitative line");
        drop(connection);

        let store = RecipeStore::new(&database_path);
        store.initialize().expect("initialize recipes");
        store.initialize().expect("reinitialize recipes");

        let custom_labels = store
            .list_units()
            .expect("list units")
            .into_iter()
            .filter(|unit| unit.origin == UnitOrigin::CustomCount)
            .map(|unit| unit.label.to_lowercase())
            .collect::<Vec<_>>();
        assert_eq!(custom_labels, ["dash", "pinch"]);

        assert!(store
            .list_qualitative_amount_presets()
            .expect("list qualitative amounts")
            .is_empty());
        let recipes = store.list(None).expect("list Recipes");
        assert_eq!(
            recipes[0].ingredient_lines[5].qualitative_amount.as_deref(),
            Some("to taste")
        );
    }

    #[test]
    fn unit_catalog_validates_labels_and_propagates_renames_to_lines_and_defaults() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let store = RecipeStore::new(&database_path);
        store.initialize().expect("initialize recipes");

        assert!(store.create_unit("   ").is_err());
        assert!(store.create_unit("g").is_err());
        assert!(store.create_unit("KG").is_err());
        let pinch = store.create_unit("Pinch").expect("create custom unit");
        assert_eq!(pinch.origin, UnitOrigin::CustomCount);
        assert!(!pinch.is_archived);
        assert!(store.create_unit("PINCH").is_err());

        let built_in = store
            .list_units()
            .expect("list units")
            .into_iter()
            .find(|unit| unit.label == "clove")
            .expect("built-in unit");
        assert_eq!(built_in.origin, UnitOrigin::BuiltInCount);
        assert!(store.rename_unit(built_in.id, "cloves").is_err());

        let salt = store
            .create_ingredient_with_default(
                "Salt",
                Some(&IngredientDefaultAmountInput {
                    kind: IngredientDefaultAmountKind::Unit,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::CustomCount,
                        value: "Pinch".into(),
                    }),
                    qualitative_preset_id: None,
                }),
            )
            .expect("create Ingredient with default unit");
        let default_amount = salt.default_amount.expect("default amount");
        assert_eq!(default_amount.kind, IngredientDefaultAmountKind::Unit);
        assert_eq!(default_amount.unit.expect("default unit").value, "Pinch");

        store
            .save(RecipeInput {
                id: None,
                title: "Salted".into(),
                description: None,
                recipe_yield: Some(2),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: salt.id,
                    quantity: Some("1".into()),
                    qualitative_amount: None,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::CustomCount,
                        value: "pinch".into(),
                    }),
                }],
            })
            .expect("save Recipe");

        let renamed = store.rename_unit(pinch.id, "Dash").expect("rename unit");
        assert_eq!(renamed.label, "Dash");
        assert_eq!(
            store.list(None).expect("list Recipes")[0].ingredient_lines[0]
                .unit
                .as_ref()
                .expect("line unit")
                .value,
            "Dash"
        );
        let reloaded_salt = store
            .list_ingredients()
            .expect("list Ingredients")
            .into_iter()
            .find(|ingredient| ingredient.id == salt.id)
            .expect("reloaded Ingredient");
        assert_eq!(
            reloaded_salt
                .default_amount
                .expect("default amount")
                .unit
                .expect("default unit")
                .value,
            "Dash"
        );

        let packet = store.create_unit("packet").expect("create unit");
        store
            .rename_unit(packet.id, "packets")
            .expect("rename unit");
        store
            .create_unit("packet")
            .expect("create unit reusing the renamed label");

        store
            .archive_unit(pinch.id)
            .expect("archive referenced unit");
        let archived = store.list_archived_units().expect("list archived units");
        assert_eq!(archived.len(), 1);
        assert_eq!(archived[0].unit.id, pinch.id);
        assert!(archived[0].reference_count > 0);
        assert!(store.delete_archived_unit(pinch.id).is_err());
        store.restore_unit(pinch.id).expect("restore unit");
        assert!(store
            .list_archived_units()
            .expect("list archived units")
            .is_empty());

        let unused = store.create_unit("splash").expect("create unused unit");
        store.archive_unit(unused.id).expect("archive unused unit");
        store
            .delete_archived_unit(unused.id)
            .expect("delete archived unused unit");
        assert!(!store
            .list_units()
            .expect("list units")
            .iter()
            .any(|unit| unit.id == unused.id));
    }

    #[test]
    fn qualitative_amount_presets_manage_lifecycle_without_rewriting_line_text() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let store = RecipeStore::new(&database_path);
        store.initialize().expect("initialize recipes");

        assert!(store.create_qualitative_amount_preset("  ").is_err());
        let preset = store
            .create_qualitative_amount_preset("To taste")
            .expect("create preset");
        assert!(!preset.is_archived);
        assert!(store.create_qualitative_amount_preset("to TASTE").is_err());

        let flour = store
            .create_ingredient_with_default(
                "Flour",
                Some(&IngredientDefaultAmountInput {
                    kind: IngredientDefaultAmountKind::QualitativePreset,
                    unit: None,
                    qualitative_preset_id: Some(preset.id),
                }),
            )
            .expect("create Ingredient with default preset");
        let default_amount = flour.default_amount.expect("default amount");
        assert_eq!(
            default_amount.kind,
            IngredientDefaultAmountKind::QualitativePreset
        );
        assert_eq!(
            default_amount.qualitative_amount.as_deref(),
            Some("To taste")
        );

        store
            .save(RecipeInput {
                id: None,
                title: "Seasoned".into(),
                description: None,
                recipe_yield: Some(2),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: flour.id,
                    quantity: None,
                    qualitative_amount: Some("To taste".into()),
                    unit: None,
                }],
            })
            .expect("save Recipe");

        store
            .rename_qualitative_amount_preset(preset.id, "As needed")
            .expect("rename preset");
        assert_eq!(
            store.list(None).expect("list Recipes")[0].ingredient_lines[0]
                .qualitative_amount
                .as_deref(),
            Some("To taste")
        );
        let reloaded_flour = store
            .list_ingredients()
            .expect("list Ingredients")
            .into_iter()
            .find(|ingredient| ingredient.id == flour.id)
            .expect("reloaded Ingredient");
        assert_eq!(
            reloaded_flour
                .default_amount
                .expect("default amount")
                .qualitative_amount
                .as_deref(),
            Some("As needed")
        );

        store
            .archive_qualitative_amount_preset(preset.id)
            .expect("archive referenced preset");
        let archived = store
            .list_archived_qualitative_amount_presets()
            .expect("list archived presets");
        assert_eq!(archived.len(), 1);
        assert_eq!(archived[0].preset.id, preset.id);
        assert!(archived[0].reference_count > 0);
        assert!(store
            .delete_archived_qualitative_amount_preset(preset.id)
            .is_err());
        store
            .restore_qualitative_amount_preset(preset.id)
            .expect("restore preset");
        assert!(store
            .list_archived_qualitative_amount_presets()
            .expect("list archived presets")
            .is_empty());

        let unused = store
            .create_qualitative_amount_preset("For garnish")
            .expect("create unused preset");
        store
            .archive_qualitative_amount_preset(unused.id)
            .expect("archive unused preset");
        store
            .delete_archived_qualitative_amount_preset(unused.id)
            .expect("delete archived unused preset");
        assert!(!store
            .list_qualitative_amount_presets()
            .expect("list presets")
            .iter()
            .any(|candidate| candidate.id == unused.id));
    }

    #[test]
    fn ingredient_default_amount_supports_unit_preset_and_none() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("library.sqlite");
        let store = RecipeStore::new(&database_path);
        store.initialize().expect("initialize recipes");

        let plain = store
            .create_ingredient("Plain")
            .expect("create plain Ingredient");
        assert!(plain.default_amount.is_none());

        let unit = store.create_unit("packet").expect("create unit");
        let preset = store
            .create_qualitative_amount_preset("to taste")
            .expect("create preset");

        let with_unit = store
            .set_ingredient_default_amount(
                plain.id,
                Some(&IngredientDefaultAmountInput {
                    kind: IngredientDefaultAmountKind::Unit,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::CustomCount,
                        value: "packet".into(),
                    }),
                    qualitative_preset_id: None,
                }),
            )
            .expect("set unit default");
        assert_eq!(
            with_unit
                .default_amount
                .expect("default amount")
                .unit
                .expect("default unit")
                .value,
            "packet"
        );

        store
            .archive_unit(unit.id)
            .expect("archive unit used as a default");
        let archived_unit_default = store
            .list_ingredients()
            .expect("list Ingredients")
            .into_iter()
            .find(|ingredient| ingredient.id == plain.id)
            .expect("reloaded Ingredient")
            .default_amount
            .expect("default amount");
        assert!(archived_unit_default.is_archived);
        assert!(store.delete_archived_unit(unit.id).is_err());
        store.restore_unit(unit.id).expect("restore unit");

        let with_metric = store
            .set_ingredient_default_amount(
                plain.id,
                Some(&IngredientDefaultAmountInput {
                    kind: IngredientDefaultAmountKind::Unit,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::Mass,
                        value: "kg".into(),
                    }),
                    qualitative_preset_id: None,
                }),
            )
            .expect("set metric default");
        let metric_default = with_metric.default_amount.expect("default amount");
        assert_eq!(metric_default.unit.expect("metric unit").value, "kg");
        assert!(!metric_default.is_archived);

        let with_preset = store
            .set_ingredient_default_amount(
                plain.id,
                Some(&IngredientDefaultAmountInput {
                    kind: IngredientDefaultAmountKind::QualitativePreset,
                    unit: None,
                    qualitative_preset_id: Some(preset.id),
                }),
            )
            .expect("set preset default");
        let default_amount = with_preset.default_amount.expect("default amount");
        assert!(default_amount.unit.is_none());
        assert_eq!(
            default_amount.qualitative_amount.as_deref(),
            Some("to taste")
        );

        store
            .save(RecipeInput {
                id: None,
                title: "Snack".into(),
                description: None,
                recipe_yield: Some(1),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: plain.id,
                    quantity: Some("1".into()),
                    qualitative_amount: None,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::BuiltInCount,
                        value: "piece".into(),
                    }),
                }],
            })
            .expect("save Recipe");
        let recipes = store.list(None).expect("list Recipes");
        let line_default = recipes[0].ingredient_lines[0]
            .ingredient
            .default_amount
            .as_ref()
            .expect("line Ingredient default amount");
        assert_eq!(
            line_default.kind,
            IngredientDefaultAmountKind::QualitativePreset
        );

        store
            .archive_qualitative_amount_preset(preset.id)
            .expect("archive preset used as a default");
        let archived_preset_default = store
            .list_ingredients()
            .expect("list Ingredients")
            .into_iter()
            .find(|ingredient| ingredient.id == plain.id)
            .expect("reloaded Ingredient")
            .default_amount
            .expect("default amount");
        assert!(archived_preset_default.is_archived);
        assert!(store
            .delete_archived_qualitative_amount_preset(preset.id)
            .is_err());
        store
            .restore_qualitative_amount_preset(preset.id)
            .expect("restore preset");

        let cleared = store
            .set_ingredient_default_amount(plain.id, None)
            .expect("clear default");
        assert!(cleared.default_amount.is_none());

        assert!(store
            .set_ingredient_default_amount(
                plain.id,
                Some(&IngredientDefaultAmountInput {
                    kind: IngredientDefaultAmountKind::Unit,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::CustomCount,
                        value: "missing".into(),
                    }),
                    qualitative_preset_id: None,
                }),
            )
            .is_err());
    }

    #[test]
    fn recipe_edits_replace_details_and_reject_invalid_required_values() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let store = RecipeStore::new(&database_path);
        store.initialize().expect("initialize recipes");
        EventStore::new(&database_path)
            .initialize()
            .expect("initialize events");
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
                ingredient_lines: vec![],
            })
            .expect("save recipe");
        assert!(!saved.is_complete);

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
                ingredient_lines: vec![],
            })
            .expect("update recipe");

        assert_eq!(updated.title, "Soupe aux légumes");
        assert_eq!(updated.recipe_yield, Some(2));
        assert_eq!(updated.steps, ["Étape 1"]);
        assert_eq!(updated.tags, ["rapide"]);
        assert!(!updated.is_complete);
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
                ingredient_lines: vec![],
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
                ingredient_lines: vec![],
            })
            .is_err());
    }

    #[test]
    fn shared_ingredients_rename_across_ordered_recipe_lines_and_complete_recipes() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let store = RecipeStore::new(temporary_directory.path().join("recipes.sqlite"));
        store.initialize().expect("initialize recipes");
        let flour = store
            .create_ingredient("Flour")
            .expect("create shared ingredient");
        let salt = store
            .create_ingredient("Salt")
            .expect("create second ingredient");
        let yeast = store
            .create_ingredient("Yeast")
            .expect("create third ingredient");

        let recipe = store
            .save(RecipeInput {
                id: None,
                title: "Bread".into(),
                description: None,
                recipe_yield: Some(2),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![
                    RecipeIngredientLineInput {
                        ingredient_id: flour.id,
                        quantity: Some("1,25".into()),
                        qualitative_amount: None,
                        unit: Some(IngredientUnit {
                            kind: IngredientUnitKind::Mass,
                            value: "kg".into(),
                        }),
                    },
                    RecipeIngredientLineInput {
                        ingredient_id: salt.id,
                        quantity: None,
                        qualitative_amount: Some("to taste".into()),
                        unit: None,
                    },
                    RecipeIngredientLineInput {
                        ingredient_id: yeast.id,
                        quantity: Some("2".into()),
                        qualitative_amount: None,
                        unit: Some(IngredientUnit {
                            kind: IngredientUnitKind::CustomCount,
                            value: " Soup   Spoon ".into(),
                        }),
                    },
                ],
            })
            .expect("save recipe with ingredient lines");

        assert!(recipe.is_complete);
        assert_eq!(recipe.ingredient_line_count, 3);
        assert_eq!(
            recipe
                .ingredient_lines
                .iter()
                .map(|line| line.ingredient.name.as_str())
                .collect::<Vec<_>>(),
            ["Flour", "Salt", "Yeast"]
        );
        assert_eq!(recipe.ingredient_lines[0].quantity.as_deref(), Some("1.25"));
        let custom_unit = recipe.ingredient_lines[2]
            .unit
            .as_ref()
            .expect("custom count unit");
        assert_eq!(custom_unit.value, "Soup   Spoon");
        assert_eq!(custom_unit.identity_key(), "count:custom:soup spoon");
        assert_eq!(
            recipe.ingredient_lines[1].qualitative_amount.as_deref(),
            Some("to taste")
        );

        store
            .rename_ingredient(flour.id, "Bread flour")
            .expect("rename shared ingredient");
        store
            .save(RecipeInput {
                id: None,
                title: "Pancakes".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec![],
                tags: vec![],
                ingredient_lines: vec![RecipeIngredientLineInput {
                    ingredient_id: flour.id,
                    quantity: Some("2".into()),
                    qualitative_amount: None,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::Mass,
                        value: "kg".into(),
                    }),
                }],
            })
            .expect("link shared Ingredient from a second Recipe");
        let reopened = RecipeStore::new(temporary_directory.path().join("recipes.sqlite"));
        let renamed_recipe = reopened
            .list(Some("bread flour"))
            .expect("search ingredient name");

        assert_eq!(renamed_recipe.len(), 2);
        assert_eq!(
            renamed_recipe[0].ingredient_lines[0].ingredient.name,
            "Bread flour"
        );
        assert_eq!(renamed_recipe[0].ingredient_lines[0].position, 0);
        assert_eq!(renamed_recipe[0].ingredient_lines[1].position, 1);
    }

    #[test]
    fn ingredient_units_preserve_builtin_identity_and_normalize_custom_labels() {
        let built_in_english = IngredientUnit {
            kind: IngredientUnitKind::BuiltInCount,
            value: "clove".into(),
        };
        let built_in_french = IngredientUnit {
            kind: IngredientUnitKind::BuiltInCount,
            value: "clove".into(),
        };
        let custom_one = IngredientUnit {
            kind: IngredientUnitKind::CustomCount,
            value: "  Soup   Spoon ".into(),
        };
        let custom_two = IngredientUnit {
            kind: IngredientUnitKind::CustomCount,
            value: "soup spoon".into(),
        };

        assert_eq!(
            built_in_english.identity_key(),
            built_in_french.identity_key()
        );
        assert_eq!(built_in_english.identity_key(), "count:builtin:clove");
        assert_eq!(custom_one.identity_key(), custom_two.identity_key());
        assert_eq!(custom_one.identity_key(), "count:custom:soup spoon");
        assert_ne!(built_in_english.identity_key(), custom_one.identity_key());
    }

    #[test]
    fn pdf_unit_labels_follow_quantity_and_language() {
        let leaf = IngredientUnit {
            kind: IngredientUnitKind::BuiltInCount,
            value: "leaf".into(),
        };
        let grams = IngredientUnit {
            kind: IngredientUnitKind::Mass,
            value: "g".into(),
        };
        let custom = IngredientUnit {
            kind: IngredientUnitKind::CustomCount,
            value: "soup spoon".into(),
        };

        assert_eq!(pdf_unit_label(&leaf, "en", "1"), "leaf");
        assert_eq!(pdf_unit_label(&leaf, "en", "2"), "leaves");
        assert_eq!(pdf_unit_label(&leaf, "fr", "1"), "feuille");
        assert_eq!(pdf_unit_label(&leaf, "fr", "2"), "feuilles");
        assert_eq!(pdf_unit_label(&grams, "fr", "2"), "g");
        assert_eq!(pdf_unit_label(&custom, "en", "2"), "soup spoon");
    }

    #[test]
    fn recipe_search_matches_any_term_by_title_then_ingredient_then_tag() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let store = RecipeStore::new(temporary_directory.path().join("recipes.sqlite"));
        store.initialize().expect("initialize recipes");
        let basil = store.create_ingredient("Basil").expect("create ingredient");

        for (title, tags, ingredient_lines) in [
            ("Basil cake", vec![], vec![]),
            (
                "Garden soup",
                vec![],
                vec![RecipeIngredientLineInput {
                    ingredient_id: basil.id,
                    quantity: Some("1".into()),
                    qualitative_amount: None,
                    unit: Some(IngredientUnit {
                        kind: IngredientUnitKind::BuiltInCount,
                        value: "leaf".into(),
                    }),
                }],
            ),
            ("Summer pasta", vec!["fresh".into()], vec![]),
        ] {
            store
                .save(RecipeInput {
                    id: None,
                    title: title.into(),
                    description: None,
                    recipe_yield: None,
                    prep_time_minutes: None,
                    cook_time_minutes: None,
                    steps: vec![],
                    tags,
                    ingredient_lines,
                })
                .expect("save searchable recipe");
        }

        let results = store.list(Some("fresh basil")).expect("search recipes");

        assert_eq!(
            results
                .iter()
                .map(|recipe| recipe.title.as_str())
                .collect::<Vec<_>>(),
            ["Basil cake", "Garden soup", "Summer pasta"]
        );
    }

    #[test]
    fn exports_event_recipes_sheet_pdf_scaled_to_fixed_servings_without_private_fields() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let egg = recipe_store.create_ingredient("Egg").expect("create Egg");
        let brioche = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Brioche".into(),
                description: Some("PRIVATE DESCRIPTION".into()),
                recipe_yield: Some(4),
                prep_time_minutes: Some(15),
                cook_time_minutes: Some(30),
                steps: vec!["Mix flour and eggs.".into(), "Bake until golden.".into()],
                tags: vec!["PRIVATE TAG".into()],
                ingredient_lines: vec![
                    numeric_ingredient_line(flour.id, "400", IngredientUnitKind::Mass, "g"),
                    numeric_ingredient_line(egg.id, "2", IngredientUnitKind::BuiltInCount, "piece"),
                ],
            })
            .expect("save Brioche");

        let event = event_store
            .save(EventInput {
                id: None,
                name: "Spring Workshop".into(),
                guest_count: 40,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Morning Service".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Pastry Course".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![EventRecipeEntryInput {
                            id: None,
                            recipe_id: brioche.id,
                            guest_count: None,
                            position: 0,
                        }],
                    }],
                }],
            })
            .expect("save Event");

        let output_path = temporary_directory.path().join("handout.pdf");
        let connection = recipe_store.connection().expect("open test database");
        export_event_recipes_sheet_pdf_to_connection(
            &connection,
            event.id,
            &[brioche.id],
            6,
            "en",
            output_path.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .expect("export Event recipes sheet PDF");

        let pdf = std::fs::read(output_path).expect("read PDF");
        let parsed = PdfDocument::parse(&pdf, &PdfParseOptions::default(), &mut Vec::new())
            .expect("parse exported PDF");
        assert_eq!(parsed.pages.len(), 1);
        let text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");
        assert!(text.contains("Spring Workshop"));
        assert!(text.contains("6 servings"));
        assert!(text.contains("Page 1 / 1"));
        assert!(text.contains("Brioche"));
        assert!(text.contains("15 min"));
        assert!(text.contains("30 min"));
        assert!(text.contains("Flour"));
        assert!(text.contains("600 g"));
        assert!(text.contains("Egg"));
        assert!(text.contains("3 pieces"));
        assert!(text.contains("Mix flour and eggs."));
        assert!(text.contains("Bake until golden."));
        assert!(!text.contains("40"));
        assert!(!text.contains("PRIVATE DESCRIPTION"));
        assert!(!text.contains("PRIVATE TAG"));
        assert!(!text.contains("Morning Service"));
        assert!(!text.contains("Pastry Course"));
        assert!(!text.contains("Shopping"));
        assert!(!text.contains("Subtotal"));
    }

    #[test]
    fn exports_event_recipes_sheet_pdf_dedupes_orders_rounds_normalizes_and_localizes() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Farine")
            .expect("create Farine");
        let sugar = recipe_store
            .create_ingredient("Sucre")
            .expect("create Sucre");
        let butter = recipe_store
            .create_ingredient("Beurre")
            .expect("create Beurre");
        let garlic = recipe_store.create_ingredient("Ail").expect("create Ail");
        let salt = recipe_store.create_ingredient("Sel").expect("create Sel");

        let recipe_a = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Pâte levée".into(),
                description: None,
                recipe_yield: Some(40),
                prep_time_minutes: Some(20),
                cook_time_minutes: None,
                steps: vec!["Pétrir longuement.".into()],
                tags: vec![],
                ingredient_lines: vec![
                    numeric_ingredient_line(flour.id, "2", IngredientUnitKind::Mass, "kg"),
                    numeric_ingredient_line(sugar.id, "0.5", IngredientUnitKind::Mass, "kg"),
                    numeric_ingredient_line(butter.id, "10", IngredientUnitKind::Mass, "kg"),
                    numeric_ingredient_line(
                        garlic.id,
                        "1",
                        IngredientUnitKind::BuiltInCount,
                        "clove",
                    ),
                    numeric_ingredient_line(
                        garlic.id,
                        "3",
                        IngredientUnitKind::CustomCount,
                        "pinch",
                    ),
                    RecipeIngredientLineInput {
                        ingredient_id: salt.id,
                        quantity: None,
                        qualitative_amount: Some("au goût".into()),
                        unit: None,
                    },
                ],
            })
            .expect("save Recipe A");
        let recipe_b = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Garniture exclue".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec!["Ne pas inclure.".into()],
                tags: vec![],
                ingredient_lines: vec![numeric_ingredient_line(
                    salt.id,
                    "10",
                    IngredientUnitKind::Mass,
                    "g",
                )],
            })
            .expect("save Recipe B");
        let recipe_c = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Compote archivée".into(),
                description: None,
                recipe_yield: Some(10),
                prep_time_minutes: None,
                cook_time_minutes: Some(15),
                steps: vec!["Cuire à feu doux.".into()],
                tags: vec![],
                ingredient_lines: vec![numeric_ingredient_line(
                    sugar.id,
                    "1.5",
                    IngredientUnitKind::Volume,
                    "l",
                )],
            })
            .expect("save Recipe C");

        let event = event_store
            .save(EventInput {
                id: None,
                name: "Atelier d’automne".into(),
                guest_count: 40,
                meal_services: vec![
                    MealServiceInput {
                        id: None,
                        name: "Déjeuner".into(),
                        date_time: None,
                        guest_count: None,
                        position: 0,
                        courses: vec![
                            CourseInput {
                                id: None,
                                name: "Entrée".into(),
                                guest_count: None,
                                position: 0,
                                entries: vec![EventRecipeEntryInput {
                                    id: None,
                                    recipe_id: recipe_a.id,
                                    guest_count: None,
                                    position: 0,
                                }],
                            },
                            CourseInput {
                                id: None,
                                name: "Accompagnement".into(),
                                guest_count: None,
                                position: 1,
                                entries: vec![EventRecipeEntryInput {
                                    id: None,
                                    recipe_id: recipe_b.id,
                                    guest_count: None,
                                    position: 0,
                                }],
                            },
                        ],
                    },
                    MealServiceInput {
                        id: None,
                        name: "Goûter".into(),
                        date_time: None,
                        guest_count: None,
                        position: 1,
                        courses: vec![CourseInput {
                            id: None,
                            name: "Desserts".into(),
                            guest_count: None,
                            position: 0,
                            entries: vec![
                                EventRecipeEntryInput {
                                    id: None,
                                    recipe_id: recipe_a.id,
                                    guest_count: None,
                                    position: 0,
                                },
                                EventRecipeEntryInput {
                                    id: None,
                                    recipe_id: recipe_c.id,
                                    guest_count: None,
                                    position: 1,
                                },
                            ],
                        }],
                    },
                ],
            })
            .expect("save Event");

        recipe_store
            .archive_ingredient(flour.id)
            .expect("archive Farine");
        recipe_store
            .archive_recipe(recipe_c.id)
            .expect("archive Recipe C");

        let output_path = temporary_directory.path().join("handout-fr.pdf");
        let connection = recipe_store.connection().expect("open test database");
        // Pass IDs in reverse order to verify Event first-appearance order governs output.
        export_event_recipes_sheet_pdf_to_connection(
            &connection,
            event.id,
            &[recipe_c.id, recipe_a.id],
            6,
            "fr",
            output_path.to_string_lossy().as_ref(),
            ExportTemplate::KitchenSheet,
        )
        .expect("export French KitchenSheet Event recipes sheet PDF");

        let pdf = std::fs::read(output_path).expect("read PDF");
        let parsed = PdfDocument::parse(&pdf, &PdfParseOptions::default(), &mut Vec::new())
            .expect("parse exported PDF");
        assert_eq!(parsed.pages.len(), 1);
        let text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");

        assert!(text.contains("Atelier d’automne"));
        assert!(text.contains("6 couverts"));
        assert!(text.contains("Page 1 / 1"));
        assert!(text.contains("INGRÉDIENTS"));
        assert!(text.contains("PRÉPARATION"));
        assert_eq!(text.matches("Pâte levée").count(), 1);
        assert!(text.contains("Compote archivée"));
        assert!(!text.contains("Garniture exclue"));
        assert!(text.find("Pâte levée").unwrap() < text.find("Compote archivée").unwrap());
        assert!(text.contains("300 g"));
        assert!(text.contains("80 g"));
        assert!(text.contains("1,5 kg"));
        assert!(text.contains("0,5 gousse"));
        assert!(text.contains("0,5 pinch"));
        assert!(text.contains("au goût"));
        assert!(text.contains("900 ml"));
    }

    fn card_boxes_mm(page: &PdfPage) -> Vec<(f32, f32)> {
        page.ops
            .iter()
            .filter_map(|op| match op {
                Op::DrawRectangle { rectangle } => {
                    let x_mm = rectangle.x.0 / 2.834_645_7;
                    let w_mm = rectangle.width.0 / 2.834_645_7;
                    let h_mm = rectangle.height.0 / 2.834_645_7;
                    if w_mm > 50.0 && h_mm > 20.0 {
                        Some((x_mm, w_mm))
                    } else {
                        None
                    }
                }
                Op::DrawPolygon { polygon } => {
                    let points: Vec<(f32, f32)> = polygon
                        .rings
                        .iter()
                        .flat_map(|ring| ring.points.iter())
                        .map(|point| (point.p.x.0 / 2.834_645_7, point.p.y.0 / 2.834_645_7))
                        .collect();
                    if points.len() < 4 {
                        return None;
                    }
                    let min_x = points.iter().map(|(x, _)| *x).fold(f32::INFINITY, f32::min);
                    let max_x = points
                        .iter()
                        .map(|(x, _)| *x)
                        .fold(f32::NEG_INFINITY, f32::max);
                    let min_y = points.iter().map(|(_, y)| *y).fold(f32::INFINITY, f32::min);
                    let max_y = points
                        .iter()
                        .map(|(_, y)| *y)
                        .fold(f32::NEG_INFINITY, f32::max);
                    let w_mm = max_x - min_x;
                    let h_mm = max_y - min_y;
                    if w_mm > 50.0 && h_mm > 20.0 {
                        Some((min_x, w_mm))
                    } else {
                        None
                    }
                }
                _ => None,
            })
            .collect()
    }

    #[test]
    fn exports_event_recipes_sheet_pdf_adapts_layouts_across_recipe_counts() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let mut recipe_ids = Vec::new();
        for index in 1..=13 {
            let recipe = recipe_store
                .save(RecipeInput {
                    id: None,
                    title: format!("Dish {index:02}"),
                    description: None,
                    recipe_yield: Some(4),
                    prep_time_minutes: None,
                    cook_time_minutes: None,
                    steps: vec![format!("Cook dish {index:02}.")],
                    tags: vec![],
                    ingredient_lines: vec![numeric_ingredient_line(
                        flour.id,
                        "100",
                        IngredientUnitKind::Mass,
                        "g",
                    )],
                })
                .expect("save dish");
            recipe_ids.push(recipe.id);
        }

        let entries: Vec<EventRecipeEntryInput> = recipe_ids
            .iter()
            .enumerate()
            .map(|(position, recipe_id)| EventRecipeEntryInput {
                id: None,
                recipe_id: *recipe_id,
                guest_count: None,
                position,
            })
            .collect();

        let event = event_store
            .save(EventInput {
                id: None,
                name: "Big Tasting".into(),
                guest_count: 20,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Main Service".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Tasting".into(),
                        guest_count: None,
                        position: 0,
                        entries,
                    }],
                }],
            })
            .expect("save Event");

        let connection = recipe_store.connection().expect("open test database");

        // (recipe count, expected page count)
        for (recipe_count, expected_pages) in
            [(1, 1), (2, 1), (3, 1), (4, 1), (5, 1), (6, 1), (7, 2), (12, 2), (13, 3)]
        {
            let output_path = temporary_directory
                .path()
                .join(format!("sheet-{recipe_count}.pdf"));
            export_event_recipes_sheet_pdf_to_connection(
                &connection,
                event.id,
                &recipe_ids[..recipe_count],
                6,
                "en",
                output_path.to_string_lossy().as_ref(),
                ExportTemplate::Cookbook,
            )
            .expect("export sheet");
            let parsed = PdfDocument::parse(
                &std::fs::read(output_path).expect("read sheet"),
                &PdfParseOptions::default(),
                &mut Vec::new(),
            )
            .expect("parse sheet");
            assert_eq!(
                parsed.pages.len(),
                expected_pages,
                "{recipe_count} recipes"
            );

            let page_texts = parsed.extract_text();
            for (page_index, page_text) in page_texts.iter().enumerate() {
                assert!(
                    page_text.join("\n").contains(&format!(
                        "Page {} / {}",
                        page_index + 1,
                        expected_pages
                    )),
                    "{recipe_count} recipes"
                );
            }
            let all_text = page_texts.concat().join("\n");
            let mut previous_position = 0;
            for index in 1..=recipe_count {
                let needle = format!("Dish {index:02}");
                let position = all_text.find(&needle).expect("recipe title");
                assert!(position >= previous_position, "{needle} out of order");
                previous_position = position;
            }

            let boxes = card_boxes_mm(&parsed.pages[0]);
            let full_width = |boxes: &[(f32, f32)]| {
                boxes.iter().all(|(x, width)| *x < 20.0 && *width > 150.0)
            };
            let col1_count = |boxes: &[(f32, f32)]| {
                boxes.iter().filter(|(x, _)| *x < 50.0).count()
            };
            let col2_count = |boxes: &[(f32, f32)]| {
                boxes.iter().filter(|(x, _)| *x > 100.0).count()
            };
            match recipe_count {
                1 | 2 | 3 => {
                    assert_eq!(boxes.len(), recipe_count);
                    assert!(full_width(&boxes), "{recipe_count} recipes stack full width");
                }
                4 => {
                    assert_eq!(boxes.len(), 4);
                    assert_eq!(col1_count(&boxes), 2);
                    assert_eq!(col2_count(&boxes), 2);
                }
                5 => {
                    assert_eq!(boxes.len(), 5);
                    assert_eq!(col1_count(&boxes), 2);
                    assert_eq!(col2_count(&boxes), 3);
                }
                6 => {
                    assert_eq!(boxes.len(), 6);
                    assert_eq!(col1_count(&boxes), 3);
                    assert_eq!(col2_count(&boxes), 3);
                }
                7 => {
                    assert_eq!(boxes.len(), 6);
                    let second_page_boxes = card_boxes_mm(&parsed.pages[1]);
                    assert_eq!(second_page_boxes.len(), 1);
                    assert!(full_width(&second_page_boxes));
                }
                12 => {
                    assert_eq!(boxes.len(), 6);
                    assert_eq!(card_boxes_mm(&parsed.pages[1]).len(), 6);
                }
                13 => {
                    assert_eq!(boxes.len(), 6);
                    assert_eq!(card_boxes_mm(&parsed.pages[1]).len(), 6);
                    let last_page_boxes = card_boxes_mm(&parsed.pages[2]);
                    assert_eq!(last_page_boxes.len(), 1);
                    assert!(full_width(&last_page_boxes));
                }
                _ => unreachable!(),
            }
        }
    }

    #[test]
    fn exports_event_recipes_sheet_pdf_handles_overflow_expansion_and_errors() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let mut ingredients = Vec::new();
        for index in 1..=12 {
            ingredients.push(
                recipe_store
                    .create_ingredient(&format!("Ingredient {index:02}"))
                    .expect("create ingredient"),
            );
        }

        let long_recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Elaborate Terrine".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: Some(45),
                cook_time_minutes: Some(90),
                steps: (1..=14)
                    .map(|step| format!("Perform detailed preparation step {step:02} carefully until smooth and glossy."))
                    .collect(),
                tags: vec![],
                ingredient_lines: ingredients
                    .iter()
                    .map(|ingredient| {
                        numeric_ingredient_line(ingredient.id, "50", IngredientUnitKind::Mass, "g")
                    })
                    .collect(),
            })
            .expect("save long recipe");

        let mut short_ids = Vec::new();
        for index in 1..=3 {
            let recipe = recipe_store
                .save(RecipeInput {
                    id: None,
                    title: format!("Quick Side {index}"),
                    description: None,
                    recipe_yield: Some(4),
                    prep_time_minutes: None,
                    cook_time_minutes: None,
                    steps: vec![format!("Serve Quick Side {index}.")],
                    tags: vec![],
                    ingredient_lines: vec![numeric_ingredient_line(
                        ingredients[0].id,
                        "100",
                        IngredientUnitKind::Mass,
                        "g",
                    )],
                })
                .expect("save quick side");
            short_ids.push(recipe.id);
        }

        let mega_recipe = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Impossible Feast".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: (1..=95)
                    .map(|step| format!("Endless instruction number {step:02} with plenty of extra culinary detail so it cannot fit on one page."))
                    .collect(),
                tags: vec![],
                ingredient_lines: vec![numeric_ingredient_line(
                    ingredients[0].id,
                    "200",
                    IngredientUnitKind::Mass,
                    "g",
                )],
            })
            .expect("save mega recipe");

        let mut all_entries = vec![EventRecipeEntryInput {
            id: None,
            recipe_id: long_recipe.id,
            guest_count: None,
            position: 0,
        }];
        for (offset, id) in short_ids.iter().enumerate() {
            all_entries.push(EventRecipeEntryInput {
                id: None,
                recipe_id: *id,
                guest_count: None,
                position: offset + 1,
            });
        }
        all_entries.push(EventRecipeEntryInput {
            id: None,
            recipe_id: mega_recipe.id,
            guest_count: None,
            position: short_ids.len() + 1,
        });

        let event = event_store
            .save(EventInput {
                id: None,
                name: "Masterclass".into(),
                guest_count: 16,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Session".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Menu".into(),
                        guest_count: None,
                        position: 0,
                        entries: all_entries,
                    }],
                }],
            })
            .expect("save Event");

        let connection = recipe_store.connection().expect("open test database");

        // Long recipe expands cleanly and preserves all 14 steps + all 4 selected recipes.
        let mut expanded_ids = vec![long_recipe.id];
        expanded_ids.extend_from_slice(&short_ids);
        let out_expanded = temporary_directory.path().join("expanded.pdf");
        export_event_recipes_sheet_pdf_to_connection(
            &connection,
            event.id,
            &expanded_ids,
            6,
            "en",
            out_expanded.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .expect("export sheet with long recipe");
        let parsed = PdfDocument::parse(
            &std::fs::read(out_expanded).expect("read expanded"),
            &PdfParseOptions::default(),
            &mut Vec::new(),
        )
        .expect("parse expanded");
        let full_text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");
        assert!(full_text.contains("Elaborate Terrine"));
        assert!(full_text.contains("step 14"));
        for index in 1..=3 {
            assert!(full_text.contains(&format!("Quick Side {index}")));
        }

        // Mega recipe fails with an error naming the recipe.
        let out_mega = temporary_directory.path().join("mega.pdf");
        let mega_error = export_event_recipes_sheet_pdf_to_connection(
            &connection,
            event.id,
            &[mega_recipe.id],
            6,
            "en",
            out_mega.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .expect_err("reject mega recipe");
        assert!(mega_error.contains("Impossible Feast"));

        // Invalid inputs fail cleanly.
        assert!(export_event_recipes_sheet_pdf_to_connection(
            &connection,
            event.id,
            &[long_recipe.id],
            0,
            "en",
            out_mega.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .is_err());
        assert!(export_event_recipes_sheet_pdf_to_connection(
            &connection,
            event.id,
            &[],
            6,
            "en",
            out_mega.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .is_err());
        assert!(export_event_recipes_sheet_pdf_to_connection(
            &connection,
            event.id,
            &[999_999],
            6,
            "en",
            out_mega.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .is_err());
    }

    #[test]
    fn exports_event_recipes_sheet_pdf_shares_spare_column_space_before_shrinking() {
        let temporary_directory = tempfile::tempdir().expect("create temporary directory");
        let database_path = temporary_directory.path().join("settings.sqlite");
        let recipe_store = RecipeStore::new(&database_path);
        let event_store = EventStore::new(&database_path);
        recipe_store.initialize().expect("initialize recipes");
        event_store.initialize().expect("initialize events");

        let flour = recipe_store
            .create_ingredient("Flour")
            .expect("create Flour");
        let garnish = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Tiny Garnish".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: vec!["Sprinkle it.".into()],
                tags: vec![],
                ingredient_lines: vec![numeric_ingredient_line(
                    flour.id,
                    "10",
                    IngredientUnitKind::Mass,
                    "g",
                )],
            })
            .expect("save garnish");
        let torte = recipe_store
            .save(RecipeInput {
                id: None,
                title: "Towering Torte".into(),
                description: None,
                recipe_yield: Some(4),
                prep_time_minutes: None,
                cook_time_minutes: None,
                steps: (1..=18)
                    .map(|step| format!("Perform detailed preparation step {step:02} carefully until smooth and glossy."))
                    .collect(),
                tags: vec![],
                ingredient_lines: (1..=16)
                    .map(|position| numeric_ingredient_line(
                        flour.id,
                        &format!("{}", 40 + position),
                        IngredientUnitKind::Mass,
                        "g",
                    ))
                    .collect(),
            })
            .expect("save torte");

        let event = event_store
            .save(EventInput {
                id: None,
                name: "Pastry Class".into(),
                guest_count: 12,
                meal_services: vec![MealServiceInput {
                    id: None,
                    name: "Session".into(),
                    date_time: None,
                    guest_count: None,
                    position: 0,
                    courses: vec![CourseInput {
                        id: None,
                        name: "Menu".into(),
                        guest_count: None,
                        position: 0,
                        entries: vec![
                            EventRecipeEntryInput {
                                id: None,
                                recipe_id: garnish.id,
                                guest_count: None,
                                position: 0,
                            },
                            EventRecipeEntryInput {
                                id: None,
                                recipe_id: torte.id,
                                guest_count: None,
                                position: 1,
                            },
                        ],
                    }],
                }],
            })
            .expect("save Event");

        let output_path = temporary_directory.path().join("shared-space.pdf");
        let connection = recipe_store.connection().expect("open test database");
        export_event_recipes_sheet_pdf_to_connection(
            &connection,
            event.id,
            &[garnish.id, torte.id],
            6,
            "en",
            output_path.to_string_lossy().as_ref(),
            ExportTemplate::Cookbook,
        )
        .expect("export shared-space sheet");

        let pdf = std::fs::read(output_path).expect("read PDF");
        let parsed = PdfDocument::parse(&pdf, &PdfParseOptions::default(), &mut Vec::new())
            .expect("parse exported PDF");
        // The short garnish leaves enough room for the whole torte in the same
        // column; equal-slot allocation would have pushed the torte to page 2.
        assert_eq!(parsed.pages.len(), 1);
        let text = parsed
            .extract_text()
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n");
        assert!(text.contains("Tiny Garnish"));
        assert!(text.contains("Towering Torte"));
        assert!(text.contains("step 18"));
    }
}
