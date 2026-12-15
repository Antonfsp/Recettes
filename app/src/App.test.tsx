// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import App from './App'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: vi.fn(async () => '/tmp/recipe.pdf'),
  open: vi.fn(async () => null),
}))

type Settings = {
  languagePreference: string
  themePreference: string
  exportTemplate: string
}

type IngredientDefaultAmountInput = {
  kind: 'unit' | 'qualitativePreset'
  unit: IngredientUnit | null
  qualitativePresetId: number | null
}

type IngredientDefaultAmount = IngredientDefaultAmountInput & {
  qualitativeAmount: string | null
  isArchived: boolean
}

type Ingredient = {
  id: number
  name: string
  isArchived: boolean
  defaultAmount: IngredientDefaultAmount | null
}

type Unit = {
  id: number
  origin: 'builtInCount' | 'customCount'
  label: string
  isArchived: boolean
}

type IngredientUnit = {
  kind: string
  value: string
}

type RecipeIngredientLine = {
  position: number
  ingredient: Ingredient
  quantity: string | null
  qualitativeAmount: string | null
  unit: IngredientUnit | null
}

type RecipeIngredientLineInput = {
  ingredientId: number
  quantity: string | null
  qualitativeAmount: string | null
  unit: IngredientUnit | null
}

type RecipeInput = Omit<Recipe, 'id' | 'ingredientLineCount' | 'isComplete' | 'ingredientLines'> & {
  id: number | null
  ingredientLines: RecipeIngredientLineInput[]
}

type Recipe = {
  id: number
  title: string
  description: string | null
  yield: number | null
  prepTimeMinutes: number | null
  cookTimeMinutes: number | null
  steps: string[]
  tags: string[]
  ingredientLines: RecipeIngredientLine[]
  ingredientLineCount: number
  isComplete: boolean
}

let databaseDirectory: string
let database: DatabaseSync

function installTemporarySettingsDatabase() {
  databaseDirectory = mkdtempSync(join(tmpdir(), 'recettes-app-test-'))
  database = new DatabaseSync(join(databaseDirectory, 'settings.sqlite'))
  database.exec(`
    CREATE TABLE settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      language_preference TEXT NOT NULL DEFAULT 'system',
      theme_preference TEXT NOT NULL DEFAULT 'system',
      export_template TEXT NOT NULL DEFAULT 'cookbook'
    );
    INSERT INTO settings (id) VALUES (1);
    CREATE TABLE recipes (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      recipe_yield INTEGER,
      prep_time_minutes INTEGER,
      cook_time_minutes INTEGER,
      archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE recipe_steps (
      recipe_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      text TEXT NOT NULL,
      PRIMARY KEY (recipe_id, position)
    );
    CREATE TABLE recipe_tags (
      recipe_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      text TEXT NOT NULL,
      PRIMARY KEY (recipe_id, position)
    );
    CREATE TABLE ingredients (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0,
      default_unit_kind TEXT,
      default_unit_value TEXT,
      default_qualitative_preset_id INTEGER
    );
    CREATE TABLE units (
      id INTEGER PRIMARY KEY,
      identity_key TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      is_builtin INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE qualitative_amount_presets (
      id INTEGER PRIMARY KEY,
      label TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO units (identity_key, label, is_builtin)
      VALUES
        ('builtin:piece', 'piece', 1),
        ('builtin:clove', 'clove', 1),
        ('builtin:can', 'can', 1),
        ('builtin:bunch', 'bunch', 1),
        ('builtin:slice', 'slice', 1),
        ('builtin:leaf', 'leaf', 1),
        ('builtin:sprig', 'sprig', 1);
    CREATE TABLE recipe_ingredient_lines (
      recipe_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      ingredient_id INTEGER NOT NULL,
      quantity TEXT,
      qualitative_amount TEXT,
      unit_kind TEXT,
      unit_value TEXT,
      PRIMARY KEY (recipe_id, position)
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
  `)
}

function scaleQuantityForDisplay(quantity: string, recipeYield: number, guestCount: number): string {
  const [integer, fraction = ''] = quantity.split('.')
  let numerator = BigInt(integer)
  let denominator = 1n
  for (const digit of fraction) {
    numerator = numerator * 10n + BigInt(digit)
    denominator *= 10n
  }
  numerator *= BigInt(guestCount)
  denominator *= BigInt(recipeYield)
  const rounded = (2n * numerator * 100n + denominator) / (2n * denominator)
  const whole = rounded / 100n
  const remainder = rounded % 100n
  if (remainder === 0n) return whole.toString()
  if (remainder % 10n === 0n) return `${whole}.${remainder / 10n}`
  return `${whole}.${remainder.toString().padStart(2, '0')}`
}

function loadEventEntries(courseId: number, courseGuestCount: number) {
  const entries = database.prepare(
    `SELECT e.id, e.recipe_id AS recipeId, e.guest_count AS guestCount, e.position,
            r.title AS recipeTitle, r.recipe_yield AS recipeYield
     FROM event_recipe_entries e
     JOIN recipes r ON r.id = e.recipe_id
     WHERE e.course_id = ? ORDER BY e.position`,
  ).all(courseId) as Array<{
    id: number
    recipeId: number
    guestCount: number | null
    position: number
    recipeTitle: string
    recipeYield: number | null
  }>
  return entries.map((entry) => {
    const effectiveGuestCount = entry.guestCount ?? courseGuestCount
    const recipeYield = entry.recipeYield
    if (recipeYield === null || recipeYield <= 0) {
      throw new Error('Linked Recipe is incomplete.')
    }
    const ingredientLines = database.prepare(
      `SELECT l.position, i.id, i.name, i.archived AS isArchived, l.quantity,
              l.qualitative_amount AS qualitativeAmount,
              l.unit_kind AS unitKind, l.unit_value AS unitValue
       FROM recipe_ingredient_lines l
       JOIN ingredients i ON i.id = l.ingredient_id
       WHERE l.recipe_id = ? ORDER BY l.position`,
    ).all(entry.recipeId) as Array<{
      position: number
      id: number
      name: string
      isArchived: number
      quantity: string | null
      qualitativeAmount: string | null
      unitKind: string | null
      unitValue: string | null
    }>
    return {
      id: entry.id,
      recipeId: entry.recipeId,
      recipeTitle: entry.recipeTitle,
      guestCount: entry.guestCount,
      effectiveGuestCount,
      position: entry.position,
      ingredientLines: ingredientLines.map((line) => ({
        position: line.position,
        ingredient: { id: line.id, name: line.name, isArchived: line.isArchived === 1, defaultAmount: null },
        displayQuantity: line.quantity === null
          ? null
          : scaleQuantityForDisplay(line.quantity, recipeYield, effectiveGuestCount),
        qualitativeAmount: line.qualitativeAmount,
        unit: line.unitKind && line.unitValue
          ? {
              kind: line.unitKind === 'built_in_count'
                ? 'builtInCount'
                : line.unitKind === 'custom_count'
                  ? 'customCount'
                  : line.unitKind,
              value: line.unitValue,
            }
          : null,
      })),
    }
  })
}

function loadRecipe(id: number): Recipe {
  const row = database.prepare(
    `SELECT id, title, description, recipe_yield AS recipeYield,
            prep_time_minutes AS prepTimeMinutes, cook_time_minutes AS cookTimeMinutes
     FROM recipes WHERE id = ?`,
  ).get(id)
  if (!row) throw new Error(`Missing recipe ${id}`)
  const recipeId = Number(row.id)
  const title = String(row.title)
  const description = row.description === null ? null : String(row.description)
  const recipeYield = row.recipeYield === null ? null : Number(row.recipeYield)
  const prepTimeMinutes = row.prepTimeMinutes === null ? null : Number(row.prepTimeMinutes)
  const cookTimeMinutes = row.cookTimeMinutes === null ? null : Number(row.cookTimeMinutes)

  const steps = database.prepare(
    'SELECT text FROM recipe_steps WHERE recipe_id = ? ORDER BY position',
  ).all(id) as { text: string }[]
  const tags = database.prepare(
    'SELECT text FROM recipe_tags WHERE recipe_id = ? ORDER BY position',
  ).all(id) as { text: string }[]
  const ingredientLines = database.prepare(
    `SELECT l.position, i.id, i.name, i.archived AS isArchived, l.quantity,
            l.qualitative_amount AS qualitativeAmount,
            l.unit_kind AS unitKind, l.unit_value AS unitValue
     FROM recipe_ingredient_lines l
     JOIN ingredients i ON i.id = l.ingredient_id
     WHERE l.recipe_id = ? ORDER BY l.position`,
  ).all(id) as Array<{
    position: number
    id: number
    name: string
    isArchived: number
    quantity: string | null
    qualitativeAmount: string | null
    unitKind: string | null
    unitValue: string | null
  }>

  const lines = ingredientLines.map((line) => ({
    position: line.position,
    ingredient: { id: line.id, name: line.name, isArchived: line.isArchived === 1, defaultAmount: null },
    quantity: line.quantity,
    qualitativeAmount: line.qualitativeAmount,
    unit: line.unitKind && line.unitValue
      ? {
          kind: line.unitKind === 'built_in_count'
            ? 'builtInCount'
            : line.unitKind === 'custom_count'
              ? 'customCount'
              : line.unitKind,
          value: line.unitValue,
        }
      : null,
  }))
  return {
    id: recipeId,
    title,
    description,
    yield: recipeYield,
    prepTimeMinutes,
    cookTimeMinutes,
    steps: steps.map(({ text }) => text),
    tags: tags.map(({ text }) => text),
    ingredientLines: lines,
    ingredientLineCount: lines.length,
    isComplete: recipeYield !== null && recipeYield > 0,
  }
}

function loadEvent(id: number) {
  const event = database.prepare(
    'SELECT id, name, guest_count AS guestCount FROM events WHERE id = ?',
  ).get(id) as { id: number; name: string; guestCount: number }
  if (!event) throw new Error(`Missing Event ${id}`)
  const mealServices = database.prepare(
    `SELECT id, name, date_time AS dateTime, guest_count AS guestCount, position
     FROM meal_services WHERE event_id = ? ORDER BY position`,
  ).all(id) as Array<{
    id: number
    name: string
    dateTime: string | null
    guestCount: number | null
    position: number
  }>
  const services = mealServices.map((service) => {
    const effectiveGuestCount = service.guestCount ?? event.guestCount
    return {
      ...service,
      effectiveGuestCount,
      courses: database.prepare(
        `SELECT id, name, guest_count AS guestCount, position
         FROM courses WHERE meal_service_id = ? ORDER BY position`,
      ).all(service.id).map((course: any) => {
        const courseGuestCount = course.guestCount ?? effectiveGuestCount
        return {
          ...course,
          effectiveGuestCount: courseGuestCount,
          entries: loadEventEntries(course.id, courseGuestCount),
        }
      }),
    }
  })
  const dated = services.map((service) => service.dateTime).filter(Boolean) as string[]
  const aggregateEntries = (selectedServices: typeof services) => {
    const numeric = new Map<string, {
      position: number
      ingredient: Ingredient
      displayQuantity: string
      unit: IngredientUnit
    }>()
    const qualitative: Array<{
      position: number
      ingredient: Ingredient
      displayQuantity: null
      qualitativeAmount: string
      unit: null
    }> = []
    for (const service of selectedServices) {
      for (const course of service.courses) {
        for (const entry of course.entries) {
          for (const line of entry.ingredientLines) {
            if (line.qualitativeAmount) {
              qualitative.push({
                position: qualitative.length,
                ingredient: line.ingredient,
                displayQuantity: null,
                qualitativeAmount: line.qualitativeAmount,
                unit: null,
              })
            } else if (line.displayQuantity && line.unit) {
              let gramsOrMl = Number(line.displayQuantity)
              if (line.unit.kind === 'mass' && line.unit.value === 'kg') gramsOrMl *= 1000
              if (line.unit.kind === 'volume' && line.unit.value === 'l') gramsOrMl *= 1000
              const key = line.unit.kind === 'mass'
                ? `mass:${line.ingredient.id}`
                : line.unit.kind === 'volume'
                  ? `volume:${line.ingredient.id}`
                  : `count:${line.unit.kind}:${line.unit.value}:${line.ingredient.id}`
              const existing = numeric.get(key)
              const existingValue = existing
                ? Number(existing.displayQuantity) * (existing.unit.kind === 'mass' && existing.unit.value === 'kg' ? 1000 : 1)
                : 0
              const total = existingValue + gramsOrMl
              if (line.unit.kind === 'mass') {
                numeric.set(key, {
                  position: numeric.size,
                  ingredient: line.ingredient,
                  displayQuantity: total >= 1000 ? String(total / 1000) : String(total),
                  unit: { kind: 'mass', value: total >= 1000 ? 'kg' : 'g' },
                })
              } else if (line.unit.kind === 'volume') {
                numeric.set(key, {
                  position: numeric.size,
                  ingredient: line.ingredient,
                  displayQuantity: total >= 1000 ? String(total / 1000) : String(total),
                  unit: { kind: 'volume', value: total >= 1000 ? 'l' : 'ml' },
                })
              } else {
                numeric.set(key, {
                  position: numeric.size,
                  ingredient: line.ingredient,
                  displayQuantity: String(existingValue + gramsOrMl),
                  unit: line.unit,
                })
              }
            }
          }
        }
      }
    }
    return {
      numericLines: [...numeric.values()].map((line) => ({
        ...line,
        qualitativeAmount: null,
      })),
      qualitativeLines: qualitative,
    }
  }
  const shoppingMealServices = services.map((service) => {
    const total = aggregateEntries([service])
    return {
      id: service.id,
      name: service.name,
      numericLines: total.numericLines,
      qualitativeLines: total.qualitativeLines,
    }
  })
  const eventTotal = aggregateEntries(services)
  return {
    id: event.id,
    name: event.name,
    guestCount: event.guestCount,
    dateRange: dated.length ? { start: dated.sort()[0], end: dated.sort().at(-1)! } : null,
    mealServices: services,
    shoppingList: { mealServices: shoppingMealServices, eventTotal },
  }
}

function loadIngredient(id: number): Ingredient {
  const row = database.prepare(
    `SELECT id, name, archived,
            default_unit_kind AS unitKind,
            default_unit_value AS unitValue,
            default_qualitative_preset_id AS presetId
     FROM ingredients WHERE id = ?`,
  ).get(id) as {
    id: number
    name: string
    archived: number
    unitKind: string | null
    unitValue: string | null
    presetId: number | null
  }
  if (!row) throw new Error(`Missing Ingredient ${id}`)
  let defaultAmount: IngredientDefaultAmount | null = null
  if (row.unitKind !== null && row.unitValue !== null) {
    const catalogUnit = row.unitKind === 'mass' || row.unitKind === 'volume'
      ? undefined
      : database.prepare(
          'SELECT archived FROM units WHERE is_builtin = ? AND lower(trim(label)) = lower(trim(?))',
        ).get(row.unitKind === 'builtInCount' ? 1 : 0, row.unitValue) as { archived: number } | undefined
    defaultAmount = {
      kind: 'unit',
      unit: {
        kind: row.unitKind as IngredientUnit['kind'],
        value: row.unitValue,
      },
      qualitativePresetId: null,
      qualitativeAmount: null,
      isArchived: catalogUnit?.archived === 1,
    }
  } else if (row.presetId !== null) {
    const preset = database.prepare(
      'SELECT id, label, archived FROM qualitative_amount_presets WHERE id = ?',
    ).get(row.presetId) as { id: number; label: string; archived: number }
    defaultAmount = {
      kind: 'qualitativePreset',
      unit: null,
      qualitativePresetId: preset.id,
      qualitativeAmount: preset.label,
      isArchived: preset.archived === 1,
    }
  }
  return {
    id: row.id,
    name: row.name,
    isArchived: row.archived === 1,
    defaultAmount,
  }
}

function loadUnit(row: {
  id: number
  isBuiltin: number
  label: string
  archived: number
}): Unit {
  return {
    id: row.id,
    origin: row.isBuiltin === 1 ? 'builtInCount' : 'customCount',
    label: row.label,
    isArchived: row.archived === 1,
  }
}

function unitReferenceCount(unit: Unit): number {
  const unitKind = unit.origin === 'builtInCount' ? 'built_in_count' : 'custom_count'
  const lineReferences = database.prepare(
    `SELECT COUNT(*) AS count FROM recipe_ingredient_lines
     WHERE lower(replace(unit_kind, '_', '')) = lower(replace(?, '_', ''))
       AND lower(trim(unit_value)) = lower(trim(?))`,
  ).get(unitKind, unit.label) as { count: number }
  const defaultReferences = database.prepare(
    `SELECT COUNT(*) AS count FROM ingredients
     WHERE lower(replace(default_unit_kind, '_', '')) = lower(replace(?, '_', ''))
       AND lower(trim(default_unit_value)) = lower(trim(?))`,
  ).get(unitKind, unit.label) as { count: number }
  return lineReferences.count + defaultReferences.count
}

function presetReferenceCount(presetId: number): number {
  return (database.prepare(
    'SELECT COUNT(*) AS count FROM ingredients WHERE default_qualitative_preset_id = ?',
  ).get(presetId) as { count: number }).count
}

function installTauriSettingsBridge() {
  vi.mocked(invoke).mockImplementation((async (command: string, args?: unknown) => {
    if (command === 'load_settings') {
      return database.prepare(
        'SELECT language_preference AS languagePreference, theme_preference AS themePreference, export_template AS exportTemplate FROM settings WHERE id = 1',
      ).get()
    }

    if (command === 'save_settings') {
      const settings = args as Settings
      database.prepare(
        'UPDATE settings SET language_preference = ?, theme_preference = ?, export_template = ? WHERE id = 1',
      ).run(settings.languagePreference, settings.themePreference, settings.exportTemplate)
      return undefined
    }

    if (command === 'save_library_backup' || command === 'restore_library_backup') {
      return undefined
    }

    if (command === 'list_recipes') {
      const recipes = database.prepare('SELECT id FROM recipes WHERE archived = 0').all() as { id: number }[]
      const allRecipes = recipes.map(({ id }) => loadRecipe(id))
      const { query } = (args ?? {}) as { query: string | null }
      if (!query?.trim()) return allRecipes
      const terms = query.toLowerCase().trim().split(/\s+/)
      const rank = (recipe: Recipe) => {
        const containsTerm = (value: string) => terms.some((term) => value.toLowerCase().includes(term))
        if (containsTerm(recipe.title)) return 0
        if (recipe.ingredientLines.some((line) => containsTerm(line.ingredient.name))) return 1
        if (recipe.tags.some(containsTerm)) return 2
        return null
      }
      return allRecipes
        .map((recipe) => ({ recipe, rank: rank(recipe) }))
        .filter((result) => result.rank !== null)
        .sort((left, right) =>
          left.rank! - right.rank! || left.recipe.title.localeCompare(right.recipe.title),
        )
        .map(({ recipe }) => recipe)
    }

    if (command === 'list_archived_recipes') {
      const { query } = (args ?? {}) as { query: string | null }
      const recipes = database.prepare('SELECT id FROM recipes WHERE archived = 1').all() as { id: number }[]
      return recipes.map(({ id }) => {
        const referenceRow = database.prepare(
          'SELECT COUNT(*) AS count FROM event_recipe_entries WHERE recipe_id = ?',
        ).get(id) as { count: number }
        return {
          recipe: loadRecipe(id),
          referenceCount: referenceRow.count,
        }
      }).filter(({ recipe }) => !query?.trim() || recipe.title.toLowerCase().includes(query.toLowerCase()))
    }

    if (command === 'archive_recipe' || command === 'restore_recipe') {
      const { id } = args as { id: number }
      database.prepare('UPDATE recipes SET archived = ? WHERE id = ?')
        .run(command === 'archive_recipe' ? 1 : 0, id)
      return loadRecipe(id)
    }

    if (command === 'delete_archived_recipe') {
      const { id } = args as { id: number }
      const recipe = database.prepare('SELECT archived FROM recipes WHERE id = ?').get(id) as { archived: number }
      const references = database.prepare(
        'SELECT COUNT(*) AS count FROM event_recipe_entries WHERE recipe_id = ?',
      ).get(id) as { count: number }
      if (!recipe || recipe.archived !== 1 || references.count > 0) {
        throw new Error('Recipe cannot be permanently deleted.')
      }
      database.prepare('DELETE FROM recipes WHERE id = ?').run(id)
      return undefined
    }

    if (command === 'save_recipe') {
      const { recipe } = args as { recipe: RecipeInput }
      if (recipe.yield === null || recipe.yield <= 0) {
        throw new Error('Recipe yield is required and must be a positive whole number.')
      }
      let id = recipe.id
      if (id === null) {
        const result = database.prepare(
          `INSERT INTO recipes (title, description, recipe_yield, prep_time_minutes, cook_time_minutes)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(recipe.title, recipe.description, recipe.yield, recipe.prepTimeMinutes, recipe.cookTimeMinutes)
        id = Number(result.lastInsertRowid)
      } else {
        database.prepare(
          `UPDATE recipes
           SET title = ?, description = ?, recipe_yield = ?, prep_time_minutes = ?, cook_time_minutes = ?
           WHERE id = ?`,
        ).run(recipe.title, recipe.description, recipe.yield, recipe.prepTimeMinutes, recipe.cookTimeMinutes, id)
        database.prepare('DELETE FROM recipe_steps WHERE recipe_id = ?').run(id)
        database.prepare('DELETE FROM recipe_tags WHERE recipe_id = ?').run(id)
        database.prepare('DELETE FROM recipe_ingredient_lines WHERE recipe_id = ?').run(id)
      }

      const insertStep = database.prepare(
        'INSERT INTO recipe_steps (recipe_id, position, text) VALUES (?, ?, ?)',
      )
      recipe.steps.forEach((text, position) => insertStep.run(id, position, text))
      const insertTag = database.prepare(
        'INSERT INTO recipe_tags (recipe_id, position, text) VALUES (?, ?, ?)',
      )
      recipe.tags.forEach((text, position) => insertTag.run(id, position, text))
      const insertLine = database.prepare(
        `INSERT INTO recipe_ingredient_lines
         (recipe_id, position, ingredient_id, quantity, qualitative_amount, unit_kind, unit_value)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      recipe.ingredientLines.forEach((line, position) => insertLine.run(
        id,
        position,
        line.ingredientId,
        line.quantity,
        line.qualitativeAmount,
        line.unit?.kind ?? null,
        line.unit?.value ?? null,
      ))
      return loadRecipe(id)
    }

    if (command === 'list_ingredients') {
      return (database.prepare(
        'SELECT id FROM ingredients WHERE archived = 0 ORDER BY name COLLATE NOCASE',
      ).all() as { id: number }[]).map(({ id }) => loadIngredient(id))
    }

    if (command === 'list_archived_ingredients') {
      return (database.prepare(
        'SELECT id FROM ingredients WHERE archived = 1 ORDER BY name COLLATE NOCASE',
      ).all() as { id: number }[]).map(({ id }) => ({
        ingredient: loadIngredient(id),
        referenceCount: (database.prepare(
          'SELECT COUNT(*) AS count FROM recipe_ingredient_lines WHERE ingredient_id = ?',
        ).get(id) as { count: number }).count,
      }))
    }

    if (command === 'list_units') {
      const builtInOrder = ['piece', 'clove', 'can', 'bunch', 'slice', 'leaf', 'sprig']
      const units = (database.prepare(
        'SELECT id, is_builtin AS isBuiltin, label, archived FROM units WHERE archived = 0',
      ).all() as Array<{ id: number; isBuiltin: number; label: string; archived: number }>)
        .map(loadUnit)
      return units.sort((left, right) => {
        if (left.origin !== right.origin) return left.origin === 'builtInCount' ? -1 : 1
        if (left.origin === 'builtInCount') {
          return builtInOrder.indexOf(left.label) - builtInOrder.indexOf(right.label)
        }
        return left.label.localeCompare(right.label)
      })
    }

    if (command === 'list_archived_units') {
      return (database.prepare(
        'SELECT id, is_builtin AS isBuiltin, label, archived FROM units WHERE archived = 1',
      ).all() as Array<{ id: number; isBuiltin: number; label: string; archived: number }>)
        .map((row) => {
          const unit = loadUnit(row)
          return { unit, referenceCount: unitReferenceCount(unit) }
        })
    }

    if (command === 'create_unit') {
      const { label } = args as { label: string }
      const trimmed = label.trim()
      const result = database.prepare(
        'INSERT INTO units (identity_key, label, is_builtin) VALUES (?, ?, 0)',
      ).run(`custom:${trimmed.toLowerCase()}`, trimmed)
      return loadUnit(
        database.prepare(
          'SELECT id, is_builtin AS isBuiltin, label, archived FROM units WHERE id = ?',
        ).get(Number(result.lastInsertRowid)) as {
          id: number; isBuiltin: number; label: string; archived: number
        },
      )
    }

    if (command === 'rename_unit') {
      const { id, label } = args as { id: number; label: string }
      const current = database.prepare(
        'SELECT id, is_builtin AS isBuiltin, label, archived FROM units WHERE id = ?',
      ).get(id) as { id: number; isBuiltin: number; label: string; archived: number }
      if (current.isBuiltin === 1) {
        throw new Error('Built-in units cannot be renamed.')
      }
      database.prepare(
        'UPDATE units SET label = ?, identity_key = ? WHERE id = ?',
      ).run(label.trim(), `custom:${label.trim().toLowerCase()}`, id)
      database.prepare(
        `UPDATE recipe_ingredient_lines SET unit_value = ?
         WHERE unit_kind = 'custom_count' AND lower(trim(unit_value)) = lower(trim(?))`,
      ).run(label.trim(), current.label)
      return loadUnit(
        database.prepare(
          'SELECT id, is_builtin AS isBuiltin, label, archived FROM units WHERE id = ?',
        ).get(id) as { id: number; isBuiltin: number; label: string; archived: number },
      )
    }

    if (command === 'archive_unit' || command === 'restore_unit') {
      const { id } = args as { id: number }
      database.prepare('UPDATE units SET archived = ? WHERE id = ?')
        .run(command === 'archive_unit' ? 1 : 0, id)
      return loadUnit(
        database.prepare(
          'SELECT id, is_builtin AS isBuiltin, label, archived FROM units WHERE id = ?',
        ).get(id) as { id: number; isBuiltin: number; label: string; archived: number },
      )
    }

    if (command === 'delete_archived_unit') {
      const { id } = args as { id: number }
      const unit = loadUnit(database.prepare(
        'SELECT id, is_builtin AS isBuiltin, label, archived FROM units WHERE id = ?',
      ).get(id) as { id: number; isBuiltin: number; label: string; archived: number })
      if (!unit.isArchived || unitReferenceCount(unit) > 0) {
        throw new Error('Unit cannot be permanently deleted.')
      }
      database.prepare('DELETE FROM units WHERE id = ?').run(id)
      return undefined
    }

    if (command === 'list_qualitative_amount_presets') {
      return database.prepare(
        'SELECT id, label, archived FROM qualitative_amount_presets WHERE archived = 0 ORDER BY label COLLATE NOCASE',
      ).all().map((row: any) => ({
        id: row.id,
        label: row.label,
        isArchived: row.archived === 1,
      }))
    }

    if (command === 'list_archived_qualitative_amount_presets') {
      return database.prepare(
        'SELECT id, label, archived FROM qualitative_amount_presets WHERE archived = 1 ORDER BY label COLLATE NOCASE',
      ).all().map((row: any) => ({
        preset: { id: row.id, label: row.label, isArchived: true },
        referenceCount: presetReferenceCount(row.id),
      }))
    }

    if (command === 'create_qualitative_amount_preset') {
      const { label } = args as { label: string }
      const result = database.prepare(
        'INSERT INTO qualitative_amount_presets (label) VALUES (?)',
      ).run(label.trim())
      return {
        id: Number(result.lastInsertRowid),
        label: label.trim(),
        isArchived: false,
      }
    }

    if (command === 'rename_qualitative_amount_preset') {
      const { id, label } = args as { id: number; label: string }
      database.prepare(
        'UPDATE qualitative_amount_presets SET label = ? WHERE id = ?',
      ).run(label.trim(), id)
      return { id, label: label.trim(), isArchived: false }
    }

    if (command === 'archive_qualitative_amount_preset' || command === 'restore_qualitative_amount_preset') {
      const { id } = args as { id: number }
      database.prepare('UPDATE qualitative_amount_presets SET archived = ? WHERE id = ?')
        .run(command === 'archive_qualitative_amount_preset' ? 1 : 0, id)
      const preset = database.prepare(
        'SELECT id, label, archived FROM qualitative_amount_presets WHERE id = ?',
      ).get(id) as { id: number; label: string; archived: number }
      return { id: preset.id, label: preset.label, isArchived: preset.archived === 1 }
    }

    if (command === 'delete_archived_qualitative_amount_preset') {
      const { id } = args as { id: number }
      const preset = database.prepare(
        'SELECT id, label, archived FROM qualitative_amount_presets WHERE id = ?',
      ).get(id) as { id: number; label: string; archived: number }
      if (!preset || preset.archived !== 1 || presetReferenceCount(id) > 0) {
        throw new Error('Qualitative amount cannot be permanently deleted.')
      }
      database.prepare('DELETE FROM qualitative_amount_presets WHERE id = ?').run(id)
      return undefined
    }

    if (command === 'list_events') {
      const eventRows = database.prepare('SELECT id FROM events').all() as Array<{ id: number }>
      return eventRows.map(({ id }) => loadEvent(id))
    }

    if (command === 'save_event') {
      const { event } = args as { event: any }
      let eventId = event.id
      if (eventId === null) {
        eventId = Number(database.prepare(
          'INSERT INTO events (name, guest_count) VALUES (?, ?)',
        ).run(event.name.trim(), event.guestCount).lastInsertRowid)
      } else {
        database.prepare(
          'UPDATE events SET name = ?, guest_count = ? WHERE id = ?',
        ).run(event.name.trim(), event.guestCount, eventId)
        database.prepare(
          `DELETE FROM event_recipe_entries WHERE course_id IN (
             SELECT c.id FROM courses c
             JOIN meal_services s ON s.id = c.meal_service_id WHERE s.event_id = ?
           )`,
        ).run(eventId)
        database.prepare(
          'DELETE FROM courses WHERE meal_service_id IN (SELECT id FROM meal_services WHERE event_id = ?)',
        ).run(eventId)
        database.prepare(
          'DELETE FROM meal_services WHERE event_id = ?',
        ).run(eventId)
      }
      for (const service of event.mealServices) {
        const serviceId = Number(database.prepare(
          `INSERT INTO meal_services
           (event_id, name, date_time, guest_count, position)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(eventId, service.name.trim(), service.dateTime, service.guestCount, service.position).lastInsertRowid)
        for (const course of service.courses) {
          const courseId = Number(database.prepare(
            `INSERT INTO courses
             (meal_service_id, name, guest_count, position)
             VALUES (?, ?, ?, ?)`,
          ).run(serviceId, course.name.trim(), course.guestCount, course.position).lastInsertRowid)
          for (const entry of course.entries) {
            database.prepare(
              `INSERT INTO event_recipe_entries
               (course_id, recipe_id, guest_count, position)
               VALUES (?, ?, ?, ?)`,
            ).run(courseId, entry.recipeId, entry.guestCount, entry.position)
          }
        }
      }
      return loadEvent(eventId)
    }

    if (command === 'delete_event') {
      const { id } = args as { id: number }
      database.prepare('DELETE FROM event_recipe_entries WHERE course_id IN (SELECT c.id FROM courses c JOIN meal_services s ON s.id = c.meal_service_id WHERE s.event_id = ?)').run(id)
      database.prepare('DELETE FROM courses WHERE meal_service_id IN (SELECT id FROM meal_services WHERE event_id = ?)').run(id)
      database.prepare('DELETE FROM meal_services WHERE event_id = ?').run(id)
      database.prepare('DELETE FROM events WHERE id = ?').run(id)
      return undefined
    }

    if (command === 'create_ingredient') {
      const { name, defaultAmount } = args as {
        name: string
        defaultAmount: IngredientDefaultAmountInput | null
      }
      const unitKind = defaultAmount?.kind === 'unit' ? defaultAmount.unit?.kind ?? null : null
      const unitValue = defaultAmount?.kind === 'unit' ? defaultAmount.unit?.value ?? null : null
      const presetId = defaultAmount?.kind === 'qualitativePreset'
        ? defaultAmount.qualitativePresetId
        : null
      const result = database.prepare(
        `INSERT INTO ingredients
             (name, default_unit_kind, default_unit_value, default_qualitative_preset_id)
         VALUES (?, ?, ?, ?)`,
      ).run(name.trim(), unitKind, unitValue, presetId)
      return loadIngredient(Number(result.lastInsertRowid))
    }

    if (command === 'set_ingredient_default_amount') {
      const { id, defaultAmount } = args as {
        id: number
        defaultAmount: IngredientDefaultAmountInput | null
      }
      database.prepare(
        `UPDATE ingredients
         SET default_unit_kind = ?, default_unit_value = ?, default_qualitative_preset_id = ?
         WHERE id = ?`,
      ).run(
        defaultAmount?.kind === 'unit' ? defaultAmount.unit?.kind ?? null : null,
        defaultAmount?.kind === 'unit' ? defaultAmount.unit?.value ?? null : null,
        defaultAmount?.kind === 'qualitativePreset' ? defaultAmount.qualitativePresetId : null,
        id,
      )
      return loadIngredient(id)
    }

    if (command === 'rename_ingredient') {
      const { id, name } = args as { id: number; name: string }
      database.prepare('UPDATE ingredients SET name = ? WHERE id = ?').run(name.trim(), id)
      return loadIngredient(id)
    }

    if (command === 'archive_ingredient' || command === 'restore_ingredient') {
      const { id } = args as { id: number }
      database.prepare('UPDATE ingredients SET archived = ? WHERE id = ?')
        .run(command === 'archive_ingredient' ? 1 : 0, id)
      return loadIngredient(id)
    }

    if (command === 'delete_archived_ingredient') {
      const { id } = args as { id: number }
      const ingredient = database.prepare('SELECT archived FROM ingredients WHERE id = ?').get(id) as { archived: number }
      const references = database.prepare(
        'SELECT COUNT(*) AS count FROM recipe_ingredient_lines WHERE ingredient_id = ?',
      ).get(id) as { count: number }
      if (!ingredient || ingredient.archived !== 1 || references.count > 0) {
        throw new Error('Ingredient cannot be permanently deleted.')
      }
      database.prepare('DELETE FROM ingredients WHERE id = ?').run(id)
      return undefined
    }

    if (command === 'export_recipe_pdf') {
      return undefined
    }

    if (command === 'export_event_recipe_pdf') {
      return undefined
    }

    if (command === 'export_event_pdf') {
      return undefined
    }

    if (command === 'export_event_recipes_sheet_pdf') {
      return undefined
    }

    throw new Error(`Unexpected Tauri command: ${command}`)
  }) as typeof invoke)
}

beforeEach(() => {
  installTemporarySettingsDatabase()
  installTauriSettingsBridge()
  Object.defineProperty(navigator, 'language', { configurable: true, value: 'fr-FR' })
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  })
})

afterEach(() => {
  cleanup()
  database.close()
  rmSync(databaseDirectory, { recursive: true, force: true })
  vi.clearAllMocks()
})

describe('first-run experience', () => {
  it('opens the French recipe library with local-data guidance and a route to event planning', async () => {
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Recettes' })).toBeVisible()
    expect(screen.getByText(/données restent sur cet appareil/i)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Ajouter une recette' })).toBeVisible()
    expect(screen.getByText('Aucune recette pour le moment')).toBeVisible()
    expect(document.documentElement).toHaveAttribute('lang', 'fr')
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')

    fireEvent.click(screen.getByRole('button', { name: 'Événements' }))

    expect(await screen.findByRole('heading', { name: 'Événements' })).toBeVisible()
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('load_settings')
    })
  })

  describe('recipe library', () => {
    it('shows a compact Recipe card and opens its full details', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`
        INSERT INTO recipes
          (id, title, description, recipe_yield, prep_time_minutes, cook_time_minutes)
          VALUES (1, 'Crusty bread', 'A long recipe description for the detail view.', 4, 15, 35);
        INSERT INTO ingredients (id, name) VALUES (1, 'Flour'), (2, 'Salt');
        INSERT INTO recipe_ingredient_lines
          (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value) VALUES
          (1, 0, 1, '500', 'mass', 'g'),
          (1, 1, 2, NULL, NULL, NULL);
        UPDATE recipe_ingredient_lines SET qualitative_amount = 'to taste' WHERE position = 1;
        INSERT INTO recipe_steps (recipe_id, position, text) VALUES
          (1, 0, 'Mix the dough'),
          (1, 1, 'Bake until golden');
        INSERT INTO recipe_tags (recipe_id, position, text) VALUES (1, 0, 'baking');
      `)

      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })

      const card = screen.getByRole('heading', { name: 'Crusty bread' }).closest('article')!
      expect(card).toHaveTextContent('A long recipe description for the detail view.')
      expect(card).toHaveTextContent('baking')
      expect(card).not.toHaveTextContent('Complete')
      expect(card).not.toHaveTextContent('4 servings')
      expect(card).not.toHaveTextContent('Flour')
      expect(card).not.toHaveTextContent('Mix the dough')
      expect(within(card).queryByRole('button', { name: 'Edit recipe' })).not.toBeInTheDocument()
      expect(within(card).queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument()
      expect(within(card).queryByRole('button', { name: 'Export PDF' })).not.toBeInTheDocument()

      const user = userEvent.setup()
      await user.click(within(card).getByRole('button', { name: 'Open recipe details: Crusty bread' }))
      const dialog = await screen.findByRole('dialog', { name: 'Crusty bread' })
      expect(dialog).toHaveTextContent('A long recipe description for the detail view.')
      expect(dialog).toHaveTextContent('4 servings')
      expect(dialog).toHaveTextContent('Prep: 15 min')
      expect(dialog).toHaveTextContent('Cook: 35 min')
      expect(within(dialog).getByText('baking')).toBeVisible()
      expect(within(dialog).getByRole('button', { name: 'Edit recipe' })).toBeVisible()
      expect(within(dialog).getByRole('button', { name: 'Archive' })).toBeVisible()
      expect(within(dialog).getByRole('button', { name: 'Export PDF' })).toBeVisible()

      const ingredientsSection = within(dialog).getByRole('region', { name: 'Ingredients' })
      expect(within(ingredientsSection).getAllByRole('listitem').map((item) => item.textContent))
        .toEqual(['Flour500 g', 'Saltto taste'])
      const preparationSection = within(dialog).getByRole('region', { name: 'Preparation' })
      expect(within(preparationSection).getAllByRole('listitem')).toHaveLength(2)
    })

    it('matches a line unit to the unit catalog without regard to label case', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`
        INSERT INTO units (id, identity_key, label, is_builtin, archived)
          VALUES (100, 'custom:pinch', 'pinch', 0, 0);
        INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Salted', 1);
        INSERT INTO ingredients (id, name) VALUES (1, 'Salt');
        INSERT INTO recipe_ingredient_lines
          (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
          VALUES (1, 0, 1, '1', 'custom_count', 'Pinch');
      `)

      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })
      const card = screen.getByRole('heading', { name: 'Salted' }).closest('article')!
      const user = userEvent.setup()
      await user.click(within(card).getByRole('button', { name: 'Open recipe details: Salted' }))
      const dialog = await screen.findByRole('dialog', { name: 'Salted' })
      await user.click(within(dialog).getByRole('button', { name: 'Edit recipe' }))
      await user.click(screen.getByRole('button', { name: 'Edit line Salt' }))
      const unitPicker = screen.getByRole('combobox', { name: 'Unit' })
      expect(unitPicker).toHaveTextContent('pinch')
      expect(unitPicker).not.toHaveTextContent('archived')
    })

    it('closes Recipe details by button, Escape, or backdrop without losing the list search', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`
        INSERT INTO recipes (id, title) VALUES (1, 'Baguette'), (2, 'Soup');
      `)
      const user = userEvent.setup()
      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })

      const search = screen.getByRole('searchbox', { name: 'Search recipes' })
      await user.type(search, 'Baguette')
      const openDetails = () => screen.getByRole('button', { name: 'Open recipe details: Baguette' })
      expect(screen.queryByRole('heading', { name: 'Soup' })).not.toBeInTheDocument()

      await user.click(openDetails())
      let dialog = await screen.findByRole('dialog', { name: 'Baguette' })
      fireEvent.keyDown(dialog, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(search).toHaveValue('Baguette')
      expect(openDetails()).toBeVisible()

      await user.click(openDetails())
      dialog = await screen.findByRole('dialog', { name: 'Baguette' })
      await user.click(within(dialog).getByRole('button', { name: 'Close recipe details' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

      await user.click(openDetails())
      dialog = await screen.findByRole('dialog', { name: 'Baguette' })
      vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
        left: 100,
        top: 100,
        right: 500,
        bottom: 500,
        width: 400,
        height: 400,
        x: 100,
        y: 100,
        toJSON: () => ({}),
      })
      fireEvent.click(dialog, { clientX: 99, clientY: 99 })
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(search).toHaveValue('Baguette')
      expect(screen.queryByRole('heading', { name: 'Soup' })).not.toBeInTheDocument()
    })

    it('distinguishes no search matches from an empty recipe library', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`INSERT INTO recipes (id, title) VALUES (1, 'Baguette')`)

      const user = userEvent.setup()
      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })
      expect(await screen.findByRole('heading', { name: 'Baguette' })).toBeVisible()

      const search = screen.getByRole('searchbox', { name: 'Search recipes' })
      await user.type(search, 'cette')

      expect(screen.getByText('No recipes match your search.')).toBeVisible()
      expect(screen.queryByText('No recipes yet')).not.toBeInTheDocument()

      await user.clear(search)
      expect(await screen.findByRole('heading', { name: 'Baguette' })).toBeVisible()
    })

    it('preserves the page scroll position while Recipe details are open', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`INSERT INTO recipes (id, title) VALUES (1, 'Baguette')`)

      const initialScrollY = window.scrollY
      const initialOverflow = document.documentElement.style.overflow
      const originalScrollTo = window.scrollTo
      const scrollTo = vi.fn()
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 240 })
      window.scrollTo = scrollTo

      try {
        const user = userEvent.setup()
        render(<App />)
        await screen.findByRole('heading', { name: 'Recipes' })

        await user.click(screen.getByRole('button', { name: 'Open recipe details: Baguette' }))
        const dialog = await screen.findByRole('dialog', { name: 'Baguette' })
        expect(document.documentElement.style.overflow).toBe('hidden')

        Object.defineProperty(window, 'scrollY', { configurable: true, value: 480 })
        await user.click(within(dialog).getByRole('button', { name: 'Close recipe details' }))
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

        expect(scrollTo).toHaveBeenCalledWith(0, 240)
        expect(document.documentElement.style.overflow).toBe(initialOverflow)
      } finally {
        cleanup()
        window.scrollTo = originalScrollTo
        Object.defineProperty(window, 'scrollY', { configurable: true, value: initialScrollY })
      }
    })

    it('offers PDF export only in a complete Recipe dialog', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`
        INSERT INTO recipes (id, title, recipe_yield) VALUES
          (1, 'Complete bread', 4),
          (2, 'Incomplete soup', NULL);
        INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
        INSERT INTO recipe_ingredient_lines
          (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
          VALUES (1, 0, 1, '500', 'mass', 'g');
      `)

      const user = userEvent.setup()
      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })

      const completeCard = screen.getByRole('heading', { name: 'Complete bread' }).closest('article')!
      const incompleteCard = screen.getByRole('heading', { name: 'Incomplete soup' }).closest('article')!
      expect(within(incompleteCard).getByText('Incomplete')).toBeVisible()
      expect(within(completeCard).queryByText('Incomplete')).not.toBeInTheDocument()
      expect(within(completeCard).queryByRole('button', { name: 'Edit recipe' }))
        .not.toBeInTheDocument()
      expect(within(completeCard).queryByRole('button', { name: 'Archive' }))
        .not.toBeInTheDocument()
      expect(within(completeCard).queryByRole('button', { name: 'Export PDF' }))
        .not.toBeInTheDocument()

      await user.click(within(completeCard).getByRole('button', { name: 'Open recipe details: Complete bread' }))
      const completeDialog = await screen.findByRole('dialog', { name: 'Complete bread' })
      expect(within(completeDialog).getByRole('button', { name: 'Export PDF' })).toBeVisible()
      await user.click(within(completeDialog).getByRole('button', { name: 'Export PDF' }))

      expect(invoke).toHaveBeenCalledWith('export_recipe_pdf', {
        recipeId: 1,
        language: 'en',
        outputPath: '/tmp/recipe.pdf',
      })
      expect(screen.queryByText(/PDF exported to/)).not.toBeInTheDocument()

      await user.click(within(incompleteCard).getByRole('button', { name: 'Open recipe details: Incomplete soup' }))
      const incompleteDialog = await screen.findByRole('dialog', { name: 'Incomplete soup' })
      expect(within(incompleteDialog).queryByRole('button', { name: 'Export PDF' }))
        .not.toBeInTheDocument()
    })

    it('shows an error when Recipe PDF export fails', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`
        INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Complete bread', 4);
        INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
        INSERT INTO recipe_ingredient_lines
          (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
          VALUES (1, 0, 1, '500', 'mass', 'g');
      `)
      const user = userEvent.setup()
      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })
      vi.mocked(invoke).mockImplementationOnce(async (command: string) => {
        if (command !== 'export_recipe_pdf') return undefined
        throw new Error('Permission denied')
      })
      const card = screen.getByRole('heading', { name: 'Complete bread' }).closest('article')!
      await user.click(within(card).getByRole('button', { name: 'Open recipe details: Complete bread' }))
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Export PDF' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('The PDF could not be exported.')
    })

    it('requires a yield before saving a Recipe and keeps it after reopening the app', async () => {
      const user = userEvent.setup()
      const renderApp = () => render(<App />)
      renderApp()

      await user.click(await screen.findByRole('button', { name: 'Ajouter une recette' }))
      await user.type(screen.getByRole('textbox', { name: 'Titre' }), 'Soupe aux légumes')
      await user.click(screen.getByRole('button', { name: 'Enregistrer la recette' }))

      expect(screen.getByRole('alert')).toHaveTextContent('Saisissez un rendement entier positif.')
      expect(invoke).not.toHaveBeenCalledWith('save_recipe', expect.anything())

      fireEvent.change(screen.getByRole('spinbutton', { name: 'Rendement (couverts)' }), {
        target: { value: '4' },
      })
      await user.click(screen.getByRole('button', { name: 'Enregistrer la recette' }))

      expect(await screen.findByRole('heading', { name: 'Soupe aux légumes' })).toBeVisible()
      const savedCard = screen.getByRole('heading', { name: 'Soupe aux légumes' }).closest('article')!
      await user.click(within(savedCard).getByRole('button', {
        name: 'Ouvrir les détails de la recette: Soupe aux légumes',
      }))
      const savedDialog = await screen.findByRole('dialog')
      expect(within(savedDialog).getByText('Complète')).toBeVisible()
      expect(invoke).toHaveBeenCalledWith(
        'save_recipe',
        expect.objectContaining({
          recipe: expect.objectContaining({
            title: 'Soupe aux légumes',
            description: null,
            yield: 4,
            steps: [],
            tags: [],
          }),
        }),
      )

      cleanup()
      renderApp()
      expect(await screen.findByRole('heading', { name: 'Soupe aux légumes' })).toBeVisible()
      const reopenedCard = screen.getByRole('heading', { name: 'Soupe aux légumes' }).closest('article')!
      await user.click(within(reopenedCard).getByRole('button', {
        name: 'Ouvrir les détails de la recette: Soupe aux légumes',
      }))
      expect(within(await screen.findByRole('dialog')).getByText('Complète')).toBeVisible()
    })

    it('sorts the library alphabetically and searches titles without case sensitivity', async () => {
      database.prepare(
        'INSERT INTO recipes (title) VALUES (?), (?)',
      ).run('Tarte aux pommes', 'Soupe aux légumes')

      const user = userEvent.setup()
      render(<App />)
      await screen.findByRole('heading', { name: 'Recettes' })

      const recipeTitles = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
      expect(recipeTitles).toEqual(['Soupe aux légumes', 'Tarte aux pommes'])

      await user.type(screen.getByRole('searchbox', { name: 'Rechercher des recettes' }), 'sOuPe')

      expect(screen.getByRole('heading', { name: 'Soupe aux légumes' })).toBeVisible()
      expect(screen.queryByRole('heading', { name: 'Tarte aux pommes' })).not.toBeInTheDocument()
    })

    it('saves and edits the optional Recipe details and ordered steps', async () => {
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Ajouter une recette' }))

      fireEvent.change(screen.getByRole('textbox', { name: 'Titre' }), { target: { value: 'Soupe' } })
      fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'Une recette maison' } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Rendement (couverts)' }), { target: { value: '4' } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Préparation (minutes)' }), { target: { value: '15' } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Cuisson (minutes)' }), { target: { value: '30' } })
      fireEvent.change(screen.getByRole('textbox', { name: 'Étapes de préparation (une par ligne)' }), { target: { value: 'Couper les légumes\nLaisser mijoter' } })
      fireEvent.change(screen.getByRole('textbox', { name: 'Mots-clés (séparés par des virgules)' }), { target: { value: 'hiver, facile' } })
      await user.click(screen.getByRole('button', { name: 'Enregistrer la recette' }))

      expect(await screen.findByText('Une recette maison')).toBeVisible()
      expect(screen.getByText('hiver')).toBeVisible()
      expect(screen.getByText('facile')).toBeVisible()

      const soupCard = screen.getByRole('heading', { name: 'Soupe' }).closest('article')!
      await user.click(within(soupCard).getByRole('button', {
        name: 'Ouvrir les détails de la recette: Soupe',
      }))
      const soupDialog = await screen.findByRole('dialog', { name: 'Soupe' })
      expect(within(soupDialog).getByText('4 couverts')).toBeVisible()
      await user.click(within(soupDialog).getByRole('button', { name: 'Modifier la recette' }))
      const titleInput = screen.getByRole('textbox', { name: 'Titre' })
      fireEvent.change(titleInput, { target: { value: 'Soupe aux légumes' } })
      await user.click(screen.getByRole('button', { name: 'Enregistrer la recette' }))

      expect(await screen.findByRole('heading', { name: 'Soupe aux légumes' })).toBeVisible()
      expect(screen.queryByRole('heading', { name: 'Soupe', level: 2 })).not.toBeInTheDocument()
      expect(invoke).toHaveBeenLastCalledWith(
        'save_recipe',
        expect.objectContaining({
          recipe: expect.objectContaining({
            id: 1,
            title: 'Soupe aux légumes',
            yield: 4,
            prepTimeMinutes: 15,
            cookTimeMinutes: 30,
            steps: ['Couper les légumes', 'Laisser mijoter'],
            tags: ['hiver', 'facile'],
          }),
        }),
      )
    })

    it('opens a prefilled unsaved form when duplicating a Recipe', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`
        INSERT INTO recipes
          (id, title, description, recipe_yield, prep_time_minutes, cook_time_minutes)
          VALUES (1, 'Crusty bread', 'A long recipe description.', 4, 15, 35);
        INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
        INSERT INTO recipe_ingredient_lines
          (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
          VALUES (1, 0, 1, '500', 'mass', 'g');
        INSERT INTO recipe_steps (recipe_id, position, text) VALUES (1, 0, 'Mix the dough');
        INSERT INTO recipe_tags (recipe_id, position, text) VALUES (1, 0, 'baking');
      `)

      const user = userEvent.setup()
      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })

      const card = screen.getByRole('heading', { name: 'Crusty bread' }).closest('article')!
      await user.click(within(card).getByRole('button', { name: 'Open recipe details: Crusty bread' }))
      const dialog = await screen.findByRole('dialog', { name: 'Crusty bread' })
      await user.click(within(dialog).getByRole('button', { name: 'Duplicate recipe' }))

      expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Crusty bread (copy)')
      expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('A long recipe description.')
      expect(screen.getByRole('spinbutton', { name: 'Yield (servings)' })).toHaveValue(4)
      expect(screen.getByRole('spinbutton', { name: 'Preparation time (minutes)' })).toHaveValue(15)
      expect(screen.getByRole('spinbutton', { name: 'Cooking time (minutes)' })).toHaveValue(35)
      expect(screen.getByRole('textbox', { name: 'Preparation steps (one per line)' }))
        .toHaveValue('Mix the dough')

      await user.click(screen.getByRole('button', { name: 'Save recipe' }))

      expect(await screen.findByRole('heading', { name: 'Crusty bread (copy)' })).toBeVisible()
      expect(screen.getByRole('heading', { name: 'Crusty bread' })).toBeVisible()
      expect(invoke).toHaveBeenLastCalledWith(
        'save_recipe',
        expect.objectContaining({
          recipe: expect.objectContaining({
            id: null,
            title: 'Crusty bread (copy)',
            description: 'A long recipe description.',
            yield: 4,
            prepTimeMinutes: 15,
            cookTimeMinutes: 35,
            steps: ['Mix the dough'],
            tags: ['baking'],
            ingredientLines: [
              expect.objectContaining({
                ingredientId: 1,
                quantity: '500',
                unit: { kind: 'mass', value: 'g' },
              }),
            ],
          }),
        }),
      )
    })

    it('adds and reorders Ingredient lines, then marks the Recipe complete', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Add a recipe' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Bread' } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Yield (servings)' }), { target: { value: '2' } })

      const ingredientSearch = screen.getByRole('combobox', { name: 'Choose an ingredient' })
      await user.type(ingredientSearch, 'Flour')
      await user.click(screen.getByRole('button', { name: /Create and use.*Flour/ }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Quantity' }), { target: { value: '1.5' } })
      await user.click(screen.getByRole('combobox', { name: 'Unit' }))
      await user.click(screen.getByRole('option', { name: 'kg' }))
      await user.click(screen.getByRole('button', { name: 'Add ingredient line' }))

      await user.type(ingredientSearch, 'Salt')
      await user.click(screen.getByRole('button', { name: /Create and use.*Salt/ }))
      await user.click(screen.getByRole('combobox', { name: 'Amount type' }))
      await user.click(screen.getByRole('option', { name: 'Qualitative' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Qualitative amount' }), { target: { value: 'to taste' } })
      await user.click(screen.getByRole('button', { name: 'Add ingredient line' }))

      await user.click(screen.getByRole('button', { name: 'Move up Salt' }))
      const lineItems = within(screen.getByRole('list', { name: 'Recipe ingredient lines' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent)
      expect(lineItems[0]).toContain('Salt')
      expect(lineItems[1]).toContain('Flour')

      await user.click(screen.getByRole('button', { name: 'Save recipe' }))
      expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()
      const breadCard = screen.getByRole('heading', { name: 'Bread' }).closest('article')!
      await user.click(within(breadCard).getByRole('button', { name: 'Open recipe details: Bread' }))
      const breadDialog = await screen.findByRole('dialog', { name: 'Bread' })
      expect(within(breadDialog).getByText('Complete')).toBeVisible()
      expect(within(breadDialog).getByText('Salt')).toBeVisible()
      expect(within(breadDialog).getByText('Flour')).toBeVisible()
      expect(invoke).toHaveBeenLastCalledWith(
        'save_recipe',
        expect.objectContaining({
          recipe: expect.objectContaining({
            ingredientLines: [
              expect.objectContaining({
                ingredientId: 2,
                quantity: null,
                qualitativeAmount: 'to taste',
                unit: null,
              }),
              expect.objectContaining({
                ingredientId: 1,
                quantity: '1.5',
                qualitativeAmount: null,
                unit: { kind: 'mass', value: 'kg' },
              }),
            ],
          }),
        }),
      )

      await user.click(screen.getByRole('button', { name: 'Ingredients & Units' }))
      await user.click(screen.getByRole('button', { name: 'Rename Flour' }))
      const ingredientName = screen.getByRole('textbox', { name: 'Ingredient name' })
      fireEvent.change(ingredientName, { target: { value: 'Bread flour' } })
      await user.click(screen.getByRole('button', { name: 'Save ingredient' }))
      expect(screen.getByText('Bread flour')).toBeVisible()

      await user.click(screen.getByRole('button', { name: 'Recipes' }))
      const renamedBreadCard = await screen.findByRole('heading', { name: 'Bread' })
      await user.click(within(renamedBreadCard.closest('article')!).getByRole('button', {
        name: 'Open recipe details: Bread',
      }))
      const renamedBreadDialog = await screen.findByRole('dialog', { name: 'Bread' })
      expect(within(renamedBreadDialog).getByText('Bread flour')).toBeVisible()
      expect(within(renamedBreadDialog).getByText('Complete')).toBeVisible()
    })

    it('searches title, Ingredient name, and tags with title-first ranking and any-term matching', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`
        INSERT INTO ingredients (id, name) VALUES (1, 'Basil');
        INSERT INTO recipes (id, title) VALUES (1, 'Basil cake'), (2, 'Garden soup'), (3, 'Summer pasta');
        INSERT INTO recipe_ingredient_lines
          (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
          VALUES (2, 0, 1, '1', 'built_in_count', 'leaf');
        INSERT INTO recipe_tags (recipe_id, position, text) VALUES (3, 0, 'fresh');
      `)

      const user = userEvent.setup()
      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })
      await user.type(screen.getByRole('searchbox', { name: 'Search recipes' }), 'fresh basil')

      await waitFor(() => {
        expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
          'Basil cake',
          'Garden soup',
          'Summer pasta',
        ])
      })
      const soupCard = screen.getByRole('heading', { name: 'Garden soup' }).closest('article')!
      await user.click(within(soupCard).getByRole('button', { name: 'Open recipe details: Garden soup' }))
      expect(within(await screen.findByRole('dialog')).getByText('1 leaf')).toBeVisible()
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close recipe details' }))

      await user.click(screen.getByRole('button', { name: 'Settings' }))
      await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'fr')
      await waitFor(() => expect(document.documentElement).toHaveAttribute('lang', 'fr'))
      await user.click(screen.getByRole('button', { name: 'Recettes' }))
      const gardenSoupCard = screen.getByRole('heading', { name: 'Garden soup' }).closest('article')!
      await user.click(within(gardenSoupCard).getByRole('button', {
        name: 'Ouvrir les détails de la recette: Garden soup',
      }))
      expect(within(await screen.findByRole('dialog')).getByText('1 feuille')).toBeVisible()
    })

    it('pluralizes built-in count units for the displayed quantity', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`
        INSERT INTO ingredients (id, name) VALUES (1, 'Basil'), (2, 'Garlic');
        INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Pesto', 2);
        INSERT INTO recipe_ingredient_lines
          (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
          VALUES
            (1, 0, 1, '1', 'built_in_count', 'leaf'),
            (1, 1, 2, '2', 'built_in_count', 'clove');
      `)

      const user = userEvent.setup()
      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })
      const card = screen.getByRole('heading', { name: 'Pesto' }).closest('article')!
      await user.click(within(card).getByRole('button', { name: 'Open recipe details: Pesto' }))
      const dialog = await screen.findByRole('dialog', { name: 'Pesto' })
      expect(within(dialog).getByText('1 leaf')).toBeVisible()
      expect(within(dialog).getByText('2 cloves')).toBeVisible()

      await user.click(within(dialog).getByRole('button', { name: 'Close recipe details' }))
      await user.click(screen.getByRole('button', { name: 'Settings' }))
      await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'fr')
      await waitFor(() => expect(document.documentElement).toHaveAttribute('lang', 'fr'))
      await user.click(screen.getByRole('button', { name: 'Recettes' }))
      const frenchCard = screen.getByRole('heading', { name: 'Pesto' }).closest('article')!
      await user.click(within(frenchCard).getByRole('button', { name: 'Ouvrir les détails de la recette: Pesto' }))
      const frenchDialog = await screen.findByRole('dialog', { name: 'Pesto' })
      expect(within(frenchDialog).getByText('1 feuille')).toBeVisible()
      expect(within(frenchDialog).getByText('2 gousses')).toBeVisible()
    })
  })

  it('offers Event PDF export without per-Recipe export buttons', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO ingredients (id, name) VALUES (1, 'Flour'), (2, 'Salt');
      INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Bread', 4);
      INSERT INTO recipe_ingredient_lines
        (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
        VALUES (1, 0, 1, '1', 'mass', 'kg'), (1, 1, 2, NULL, NULL, NULL);
      UPDATE recipe_ingredient_lines SET qualitative_amount = 'to taste' WHERE position = 1;
      INSERT INTO recipe_steps (recipe_id, position, text) VALUES (1, 0, 'Mix the dough');
      INSERT INTO events (id, name, guest_count) VALUES (1, 'Summer dinner', 8);
      INSERT INTO meal_services (id, event_id, name, guest_count, position) VALUES
        (1, 1, 'Dinner', NULL, 0);
      INSERT INTO courses (id, meal_service_id, name, guest_count, position) VALUES
        (1, 1, 'Main', NULL, 0);
      INSERT INTO event_recipe_entries (id, course_id, recipe_id, guest_count, position) VALUES
        (1, 1, 1, 6, 0);
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Events' }))

    const eventHeading = await screen.findByRole('heading', { name: 'Summer dinner' })
    expect(eventHeading).toBeVisible()
    const eventCard = eventHeading.closest('article')
    expect(eventCard).not.toBeNull()
    const actions = eventCard!.querySelector('.event-actions')
    const services = eventCard!.querySelector('.event-services')
    expect(actions?.compareDocumentPosition(services!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(within(eventCard!).getByRole('heading', { name: 'Dinner', level: 4 })).toBeVisible()
    expect(within(eventCard!).getByRole('heading', { name: 'Main', level: 5 })).toBeVisible()
    expect(within(eventCard!).queryByText('Flour')).not.toBeInTheDocument()
    expect(within(eventCard!).getByText('8 servings')).toBeVisible()
    expect(within(eventCard!).getByText('(6 servings)')).toBeVisible()
    expect(within(eventCard!).queryByRole('button', { name: 'Export Recipe PDF' })).not.toBeInTheDocument()
    await user.click(within(eventCard!).getByRole('button', { name: 'Export Event PDF' }))

    expect(invoke).toHaveBeenCalledWith('export_event_pdf', {
      eventId: 1,
      language: 'en',
      outputPath: '/tmp/recipe.pdf',
    })
    expect(screen.queryByText(/PDF exported to/)).not.toBeInTheDocument()
  })

  it('disables Recipe sheet export for an empty Event and defaults the dialog to 6 servings with unique Recipes checked', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
      INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Bread', 4), (2, 'Cake', 8);
      INSERT INTO recipe_ingredient_lines
        (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value) VALUES
        (1, 0, 1, '1', 'mass', 'kg'),
        (2, 0, 1, '500', 'mass', 'g');
      INSERT INTO events (id, name, guest_count) VALUES (1, 'Empty dinner', 8), (2, 'Summer dinner', 8);
      INSERT INTO meal_services (id, event_id, name, guest_count, position) VALUES
        (1, 1, 'Dinner', NULL, 0),
        (2, 2, 'Dinner', NULL, 0);
      INSERT INTO courses (id, meal_service_id, name, guest_count, position) VALUES
        (1, 1, 'Main', NULL, 0),
        (2, 2, 'Main', NULL, 0);
      INSERT INTO event_recipe_entries (id, course_id, recipe_id, guest_count, position) VALUES
        (1, 2, 2, NULL, 0),
        (2, 2, 1, NULL, 1),
        (3, 2, 2, NULL, 2);
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Events' }))

    const emptyCard = (await screen.findByRole('heading', { name: 'Empty dinner' })).closest('article')!
    expect(within(emptyCard).getByRole('button', { name: 'Export Recipe Sheet' })).toBeDisabled()

    const card = screen.getByRole('heading', { name: 'Summer dinner' }).closest('article')!
    await user.click(within(card).getByRole('button', { name: 'Export Recipe Sheet' }))

    const dialog = await screen.findByRole('dialog', { name: 'Export Recipe Sheet' })
    expect(within(dialog).getByRole('spinbutton', { name: 'Servings' })).toHaveValue(6)
    const checkboxes = within(dialog).getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes[0]).toBeChecked()
    expect(checkboxes[1]).toBeChecked()
    expect(within(dialog).getByText('Cake')).toBeVisible()
    expect(within(dialog).getByText('Bread')).toBeVisible()
  })

  it('validates Recipe sheet input, exports the exact payload, and shows backend errors inline', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
      INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Bread', 4), (2, 'Cake', 8);
      INSERT INTO recipe_ingredient_lines
        (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value) VALUES
        (1, 0, 1, '1', 'mass', 'kg'),
        (2, 0, 1, '500', 'mass', 'g');
      INSERT INTO events (id, name, guest_count) VALUES (1, 'Summer dinner', 8);
      INSERT INTO meal_services (id, event_id, name, guest_count, position) VALUES
        (1, 1, 'Dinner', NULL, 0);
      INSERT INTO courses (id, meal_service_id, name, guest_count, position) VALUES
        (1, 1, 'Main', NULL, 0);
      INSERT INTO event_recipe_entries (id, course_id, recipe_id, guest_count, position) VALUES
        (1, 1, 1, NULL, 0),
        (2, 1, 2, NULL, 1);
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Events' }))
    const card = (await screen.findByRole('heading', { name: 'Summer dinner' })).closest('article')!
    await user.click(within(card).getByRole('button', { name: 'Export Recipe Sheet' }))

    const dialog = await screen.findByRole('dialog', { name: 'Export Recipe Sheet' })
    const servings = within(dialog).getByRole('spinbutton', { name: 'Servings' })
    const exportButton = within(dialog).getByRole('button', { name: 'Export' })

    await user.clear(servings)
    expect(within(dialog).getByText('Enter a positive whole-number serving count.')).toBeVisible()
    expect(exportButton).toBeDisabled()

    await user.type(servings, '2.5')
    expect(exportButton).toBeDisabled()
    await user.clear(servings)
    await user.type(servings, '10')
    expect(exportButton).toBeEnabled()

    const [bread, cake] = within(dialog).getAllByRole('checkbox')
    await user.click(cake)
    expect(cake).not.toBeChecked()
    expect(bread).toBeChecked()

    vi.mocked(invoke).mockImplementationOnce(async (command: string) => {
      if (command !== 'export_event_recipes_sheet_pdf') return undefined
      throw new Error('Recipe is incomplete.')
    })
    await user.click(exportButton)
    expect(await within(dialog).findByRole('alert'))
      .toHaveTextContent('The Recipe sheet could not be exported. Recipe is incomplete.')
    expect(dialog).toBeVisible()

    vi.mocked(save).mockResolvedValueOnce('/tmp/handout.pdf')
    await user.click(exportButton)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(invoke).toHaveBeenCalledWith('export_event_recipes_sheet_pdf', {
      eventId: 1,
      recipeIds: [1],
      servings: 10,
      language: 'en',
      outputPath: '/tmp/handout.pdf',
    })
  })

  it('searches Events by any name in the Event block and retains the whole matching Event', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      database.exec(`
        INSERT INTO ingredients (id, name) VALUES (1, 'Tomato'), (2, 'Flour');
        INSERT INTO recipes (id, title, recipe_yield) VALUES
          (1, 'Tomato tart', 4),
          (2, 'Bread', 4);
        INSERT INTO recipe_ingredient_lines
          (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value) VALUES
          (1, 0, 1, '2', 'built_in_count', 'piece'),
          (2, 0, 2, '500', 'mass', 'g');
        INSERT INTO events (id, name, guest_count) VALUES
          (1, 'Garden party', 8),
          (2, 'Family weekend', 4);
        INSERT INTO meal_services (id, event_id, name, date_time, position) VALUES
          (1, 1, 'Lunch', '2027-06-10T12:00:00', 0),
          (2, 1, 'Dinner', '2027-06-10T19:00:00', 1),
          (3, 2, 'Brunch', '2027-07-10T10:00:00', 0);
        INSERT INTO courses (id, meal_service_id, name, position) VALUES
          (1, 1, 'Appetizer', 0),
          (2, 2, 'Main course', 0),
          (3, 3, 'Dessert', 0);
        INSERT INTO event_recipe_entries (id, course_id, recipe_id, position) VALUES
          (1, 1, 1, 0),
          (2, 2, 2, 0);
      `)

      const user = userEvent.setup()
      render(<App />)
      await screen.findByRole('heading', { name: 'Recipes' })
      await user.click(screen.getByRole('button', { name: 'Events' }))
      const search = await screen.findByRole('searchbox', { name: 'Search Events' })

      for (const query of ['garden', 'dInNeR', 'appetizer', 'tOmAtO']) {
        await user.clear(search)
        await user.type(search, query)
        expect(await screen.findByRole('heading', { name: 'Garden party' })).toBeVisible()
        expect(screen.queryByRole('heading', { name: 'Family weekend' })).not.toBeInTheDocument()
        expect(screen.getByText('Lunch')).toBeVisible()
        expect(screen.getByText('Dinner')).toBeVisible()
        expect(screen.getByText('Appetizer')).toBeVisible()
        expect(screen.getByText('Tomato tart')).toBeVisible()
        expect(screen.getByText('Bread')).toBeVisible()
      }

      await user.clear(search)
      expect(await screen.findByRole('heading', { name: 'Family weekend' })).toBeVisible()
      await user.type(search, 'no matching plans')
      expect(await screen.findByText('No Events match your search.')).toBeVisible()
      expect(screen.queryByRole('heading', { name: 'Garden party' })).not.toBeInTheDocument()
  })

  it('archives and restores referenced catalog items without breaking Event or Recipe references', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
      INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Bread', 4);
      INSERT INTO recipe_ingredient_lines
        (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
        VALUES (1, 0, 1, '1', 'mass', 'kg');
      INSERT INTO events (id, name, guest_count) VALUES (1, 'Family dinner', 8);
      INSERT INTO meal_services (id, event_id, name, guest_count, position) VALUES
        (1, 1, 'Dinner', NULL, 0);
      INSERT INTO courses (id, meal_service_id, name, guest_count, position) VALUES
        (1, 1, 'Main', NULL, 0);
      INSERT INTO event_recipe_entries (id, course_id, recipe_id, guest_count, position) VALUES
        (1, 1, 1, NULL, 0);
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    const breadCard = screen.getByRole('heading', { name: 'Bread' }).closest('article')!
    await user.click(within(breadCard).getByRole('button', { name: 'Open recipe details: Bread' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Archive' }))
    expect(screen.queryByRole('heading', { name: 'Bread' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Events' }))
    expect(await screen.findByRole('heading', { name: 'Family dinner' })).toBeVisible()
    expect(screen.getByText('Bread')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const recipeSelect = screen.getByRole('combobox', { name: 'Choose a recipe' })
    await user.type(recipeSelect, 'Bread')
    expect(screen.queryByRole('option', { name: 'Bread' })).not.toBeInTheDocument()
    expect(screen.getByText('Bread')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Save Event' }))
    expect(await screen.findByRole('heading', { name: 'Family dinner' })).toBeVisible()
    expect(screen.getByText('Bread')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Ingredients & Units' }))
    await user.click(screen.getByRole('button', { name: 'Archive Flour' }))
    expect(screen.queryByText('Flour')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Archived' }))
    expect(await screen.findByText('Archived Recipes')).toBeVisible()
    expect(screen.getByText('Bread')).toBeVisible()
    expect(screen.getByText('Flour')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Delete permanently Bread' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Delete permanently Flour' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Restore Bread' }))

    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()
    const restoredBreadCard = screen.getByRole('heading', { name: 'Bread' }).closest('article')!
    await user.click(within(restoredBreadCard).getByRole('button', { name: 'Open recipe details: Bread' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Edit recipe' }))
    const ingredientSelect = screen.getByRole('combobox', { name: 'Choose an ingredient' })
    await user.click(ingredientSelect)
    expect(screen.queryByRole('option', { name: 'Flour' })).not.toBeInTheDocument()
    expect(screen.getByText('Flour')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Archived' }))
    expect(await screen.findByText('Archived Ingredients')).toBeVisible()
    expect(screen.getByText('Flour')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Restore Flour' }))
    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Ingredients & Units' }))
    expect(await screen.findByText('Flour')).toBeVisible()
  })

  it('permanently deletes only unreferenced archived Recipes and Ingredients', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO recipes (id, title) VALUES (1, 'Old soup');
      INSERT INTO ingredients (id, name) VALUES (1, 'Old spice');
    `)

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    const oldSoupCard = screen.getByRole('heading', { name: 'Old soup' }).closest('article')!
    await user.click(within(oldSoupCard).getByRole('button', { name: 'Open recipe details: Old soup' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Archive' }))
    await user.click(screen.getByRole('button', { name: 'Ingredients & Units' }))
    await user.click(screen.getByRole('button', { name: 'Archive Old spice' }))
    await user.click(screen.getByRole('button', { name: 'Archived' }))

    const deleteRecipe = await screen.findByRole('button', { name: 'Delete permanently Old soup' })
    const deleteIngredient = screen.getByRole('button', { name: 'Delete permanently Old spice' })
    expect(deleteRecipe).toBeEnabled()
    expect(deleteIngredient).toBeEnabled()
    await user.click(deleteRecipe)
    await user.click(deleteIngredient)

    expect(screen.queryByText('Old soup')).not.toBeInTheDocument()
    expect(screen.queryByText('Old spice')).not.toBeInTheDocument()
    expect(invoke).toHaveBeenCalledWith('delete_archived_recipe', { id: 1 })
    expect(invoke).toHaveBeenCalledWith('delete_archived_ingredient', { id: 1 })
    confirm.mockRestore()
  })

  it('manages count units and qualitative amounts in the Ingredients & Units catalog', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Ingredients & Units' }))
    expect(screen.getByRole('heading', { name: 'Ingredients & Units' })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'Ingredients' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('tab', { name: 'Units' }))

    const countSection = screen.getByRole('heading', { name: 'Count units' }).closest('section')!
    expect(within(countSection).getByText('clove')).toBeVisible()
    expect(within(countSection).queryByText('g')).not.toBeInTheDocument()

    await user.type(within(countSection).getByRole('textbox', { name: 'New unit label' }), 'packet')
    await user.click(within(countSection).getByRole('button', { name: 'Add unit' }))
    expect(await within(countSection).findByText('packet')).toBeVisible()
    expect(invoke).toHaveBeenCalledWith('create_unit', { label: 'packet' })

    await user.click(within(countSection).getByRole('button', { name: 'Rename unit packet' }))
    const renameInput = within(countSection).getByRole('textbox', { name: 'Rename unit' })
    await user.clear(renameInput)
    await user.type(renameInput, 'sachet')
    await user.click(within(countSection).getByRole('button', { name: 'Save unit' }))
    expect(await within(countSection).findByText('sachet')).toBeVisible()
    expect(within(countSection).queryByRole('button', { name: 'Rename unit clove' }))
      .not.toBeInTheDocument()

    await user.click(within(countSection).getByRole('button', { name: 'Archive sachet' }))
    expect(within(countSection).queryByText('sachet')).not.toBeInTheDocument()

    const presetSection = screen.getByRole('heading', { name: 'Qualitative amounts' }).closest('section')!
    await user.type(
      within(presetSection).getByRole('textbox', { name: 'New qualitative amount' }),
      'to taste',
    )
    await user.click(within(presetSection).getByRole('button', { name: 'Add qualitative amount' }))
    expect(await within(presetSection).findByText('to taste')).toBeVisible()

    await user.click(within(presetSection).getByRole('button', { name: 'Rename to taste' }))
    const presetInput = within(presetSection).getByRole('textbox', { name: 'Rename' })
    await user.clear(presetInput)
    await user.type(presetInput, 'as needed')
    await user.click(within(presetSection).getByRole('button', { name: 'Save qualitative amount' }))
    expect(await within(presetSection).findByText('as needed')).toBeVisible()
    await user.click(within(presetSection).getByRole('button', { name: 'Archive as needed' }))
    expect(within(presetSection).queryByText('as needed')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Archived' }))
    const archivedUnits = (await screen.findByRole('heading', { name: 'Archived units' })).closest('section')!
    expect(within(archivedUnits).getByText('sachet')).toBeVisible()
    expect(within(archivedUnits).getByRole('button', { name: 'Delete permanently sachet' }))
      .toBeEnabled()
    await user.click(within(archivedUnits).getByRole('button', { name: 'Restore sachet' }))
    await waitFor(() => expect(within(archivedUnits).queryByText('sachet')).not.toBeInTheDocument())

    const archivedPresets = screen
      .getByRole('heading', { name: 'Archived qualitative amounts' })
      .closest('section')!
    expect(within(archivedPresets).getByText('as needed')).toBeVisible()
    await user.click(within(archivedPresets).getByRole('button', { name: 'Restore as needed' }))
    await waitFor(() =>
      expect(within(archivedPresets).queryByText('as needed')).not.toBeInTheDocument())
  })

  it('keeps referenced archived units and deletes unused archived qualitative amounts', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO units (id, identity_key, label, is_builtin, archived)
        VALUES (100, 'custom:packet', 'packet', 0, 1);
      INSERT INTO ingredients (id, name, archived, default_unit_kind, default_unit_value)
        VALUES (1, 'Flour', 0, 'customCount', 'packet');
      INSERT INTO qualitative_amount_presets (id, label, archived)
        VALUES (200, 'for garnish', 1);
    `)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Archived' }))

    const unitsSection = (await screen.findByRole('heading', { name: 'Archived units' }))
      .closest('section')!
    expect(within(unitsSection).getByRole('button', { name: 'Delete permanently packet' }))
      .toBeDisabled()

    const presetSection = screen
      .getByRole('heading', { name: 'Archived qualitative amounts' })
      .closest('section')!
    const deletePreset = within(presetSection)
      .getByRole('button', { name: 'Delete permanently for garnish' })
    expect(deletePreset).toBeEnabled()
    await user.click(deletePreset)
    await waitFor(() =>
      expect(within(presetSection).queryByText('for garnish')).not.toBeInTheDocument())
    confirm.mockRestore()

    await user.click(screen.getByRole('button', { name: 'Ingredients & Units' }))
    expect(await screen.findByText('packet (archived)')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    await user.click(await screen.findByRole('button', { name: 'Add a recipe' }))
    const ingredientSearch = screen.getByRole('combobox', { name: 'Choose an ingredient' })
    await user.type(ingredientSearch, 'Flour')
    await user.click(screen.getByRole('option', { name: 'Flour' }))
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveTextContent('packet (archived)')
  })

  it('creates Ingredients with default amounts and prefills them on Recipe lines', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.prepare(
      "INSERT INTO units (identity_key, label, is_builtin) VALUES ('custom:packet', 'packet', 0)",
    ).run()
    const presetId = Number(database.prepare(
      "INSERT INTO qualitative_amount_presets (label) VALUES ('to taste')",
    ).run().lastInsertRowid)
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Ingredients & Units' }))

    await user.type(screen.getByRole('textbox', { name: 'New ingredient name' }), 'Flour')
    await user.click(screen.getByRole('combobox', { name: 'Default amount' }))
    await user.click(screen.getByRole('option', { name: 'packet' }))
    await user.click(screen.getByRole('button', { name: 'Add ingredient' }))
    expect(await screen.findByText('Flour')).toBeVisible()

    await user.type(screen.getByRole('textbox', { name: 'New ingredient name' }), 'Salt')
    await user.click(screen.getByRole('combobox', { name: 'Default amount' }))
    await user.click(screen.getByRole('option', { name: 'to taste' }))
    await user.click(screen.getByRole('button', { name: 'Add ingredient' }))
    expect(await screen.findByText('Salt')).toBeVisible()

    await user.type(screen.getByRole('textbox', { name: 'New ingredient name' }), 'Pepper')
    await user.click(screen.getByRole('button', { name: 'Add ingredient' }))
    expect(await screen.findByText('Pepper')).toBeVisible()

    await user.type(screen.getByRole('textbox', { name: 'New ingredient name' }), 'Sugar')
    await user.click(screen.getByRole('combobox', { name: 'Default amount' }))
    await user.click(screen.getByRole('option', { name: 'kg' }))
    await user.click(screen.getByRole('button', { name: 'Add ingredient' }))
    expect(await screen.findByText('Sugar')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    await user.click(await screen.findByRole('button', { name: 'Add a recipe' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Bread' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Yield (servings)' }), {
      target: { value: '2' },
    })

    const ingredientSearch = screen.getByRole('combobox', { name: 'Choose an ingredient' })
    await user.type(ingredientSearch, 'Flour')
    await user.click(screen.getByRole('option', { name: 'Flour' }))
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveTextContent('packet')
    fireEvent.change(screen.getByRole('textbox', { name: 'Quantity' }), { target: { value: '2' } })
    await user.click(screen.getByRole('button', { name: 'Add ingredient line' }))

    await user.type(ingredientSearch, 'Salt')
    await user.click(screen.getByRole('option', { name: 'Salt' }))
    expect(screen.getByRole('combobox', { name: 'Amount type' })).toHaveTextContent('Qualitative')
    expect(screen.getByRole('textbox', { name: 'Qualitative amount' })).toHaveValue('to taste')
    fireEvent.change(screen.getByRole('textbox', { name: 'Qualitative amount' }), {
      target: { value: 'as needed' },
    })
    await user.click(screen.getByRole('button', { name: 'Add ingredient line' }))

    await user.type(ingredientSearch, 'Pepper')
    await user.click(screen.getByRole('option', { name: 'Pepper' }))
    expect(screen.getByRole('combobox', { name: 'Amount type' })).toHaveTextContent('Numeric')
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveTextContent('No unit')
    expect(screen.queryByRole('textbox', { name: 'Qualitative amount' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'Quantity' }), { target: { value: '3' } })
    await user.click(screen.getByRole('button', { name: 'Add ingredient line' }))

    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()
    expect(invoke).toHaveBeenLastCalledWith(
      'save_recipe',
      expect.objectContaining({
        recipe: expect.objectContaining({
          ingredientLines: [
            expect.objectContaining({
              ingredientId: 1,
              quantity: '2',
              unit: { kind: 'customCount', value: 'packet' },
            }),
            expect.objectContaining({
              ingredientId: 2,
              quantity: null,
              qualitativeAmount: 'as needed',
              unit: null,
            }),
            expect.objectContaining({
              ingredientId: 3,
              quantity: '3',
              qualitativeAmount: null,
              unit: null,
            }),
          ],
        }),
      }),
    )
    const flourDefault = database.prepare(
      'SELECT default_qualitative_preset_id AS presetId FROM ingredients WHERE id = 2',
    ).get() as { presetId: number | null }
    expect(flourDefault.presetId).toBe(presetId)
    const sugarDefault = database.prepare(
      `SELECT default_unit_kind AS unitKind, default_unit_value AS unitValue
       FROM ingredients WHERE name = 'Sugar'`,
    ).get() as { unitKind: string | null; unitValue: string | null }
    expect(sugarDefault).toEqual({ unitKind: 'mass', unitValue: 'kg' })

    await user.click(screen.getByRole('button', { name: 'Ingredients & Units' }))
    const saltRow = (await screen.findByText('Salt')).closest('li')!
    await user.click(within(saltRow).getByRole('button', { name: 'Rename Salt' }))
    await user.click(within(saltRow).getByRole('combobox', { name: 'Default amount' }))
    await user.click(within(saltRow).getByRole('option', { name: 'packet' }))
    await user.click(within(saltRow).getByRole('button', { name: 'Save ingredient' }))
    await waitFor(() => {
      const saltDefault = database.prepare(
        'SELECT default_unit_kind AS unitKind, default_unit_value AS unitValue FROM ingredients WHERE id = 2',
      ).get() as { unitKind: string | null; unitValue: string | null }
      expect(saltDefault.unitKind).toBe('customCount')
      expect(saltDefault.unitValue).toBe('packet')
    })
  })

  it('creates units and qualitative amounts inline from the Recipe line picker', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec("INSERT INTO ingredients (id, name) VALUES (1, 'Flour');")
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(await screen.findByRole('button', { name: 'Add a recipe' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Bread' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Yield (servings)' }), {
      target: { value: '2' },
    })

    const ingredientSearch = screen.getByRole('combobox', { name: 'Choose an ingredient' })
    await user.type(ingredientSearch, 'Flour')
    await user.click(screen.getByRole('option', { name: 'Flour' }))

    await user.click(screen.getByRole('combobox', { name: 'Unit' }))
    await user.click(screen.getByRole('option', { name: 'New unit…' }))
    await user.type(screen.getByRole('textbox', { name: 'New unit label' }), 'packet')
    await user.click(screen.getByRole('button', { name: 'Add unit' }))
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveTextContent('packet')
    fireEvent.change(screen.getByRole('textbox', { name: 'Quantity' }), { target: { value: '3' } })
    await user.click(screen.getByRole('button', { name: 'Add ingredient line' }))

    await user.type(ingredientSearch, 'Flour')
    await user.click(screen.getByRole('option', { name: 'Flour' }))
    await user.click(screen.getByRole('combobox', { name: 'Amount type' }))
    await user.click(screen.getByRole('option', { name: 'Qualitative' }))
    await user.click(screen.getByRole('combobox', { name: 'Qualitative preset' }))
    await user.click(screen.getByRole('option', { name: 'New qualitative amount…' }))
    await user.type(screen.getByRole('textbox', { name: 'New qualitative amount' }), 'to taste')
    await user.click(screen.getByRole('button', { name: 'Add qualitative amount' }))
    expect(screen.getByRole('textbox', { name: 'Qualitative amount' })).toHaveValue('to taste')
    await user.click(screen.getByRole('button', { name: 'Add ingredient line' }))

    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()
    expect(invoke).toHaveBeenLastCalledWith(
      'save_recipe',
      expect.objectContaining({
        recipe: expect.objectContaining({
          ingredientLines: [
            expect.objectContaining({
              quantity: '3',
              unit: { kind: 'customCount', value: 'packet' },
            }),
            expect.objectContaining({
              quantity: null,
              qualitativeAmount: 'to taste',
              unit: null,
            }),
          ],
        }),
      }),
    )
    expect(invoke).toHaveBeenCalledWith('create_unit', { label: 'packet' })
    expect(invoke).toHaveBeenCalledWith(
      'create_qualitative_amount_preset',
      { label: 'to taste' },
    )
  })

  it('exports an Event planning PDF even when its menu has no Recipes', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO events (id, name, guest_count) VALUES (1, 'Garden party', 12);
      INSERT INTO meal_services (id, event_id, name, guest_count, position) VALUES
        (1, 1, 'Lunch', NULL, 0);
      INSERT INTO courses (id, meal_service_id, name, guest_count, position) VALUES
        (1, 1, 'Dessert', NULL, 0);
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Events' }))
    expect(await screen.findByRole('heading', { name: 'Garden party' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Export Event PDF' }))

    expect(invoke).toHaveBeenCalledWith('export_event_pdf', {
      eventId: 1,
      language: 'en',
      outputPath: '/tmp/recipe.pdf',
    })
  })

  it('tags an Event with an unnamed Meal service as incomplete', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO events (id, name, guest_count) VALUES (1, 'Legacy dinner', 4);
      INSERT INTO meal_services (id, event_id, name, guest_count, position) VALUES
        (1, 1, '', NULL, 0);
    `)

    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    fireEvent.click(screen.getByRole('button', { name: 'Events' }))

    const eventCard = (await screen.findByRole('heading', { name: 'Legacy dinner' })).closest('article')!
    expect(within(eventCard).getByText('Incomplete')).toBeVisible()
  })

  it('creates an Event with a named Meal service and Course', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recettes' })

    await user.click(screen.getByRole('button', { name: 'Événements' }))
    await user.click(screen.getByRole('button', { name: 'Planifier un événement' }))
    await user.type(screen.getByRole('textbox', { name: 'Nom de l’événement' }), 'Dîner d’été')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Couverts par défaut' }), { target: { value: '12' } })
    await user.click(screen.getByRole('button', { name: 'Ajouter un service' }))
    await user.type(screen.getByRole('textbox', { name: 'Nom du service' }), 'Dîner')
    await user.click(screen.getByRole('button', { name: 'Ajouter un plat' }))
    await user.type(screen.getByRole('textbox', { name: 'Nom du plat' }), 'Plat')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’événement' }))

    expect(await screen.findByRole('heading', { name: 'Dîner d’été' })).toBeVisible()
    expect(screen.getByText('Dîner')).toBeVisible()
    expect(screen.getByText('Plat')).toBeVisible()
  })

  it('removes a Course and a Meal service from an Event draft', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recettes' })

    await user.click(screen.getByRole('button', { name: 'Événements' }))
    await user.click(screen.getByRole('button', { name: 'Planifier un événement' }))
    await user.type(screen.getByRole('textbox', { name: 'Nom de l’événement' }), 'Dîner d’été')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Couverts par défaut' }), { target: { value: '12' } })
    await user.click(screen.getByRole('button', { name: 'Ajouter un service' }))
    await user.type(screen.getByRole('textbox', { name: 'Nom du service' }), 'Dîner')
    await user.click(screen.getByRole('button', { name: 'Ajouter un plat' }))
    await user.type(screen.getByRole('textbox', { name: 'Nom du plat' }), 'Entrée')
    await user.click(screen.getByRole('button', { name: 'Ajouter un plat' }))
    await user.type(screen.getAllByRole('textbox', { name: 'Nom du plat' })[1], 'Plat principal')

    await user.click(screen.getByRole('button', { name: 'Retirer le plat: Entrée' }))
    expect(screen.queryByDisplayValue('Entrée')).not.toBeInTheDocument()
    expect(screen.getByDisplayValue('Plat principal')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retirer le service: Dîner' }))
    expect(screen.queryByRole('textbox', { name: 'Nom du service' })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Nom du plat' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enregistrer l’événement' }))
    expect(await screen.findByRole('heading', { name: 'Dîner d’été' })).toBeVisible()
  })

  it('adds, repeats and reorders complete Recipes in a Course', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
      INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Bread', 2), (2, 'Soup', 2), (3, 'Unfinished', NULL);
      INSERT INTO recipe_ingredient_lines
        (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
        VALUES (1, 0, 1, '3', 'mass', 'g'), (2, 0, 1, '3', 'mass', 'g');
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Events' }))
    await user.click(screen.getByRole('button', { name: 'Plan an event' }))
    await user.type(screen.getByRole('textbox', { name: 'Event name' }), 'Wedding')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Default guests' }), { target: { value: '4' } })
    await user.click(screen.getByRole('button', { name: 'Add Meal service' }))
    expect(screen.getByText('Inherited from event: 4 servings')).toBeVisible()
    await user.type(screen.getByRole('textbox', { name: 'Meal-service name' }), 'Dinner')
    expect(screen.getByRole('button', { name: 'Move service up: Dinner' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move service down: Dinner' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Add Course' }))
    await user.type(screen.getByRole('textbox', { name: 'Course name' }), 'Main')

    const course = screen.getByRole('group', { name: 'Main' })
    expect(within(course).getByRole('button', { name: 'Move course up: Main' })).toBeDisabled()
    expect(within(course).getByRole('button', { name: 'Move course down: Main' })).toBeDisabled()
    const serviceCount = screen.getByRole('spinbutton', { name: /Meal-service guest count/ })
    fireEvent.change(serviceCount, { target: { value: '0' } })
    await user.click(screen.getByRole('button', { name: 'Save Event' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a positive whole-number guest count.')
    fireEvent.change(serviceCount, { target: { value: '' } })
    const courseCount = within(course).getByRole('spinbutton', { name: /Course guest count/ })
    fireEvent.change(courseCount, { target: { value: '0' } })
    await user.click(screen.getByRole('button', { name: 'Save Event' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a positive whole-number guest count.')
    fireEvent.change(courseCount, { target: { value: '' } })
    const recipeSelect = within(course).getByRole('combobox', { name: 'Choose a recipe' })
    const addRecipe = within(course).getByRole('button', { name: 'Add' })
    expect(addRecipe).toBeDisabled()
    expect(addRecipe).toHaveClass('button-secondary')
    await user.type(recipeSelect, 'Unfinished')
    expect(within(course).queryByRole('option', { name: 'Unfinished' })).not.toBeInTheDocument()
    await user.clear(recipeSelect)
    await user.type(recipeSelect, 'Bread')
    await user.click(within(course).getByRole('option', { name: 'Bread' }))
    expect(addRecipe).toBeEnabled()
    expect(addRecipe).toHaveClass('button-primary')
    await user.click(addRecipe)
    expect(addRecipe).toBeDisabled()
    await user.type(recipeSelect, 'Soup')
    await user.keyboard('{ArrowDown}{Enter}')
    await user.click(addRecipe)

    const entries = within(course).getByRole('list', { name: 'Recipe entries' })
    expect(within(entries).getAllByRole('listitem')).toHaveLength(2)
    const [breadItem, soupItem] = within(entries).getAllByRole('listitem')
    fireEvent.dragStart(within(breadItem).getByRole('button', { name: 'Reorder recipe: Bread' }))
    fireEvent.dragOver(soupItem)
    expect(soupItem).toHaveClass('drop-before')
    fireEvent(soupItem, new MouseEvent('dragover', { bubbles: true, cancelable: true, clientY: 15 }))
    expect(soupItem).toHaveClass('drop-after')
    fireEvent.drop(soupItem)
    const moved = within(entries).getAllByRole('listitem')
    expect(moved[0]).toHaveTextContent('Soup')
    expect(moved[1]).toHaveTextContent('Bread')
    expect(moved[0]).toHaveClass('event-recipe-entry')
    expect(within(moved[0]).getByRole('button', { name: 'Reorder recipe: Soup' })).toBeInTheDocument()
    expect(within(moved[0]).getByRole('button', { name: 'Remove Soup' })).toBeInTheDocument()
    const recipeGuestCount = within(moved[0]).getByRole('spinbutton', { name: /Recipe-entry guest count/ })
    expect(recipeGuestCount).toHaveAttribute('min', '1')
    expect(recipeGuestCount).toHaveAttribute('step', '1')
    expect(within(moved[0]).getByText('↳ 4 servings')).toBeVisible()
    expect(within(moved[0]).getByText('Inherited from course: 4 servings')).toHaveClass('sr-only')

    await user.click(screen.getByRole('button', { name: 'Save Event' }))

    expect(await screen.findByRole('heading', { name: 'Wedding' })).toBeVisible()
    const persistedEntries = screen.getByRole('list', { name: 'Recipe entries' })
    expect(persistedEntries.children).toHaveLength(2)
    expect(persistedEntries.children[0]).toHaveTextContent('Soup')
    expect(persistedEntries.children[1]).toHaveTextContent('Bread')
    expect(screen.queryByRole('button', { name: 'Export Recipe PDF' })).not.toBeInTheDocument()
    const eventCard = screen.getByRole('heading', { name: 'Wedding' }).closest('article')
    expect(within(eventCard!).queryByText('Flour')).not.toBeInTheDocument()
    expect(within(eventCard!).queryByText('6 g')).not.toBeInTheDocument()
  })

  it('keeps shopping totals in the Event PDF instead of the Events screen', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO ingredients (id, name) VALUES (1, 'Flour'), (2, 'Salt');
      INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Bread', 4);
      INSERT INTO recipe_ingredient_lines
        (recipe_id, position, ingredient_id, quantity, qualitative_amount, unit_kind, unit_value)
        VALUES
          (1, 0, 1, '500', NULL, 'mass', 'g'),
          (1, 1, 2, NULL, 'to taste', NULL, NULL);
      INSERT INTO events (id, name, guest_count) VALUES (1, 'Banquet', 8);
      INSERT INTO meal_services (id, event_id, name, guest_count, position) VALUES
        (1, 1, 'Lunch', NULL, 0),
        (2, 1, 'Dinner', NULL, 1);
      INSERT INTO courses (id, meal_service_id, name, guest_count, position) VALUES
        (1, 1, 'Main', NULL, 0),
        (2, 2, 'Main', NULL, 0);
      INSERT INTO event_recipe_entries (id, course_id, recipe_id, guest_count, position) VALUES
        (1, 1, 1, NULL, 0),
        (2, 2, 1, NULL, 0);
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Events' }))

    expect(await screen.findByRole('heading', { name: 'Banquet' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Shopping list' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /shopping list/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Export Event PDF' }))
    expect(invoke).toHaveBeenCalledWith('export_event_pdf', {
      eventId: 1,
      language: 'en',
      outputPath: '/tmp/recipe.pdf',
    })
  })

  it('shows guest counts only when they differ from their parent group', async () => {
    database.exec(`
      INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
      INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Units', 4), (2, 'Fraction', 4);
      INSERT INTO recipe_ingredient_lines
        (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
        VALUES (1, 0, 1, '4', 'mass', 'g'), (2, 0, 1, '1.005', 'mass', 'g');
      INSERT INTO events (id, name, guest_count) VALUES (1, 'Banquet', 12);
      INSERT INTO meal_services (id, event_id, name, guest_count, position) VALUES
        (1, 1, 'Inherited', NULL, 0),
        (2, 1, 'Service override', 8, 1),
        (3, 1, 'Course override', 8, 2),
        (4, 1, 'Entry override', 8, 3);
      INSERT INTO courses (id, meal_service_id, name, guest_count, position) VALUES
        (1, 1, 'Course', NULL, 0),
        (2, 2, 'Course', NULL, 0),
        (3, 3, 'Course', 4, 0),
        (4, 4, 'Course', 4, 0);
      INSERT INTO event_recipe_entries (id, course_id, recipe_id, guest_count, position) VALUES
        (1, 1, 1, NULL, 0),
        (2, 2, 1, NULL, 0),
        (3, 3, 1, NULL, 0),
        (4, 4, 1, 2, 0),
        (5, 4, 2, NULL, 1);
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recettes' })
    await user.click(screen.getByRole('button', { name: 'Événements' }))

    expect(await screen.findByRole('heading', { name: 'Banquet' })).toBeVisible()
    const eventCard = screen.getByRole('heading', { name: 'Banquet' }).closest('article')
    expect(within(eventCard!).queryByRole('button', { name: 'Exporter la recette en PDF' })).not.toBeInTheDocument()
    expect(within(eventCard!).queryByText('Flour')).not.toBeInTheDocument()
    expect(eventCard!.querySelector('.event-card-header p')).toHaveTextContent('12 couverts')
    expect(eventCard!.querySelectorAll('.event-service h4 .event-guest-count')).toHaveLength(3)
    expect(
      Array.from(eventCard!.querySelectorAll('.event-service h4 .event-guest-count')).map(
        (count) => count.textContent?.trim(),
      ),
    ).toEqual(['· 8 couverts', '· 8 couverts', '· 8 couverts'])
    expect(eventCard!.querySelectorAll('.event-course h5 .event-guest-count')).toHaveLength(2)
    expect(
      Array.from(eventCard!.querySelectorAll('.event-course h5 .event-guest-count')).map(
        (count) => count.textContent?.trim(),
      ),
    ).toEqual(['· 4 couverts', '· 4 couverts'])
    expect(eventCard!.querySelectorAll('.event-entries .event-guest-count')).toHaveLength(1)
    expect(eventCard!.querySelector('.event-entries .event-guest-count')).toHaveTextContent('2 couverts')
  })

  it('requires a positive whole-number guest count for a Recipe entry', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
      INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Bread', 2);
      INSERT INTO recipe_ingredient_lines
        (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
        VALUES (1, 0, 1, '2', 'mass', 'g');
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Events' }))
    await user.click(screen.getByRole('button', { name: 'Plan an event' }))
    await user.type(screen.getByRole('textbox', { name: 'Event name' }), 'Lunch')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Default guests' }), { target: { value: '4' } })
    await user.click(screen.getByRole('button', { name: 'Add Meal service' }))
    await user.type(screen.getByRole('textbox', { name: 'Meal-service name' }), 'Noon')
    await user.click(screen.getByRole('button', { name: 'Add Course' }))
    await user.type(screen.getByRole('textbox', { name: 'Course name' }), 'Main')

    const course = screen.getByRole('group', { name: 'Main' })
    const recipeSearch = within(course).getByRole('combobox', { name: 'Choose a recipe' })
    await user.type(recipeSearch, 'Bread')
    await user.click(within(course).getByRole('option', { name: 'Bread' }))
    await user.click(within(course).getByRole('button', { name: 'Add' }))
    fireEvent.change(within(course).getByRole('spinbutton', { name: /Recipe-entry guest count/ }), {
      target: { value: '0' },
    })
    await user.click(screen.getByRole('button', { name: 'Save Event' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a positive whole-number guest count.')
    expect(screen.queryByRole('heading', { name: 'Lunch' })).not.toBeInTheDocument()

    fireEvent.change(within(course).getByRole('spinbutton', { name: /Recipe-entry guest count/ }), {
      target: { value: '3' },
    })
    await user.click(screen.getByRole('button', { name: 'Save Event' }))

    expect(await screen.findByRole('heading', { name: 'Lunch' })).toBeVisible()
    const eventCard = screen.getByRole('heading', { name: 'Lunch' }).closest('article')
    expect(within(eventCard!).getByText('Bread')).toBeVisible()
    expect(within(eventCard!).queryByText('Flour')).not.toBeInTheDocument()
  })

  it('updates past-dated Events from Recipe edits and blocks invalidating referenced Recipes', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    database.exec(`
      INSERT INTO ingredients (id, name) VALUES (1, 'Flour');
      INSERT INTO recipes (id, title, recipe_yield) VALUES (1, 'Bread', 2);
      INSERT INTO recipe_ingredient_lines
        (recipe_id, position, ingredient_id, quantity, unit_kind, unit_value)
        VALUES (1, 0, 1, '4', 'mass', 'g');
      INSERT INTO events (id, name, guest_count) VALUES (1, 'Old dinner', 2);
      INSERT INTO meal_services (id, event_id, name, date_time, guest_count, position)
        VALUES (1, 1, 'Dinner', '2020-06-20T19:00:00', NULL, 0);
      INSERT INTO courses (id, meal_service_id, name, guest_count, position)
        VALUES (1, 1, 'Main', NULL, 0);
      INSERT INTO event_recipe_entries (id, course_id, recipe_id, guest_count, position)
        VALUES (1, 1, 1, NULL, 0);
    `)

    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Events' }))
    expect(await screen.findByRole('heading', { name: 'Old dinner' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Old dinner' }).closest('article')).not.toHaveTextContent('Flour')

    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()
    let breadCard = screen.getByRole('heading', { name: 'Bread' }).closest('article')!
    await user.click(within(breadCard).getByRole('button', { name: 'Open recipe details: Bread' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Edit recipe' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Yield (servings)' }), {
      target: { value: '4' },
    })
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Events' }))
    expect(await screen.findByRole('heading', { name: 'Old dinner' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Old dinner' }).closest('article')).not.toHaveTextContent('Flour')

    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()
    breadCard = screen.getByRole('heading', { name: 'Bread' }).closest('article')!
    await user.click(within(breadCard).getByRole('button', { name: 'Open recipe details: Bread' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Edit recipe' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Yield (servings)' }), {
      target: { value: '' },
    })
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a positive whole-number yield.')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('heading', { name: 'Bread' })).toBeVisible()
    const restoredBreadCard = screen.getByRole('heading', { name: 'Bread' }).closest('article')!
    await user.click(within(restoredBreadCard).getByRole('button', { name: 'Open recipe details: Bread' }))
    const restoredBreadDialog = await screen.findByRole('dialog', { name: 'Bread' })
    expect(within(restoredBreadDialog).getByText('4 servings')).toBeVisible()
    await user.click(within(restoredBreadDialog).getByRole('button', { name: 'Close recipe details' }))

    await user.click(screen.getByRole('button', { name: 'Ingredients & Units' }))
    await user.click(screen.getByRole('button', { name: 'Rename Flour' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Ingredient name' }), {
      target: { value: 'Bread flour' },
    })
    await user.click(screen.getByRole('button', { name: 'Save ingredient' }))
    await user.click(screen.getByRole('button', { name: 'Events' }))

    expect(await screen.findByRole('heading', { name: 'Old dinner' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Old dinner' }).closest('article')).not.toHaveTextContent(
      'Bread flour',
    )
  })

  it('opens the recipe and event entry points from first-run actions', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recettes' })

    await user.click(screen.getByRole('button', { name: 'Ajouter une recette' }))
    expect(await screen.findByRole('heading', { name: 'Ajouter une recette' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Annuler' }))
    await user.click(screen.getByRole('button', { name: 'Planifier un événement' }))

    expect(await screen.findByRole('heading', { name: 'Planifier un événement' })).toBeVisible()
  })

  it('saves language and appearance overrides across application launches', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
    const user = userEvent.setup()
    const renderApp = () => render(<App />)

    renderApp()
    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'fr')
    await waitFor(() => expect(document.documentElement).toHaveAttribute('lang', 'fr'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Apparence' }), 'light')
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-theme', 'light'))

    cleanup()
    renderApp()
    await screen.findByRole('heading', { name: 'Recettes' })
    await user.click(screen.getByRole('button', { name: 'Paramètres' }))

    expect(screen.getByRole('combobox', { name: 'Langue' })).toHaveValue('fr')
    expect(screen.getByRole('combobox', { name: 'Apparence' })).toHaveValue('light')
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })

  it('falls back to English when the operating system language is unsupported', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'de-DE' })

    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Recipes' })).toBeVisible()
    expect(screen.getByText('Your data stays on this device. Backups are manual.')).toBeVisible()
    expect(document.documentElement).toHaveAttribute('lang', 'en')
  })

  it('backs up and restores the library through explicit Settings actions', async () => {
    vi.mocked(save).mockResolvedValueOnce('/tmp/Recettes-library.recettes')
    vi.mocked(open).mockResolvedValueOnce('/tmp/Recettes-library.recettes')
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })

    const user = userEvent.setup()
    render(<App />)

    await screen.findByRole('heading', { name: 'Recipes' })
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.click(screen.getByRole('button', { name: 'Back up library' }))
    expect(invoke).toHaveBeenCalledWith('save_library_backup', {
      outputPath: '/tmp/Recettes-library.recettes',
    })

    await user.click(screen.getByRole('button', { name: 'Restore library' }))
    expect(window.confirm).toHaveBeenCalledWith(
      'Replace the current library with this backup? This cannot be undone.',
    )
    expect(invoke).toHaveBeenCalledWith('restore_library_backup', {
      inputPath: '/tmp/Recettes-library.recettes',
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Library restored.')
  })
})
