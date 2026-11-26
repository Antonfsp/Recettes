// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

type Recipe = {
  id: number
  title: string
  description: string | null
  yield: number | null
  prepTimeMinutes: number | null
  cookTimeMinutes: number | null
  steps: string[]
  tags: string[]
  ingredientLineCount: number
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
  `)
}

function loadRecipe(id: number): Recipe {
  const row = database.prepare(
    `SELECT id, title, description, recipe_yield AS recipeYield,
            prep_time_minutes AS prepTimeMinutes, cook_time_minutes AS cookTimeMinutes
     FROM recipes WHERE id = ?`,
  ).get(id) as Omit<Recipe, 'steps' | 'tags' | 'ingredientLineCount'> & { recipeYield: number | null }

  const steps = database.prepare(
    'SELECT text FROM recipe_steps WHERE recipe_id = ? ORDER BY position',
  ).all(id) as { text: string }[]
  const tags = database.prepare(
    'SELECT text FROM recipe_tags WHERE recipe_id = ? ORDER BY position',
  ).all(id) as { text: string }[]

  return {
    ...row,
    yield: row.recipeYield,
    steps: steps.map(({ text }) => text),
    tags: tags.map(({ text }) => text),
    ingredientLineCount: 0,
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
      return recipes.map(({ id }) => loadRecipe(id))
    }

    if (command === 'save_recipe') {
      const { recipe } = args as { recipe: Omit<Recipe, 'id' | 'ingredientLineCount'> & { id: number | null } }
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
      }

      const insertStep = database.prepare(
        'INSERT INTO recipe_steps (recipe_id, position, text) VALUES (?, ?, ?)',
      )
      recipe.steps.forEach((text, position) => insertStep.run(id, position, text))
      const insertTag = database.prepare(
        'INSERT INTO recipe_tags (recipe_id, position, text) VALUES (?, ?, ?)',
      )
      recipe.tags.forEach((text, position) => insertTag.run(id, position, text))
      return loadRecipe(id)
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
