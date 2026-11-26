// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { invoke } from '@tauri-apps/api/core'
import App from './App'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

type Settings = {
  languagePreference: string
  themePreference: string
}

type Ingredient = {
  id: number
  name: string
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
      theme_preference TEXT NOT NULL DEFAULT 'system'
    );
    INSERT INTO settings (id) VALUES (1);
    CREATE TABLE recipes (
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
      name TEXT NOT NULL
    );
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
  `)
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
    `SELECT l.position, i.id, i.name, l.quantity,
            l.qualitative_amount AS qualitativeAmount,
            l.unit_kind AS unitKind, l.unit_value AS unitValue
     FROM recipe_ingredient_lines l
     JOIN ingredients i ON i.id = l.ingredient_id
     WHERE l.recipe_id = ? ORDER BY l.position`,
  ).all(id) as Array<{
    position: number
    id: number
    name: string
    quantity: string | null
    qualitativeAmount: string | null
    unitKind: string | null
    unitValue: string | null
  }>

  const lines = ingredientLines.map((line) => ({
    position: line.position,
    ingredient: { id: line.id, name: line.name },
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
    isComplete: recipeYield !== null && recipeYield > 0 && lines.length > 0,
  }
}

function installTauriSettingsBridge() {
  vi.mocked(invoke).mockImplementation((async (command: string, args?: unknown) => {
    if (command === 'load_settings') {
      return database.prepare(
        'SELECT language_preference AS languagePreference, theme_preference AS themePreference FROM settings WHERE id = 1',
      ).get()
    }

    if (command === 'save_settings') {
      const settings = args as Settings
      database.prepare(
        'UPDATE settings SET language_preference = ?, theme_preference = ? WHERE id = 1',
      ).run(settings.languagePreference, settings.themePreference)
      return undefined
    }

    if (command === 'list_recipes') {
      const recipes = database.prepare('SELECT id FROM recipes').all() as { id: number }[]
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

    if (command === 'save_recipe') {
      const { recipe } = args as { recipe: RecipeInput }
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
      return database.prepare('SELECT id, name FROM ingredients ORDER BY name COLLATE NOCASE').all()
    }

    if (command === 'list_events') {
      const eventRows = database.prepare(
        'SELECT id, name, guest_count AS guestCount FROM events',
      ).all() as Array<{ id: number; name: string; guestCount: number }>
      return eventRows.map((event) => {
        const mealRows = database.prepare(
          `SELECT id, name, date_time AS dateTime, guest_count AS guestCount, position
           FROM meal_services WHERE event_id = ? ORDER BY position`,
        ).all(event.id) as Array<{
          id: number
          name: string
          dateTime: string | null
          guestCount: number | null
          position: number
        }>
        const mealServices = mealRows.map((service) => ({
          ...service,
          effectiveGuestCount: service.guestCount ?? event.guestCount,
          courses: database.prepare(
            `SELECT id, name, guest_count AS guestCount, position
             FROM courses WHERE meal_service_id = ? ORDER BY position`,
          ).all(service.id).map((course: any) => ({
            ...course,
            effectiveGuestCount: course.guestCount ?? service.guestCount ?? event.guestCount,
          })),
        }))
        const dated = mealServices.map((service) => service.dateTime).filter(Boolean) as string[]
        return {
          id: event.id,
          name: event.name,
          guestCount: event.guestCount,
          dateRange: dated.length ? { start: dated.sort()[0], end: dated.sort().at(-1)! } : null,
          mealServices,
        }
      })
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
          database.prepare(
            `INSERT INTO courses
             (meal_service_id, name, guest_count, position)
             VALUES (?, ?, ?, ?)`,
          ).run(serviceId, course.name.trim(), course.guestCount, course.position)
        }
      }
      const savedEvent = database.prepare(
        'SELECT id, name, guest_count AS guestCount FROM events WHERE id = ?',
      ).get(eventId) as { id: number; name: string; guestCount: number }
      return {
        ...savedEvent,
        dateRange: null,
        mealServices: event.mealServices.map((service: any, serviceIndex: number) => ({
          id: serviceIndex + 1,
          name: service.name,
          dateTime: service.dateTime || null,
          guestCount: service.guestCount,
          effectiveGuestCount: service.guestCount ?? savedEvent.guestCount,
          position: service.position,
          courses: service.courses.map((course: any, courseIndex: number) => ({
            id: courseIndex + 1,
            name: course.name,
            guestCount: course.guestCount,
            effectiveGuestCount: course.guestCount ?? service.guestCount ?? savedEvent.guestCount,
            position: course.position,
          })),
        })),
      }
    }

    if (command === 'delete_event') {
      const { id } = args as { id: number }
      database.prepare('DELETE FROM courses WHERE meal_service_id IN (SELECT id FROM meal_services WHERE event_id = ?)').run(id)
      database.prepare('DELETE FROM meal_services WHERE event_id = ?').run(id)
      database.prepare('DELETE FROM events WHERE id = ?').run(id)
      return undefined
    }

    if (command === 'create_ingredient') {
      const { name } = args as { name: string }
      const result = database.prepare('INSERT INTO ingredients (name) VALUES (?)').run(name.trim())
      return { id: Number(result.lastInsertRowid), name: name.trim() }
    }

    if (command === 'rename_ingredient') {
      const { id, name } = args as { id: number; name: string }
      database.prepare('UPDATE ingredients SET name = ? WHERE id = ?').run(name.trim(), id)
      return { id, name: name.trim() }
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
    it('saves a title-only Recipe as incomplete and keeps it after reopening the app', async () => {
      const user = userEvent.setup()
      const renderApp = () => render(<App />)
      renderApp()

      await user.click(await screen.findByRole('button', { name: 'Ajouter une recette' }))
      await user.type(screen.getByRole('textbox', { name: 'Titre' }), 'Soupe aux légumes')
      await user.click(screen.getByRole('button', { name: 'Enregistrer la recette' }))

      expect(await screen.findByRole('heading', { name: 'Soupe aux légumes' })).toBeVisible()
      expect(screen.getByText('Incomplète')).toBeVisible()
      expect(invoke).toHaveBeenCalledWith(
        'save_recipe',
        expect.objectContaining({
          recipe: expect.objectContaining({
            title: 'Soupe aux légumes',
            description: null,
            yield: null,
            steps: [],
            tags: [],
          }),
        }),
      )

      cleanup()
      renderApp()
      expect(await screen.findByRole('heading', { name: 'Soupe aux légumes' })).toBeVisible()
      expect(screen.getByText('Incomplète')).toBeVisible()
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
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Rendement (parts)' }), { target: { value: '4' } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Préparation (minutes)' }), { target: { value: '15' } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Cuisson (minutes)' }), { target: { value: '30' } })
      fireEvent.change(screen.getByRole('textbox', { name: 'Étapes de préparation (une par ligne)' }), { target: { value: 'Couper les légumes\nLaisser mijoter' } })
      fireEvent.change(screen.getByRole('textbox', { name: 'Mots-clés (séparés par des virgules)' }), { target: { value: 'hiver, facile' } })
      await user.click(screen.getByRole('button', { name: 'Enregistrer la recette' }))

      expect(await screen.findByText('Une recette maison')).toBeVisible()
      expect(screen.getByText('hiver')).toBeVisible()
      expect(screen.getByText('facile')).toBeVisible()

      await user.click(screen.getByRole('button', { name: 'Modifier la recette' }))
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

    it('adds and reorders Ingredient lines, then marks the Recipe complete', async () => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Add a recipe' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Bread' } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Yield (servings)' }), { target: { value: '2' } })

      fireEvent.change(screen.getByRole('textbox', { name: 'New ingredient name' }), { target: { value: 'Flour' } })
      await user.click(screen.getByRole('button', { name: 'Create and use' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Quantity' }), { target: { value: '1.5' } })
      await user.selectOptions(screen.getByRole('combobox', { name: 'Unit' }), 'mass:kg')
      await user.click(screen.getByRole('button', { name: 'Add ingredient line' }))

      fireEvent.change(screen.getByRole('textbox', { name: 'New ingredient name' }), { target: { value: 'Salt' } })
      await user.click(screen.getByRole('button', { name: 'Create and use' }))
      await user.selectOptions(screen.getByRole('combobox', { name: 'Amount type' }), 'qualitative')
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
      expect(screen.getByText('Complete')).toBeVisible()
      expect(screen.getByText('Salt')).toBeVisible()
      expect(screen.getByText('Flour')).toBeVisible()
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

      await user.click(screen.getByRole('button', { name: 'Ingredients' }))
      await user.click(screen.getByRole('button', { name: 'Rename Flour' }))
      const ingredientName = screen.getByRole('textbox', { name: 'Ingredient name' })
      fireEvent.change(ingredientName, { target: { value: 'Bread flour' } })
      await user.click(screen.getByRole('button', { name: 'Save ingredient' }))
      expect(screen.getByText('Bread flour')).toBeVisible()

      await user.click(screen.getByRole('button', { name: 'Recipes' }))
      expect(await screen.findByText('Bread flour')).toBeVisible()
      expect(screen.getByText('Complete')).toBeVisible()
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
      expect(screen.getByText('1 leaf')).toBeVisible()

      await user.click(screen.getByRole('button', { name: 'Settings' }))
      await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'fr')
      await waitFor(() => expect(document.documentElement).toHaveAttribute('lang', 'fr'))
      await user.click(screen.getByRole('button', { name: 'Recettes' }))
      expect(await screen.findByText('1 feuille')).toBeVisible()
    })
  })

  it('creates an Event with a named Meal service and Course', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recettes' })

    await user.click(screen.getByRole('button', { name: 'Événements' }))
    await user.click(screen.getByRole('button', { name: 'Planifier un événement' }))
    await user.type(screen.getByRole('textbox', { name: 'Nom de l’événement' }), 'Dîner d’été')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Invités par défaut' }), { target: { value: '12' } })
    await user.click(screen.getByRole('button', { name: 'Ajouter un service' }))
    await user.type(screen.getByRole('textbox', { name: 'Nom du service' }), 'Dîner')
    await user.click(screen.getByRole('button', { name: 'Ajouter un cours' }))
    await user.type(screen.getByRole('textbox', { name: 'Nom du cours' }), 'Plat')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’événement' }))

    expect(await screen.findByRole('heading', { name: 'Dîner d’été' })).toBeVisible()
    expect(screen.getByText('Dîner')).toBeVisible()
    expect(screen.getByText('Plat')).toBeVisible()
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
})
