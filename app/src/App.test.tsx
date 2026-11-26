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
  `)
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

  it('opens the recipe and event entry points from first-run actions', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Recettes' })

    await user.click(screen.getByRole('button', { name: 'Ajouter une recette' }))
    expect(await screen.findByRole('heading', { name: 'Ajouter une recette' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Retour aux recettes' }))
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
