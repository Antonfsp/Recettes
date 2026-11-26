import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import './App.css'

type Language = 'en' | 'fr'
type Theme = 'system' | 'light' | 'dark'
type Screen = 'recipes' | 'events' | 'settings' | 'new-recipe' | 'new-event'

type Settings = {
  languagePreference: 'system' | Language
  themePreference: Theme
}

const copy = {
  en: {
    recipes: 'Recipes',
    events: 'Events',
    settings: 'Settings',
    emptyTitle: 'Your recipe library starts here',
    emptyDescription:
      'Keep the recipes you love in one place, then use them to plan meals for your events.',
    localNotice: 'Your data stays on this device. Backups are manual.',
    addRecipe: 'Add a recipe',
    planEvent: 'Plan an event',
    noRecipes: 'No recipes yet',
    eventsTitle: 'Plan your events',
    eventsDescription: 'Build a menu from your recipe library for each meal service.',
    language: 'Language',
    systemLanguage: 'Follow system language',
    english: 'English',
    french: 'French',
    theme: 'Appearance',
    systemTheme: 'Follow system appearance',
    lightTheme: 'Light',
    darkTheme: 'Dark',
    loadError: 'The application settings could not be loaded.',
    saveError: 'Your settings could not be saved.',
    recipeEntryTitle: 'Add a recipe',
    recipeEntryDescription: 'Recipe editing will be available in a later milestone.',
    eventEntryTitle: 'Plan an event',
    eventEntryDescription: 'Event planning will be available in a later milestone.',
    backToRecipes: 'Back to recipes',
    backToEvents: 'Back to events',
  },
  fr: {
    recipes: 'Recettes',
    events: 'Événements',
    settings: 'Paramètres',
    emptyTitle: 'Votre bibliothèque de recettes commence ici',
    emptyDescription:
      'Rassemblez vos recettes préférées pour composer les menus de vos événements.',
    localNotice: 'Vos données restent sur cet appareil. Les sauvegardes sont manuelles.',
    addRecipe: 'Ajouter une recette',
    planEvent: 'Planifier un événement',
    noRecipes: 'Aucune recette pour le moment',
    eventsTitle: 'Planifiez vos événements',
    eventsDescription: 'Composez un menu à partir de votre bibliothèque pour chaque repas.',
    language: 'Langue',
    systemLanguage: 'Suivre la langue du système',
    english: 'Anglais',
    french: 'Français',
    theme: 'Apparence',
    systemTheme: 'Suivre l’apparence du système',
    lightTheme: 'Clair',
    darkTheme: 'Sombre',
    loadError: 'Les paramètres de l’application n’ont pas pu être chargés.',
    saveError: 'Les paramètres n’ont pas pu être enregistrés.',
    recipeEntryTitle: 'Ajouter une recette',
    recipeEntryDescription: 'La création de recettes sera disponible dans une prochaine étape.',
    eventEntryTitle: 'Planifier un événement',
    eventEntryDescription: 'La planification des événements sera disponible dans une prochaine étape.',
    backToRecipes: 'Retour aux recettes',
    backToEvents: 'Retour aux événements',
  },
} satisfies Record<Language, Record<string, string>>

function getSystemLanguage(): Language {
  return navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en'
}

function App() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [activeScreen, setActiveScreen] = useState<Screen>('recipes')
  const [systemDark, setSystemDark] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    invoke<Settings>('load_settings')
      .then((loadedSettings) => {
        if (active) setSettings(loadedSettings)
      })
      .catch(() => {
        if (active) setError(copy[getSystemLanguage()].loadError)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const preference = window.matchMedia('(prefers-color-scheme: dark)')
    const updateSystemTheme = () => setSystemDark(preference.matches)
    updateSystemTheme()
    preference.addEventListener('change', updateSystemTheme)
    return () => preference.removeEventListener('change', updateSystemTheme)
  }, [])

  const language =
    settings?.languagePreference === 'system'
      ? getSystemLanguage()
      : settings?.languagePreference ?? getSystemLanguage()
  const theme =
    settings?.themePreference === 'system'
      ? systemDark
        ? 'dark'
        : 'light'
      : settings?.themePreference ?? (systemDark ? 'dark' : 'light')
  const text = copy[language]

  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dataset.theme = theme
  }, [language, theme])

  if (error) {
    return <main className="fatal-error" role="alert">{error}</main>
  }

  if (!settings) {
    return <main className="loading" aria-label="Loading Recettes" />
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="wordmark" href="#recipes" onClick={() => setActiveScreen('recipes')}>
          <span className="wordmark-mark" aria-hidden="true">R</span>
          <span>Recettes</span>
        </a>
        <nav className="primary-nav" aria-label={language === 'fr' ? 'Navigation principale' : 'Primary navigation'}>
          <button
            type="button"
            className={activeScreen === 'recipes' || activeScreen === 'new-recipe' ? 'nav-item active' : 'nav-item'}
            aria-current={activeScreen === 'recipes' || activeScreen === 'new-recipe' ? 'page' : undefined}
            onClick={() => setActiveScreen('recipes')}
          >
            {text.recipes}
          </button>
          <button
            type="button"
            className={activeScreen === 'events' || activeScreen === 'new-event' ? 'nav-item active' : 'nav-item'}
            aria-current={activeScreen === 'events' || activeScreen === 'new-event' ? 'page' : undefined}
            onClick={() => setActiveScreen('events')}
          >
            {text.events}
          </button>
        </nav>
        <button
          type="button"
          className="settings-button"
          aria-current={activeScreen === 'settings' ? 'page' : undefined}
          onClick={() => setActiveScreen('settings')}
        >
          <span aria-hidden="true">⚙</span>
          {text.settings}
        </button>
      </header>

      <main className="main-content">
        {activeScreen === 'recipes' && (
          <section id="recipes" aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{language === 'fr' ? 'VOTRE COLLECTION' : 'YOUR COLLECTION'}</p>
              <h1 id="page-title">{text.recipes}</h1>
            </div>
            <div className="welcome-card">
              <div className="welcome-mark" aria-hidden="true">R</div>
              <p className="eyebrow">{language === 'fr' ? 'BIENVENUE DANS RECETTES' : 'WELCOME TO RECETTES'}</p>
              <h2>{text.emptyTitle}</h2>
              <p className="welcome-description">{text.emptyDescription}</p>
              <div className="welcome-actions">
                <button type="button" className="button button-primary" onClick={() => setActiveScreen('new-recipe')}>
                  <span aria-hidden="true">＋</span>
                  {text.addRecipe}
                </button>
                <button type="button" className="button button-secondary" onClick={() => setActiveScreen('new-event')}>
                  {text.planEvent}
                  <span aria-hidden="true">→</span>
                </button>
              </div>
              <p className="local-notice">
                <span aria-hidden="true">◈</span>
                {text.localNotice}
              </p>
            </div>
            <p className="empty-list-label">{text.noRecipes}</p>
          </section>
        )}

        {activeScreen === 'new-recipe' && (
          <section aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{text.recipes}</p>
              <h1 id="page-title">{text.recipeEntryTitle}</h1>
            </div>
            <div className="section-empty">
              <p>{text.recipeEntryDescription}</p>
              <button type="button" className="button button-secondary" onClick={() => setActiveScreen('recipes')}>
                {text.backToRecipes}
              </button>
            </div>
          </section>
        )}

        {activeScreen === 'events' && (
          <section aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{language === 'fr' ? 'VOS PROJETS' : 'YOUR PLANS'}</p>
              <h1 id="page-title">{text.events}</h1>
            </div>
            <div className="section-empty">
              <div className="section-icon" aria-hidden="true">◇</div>
              <h2>{text.eventsTitle}</h2>
              <p>{text.eventsDescription}</p>
              <button type="button" className="button button-secondary" onClick={() => setActiveScreen('new-event')}>
                {text.planEvent}
              </button>
              <p className="local-notice">{text.localNotice}</p>
            </div>
          </section>
        )}

        {activeScreen === 'new-event' && (
          <section aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{text.events}</p>
              <h1 id="page-title">{text.eventEntryTitle}</h1>
            </div>
            <div className="section-empty">
              <p>{text.eventEntryDescription}</p>
              <button type="button" className="button button-secondary" onClick={() => setActiveScreen('events')}>
                {text.backToEvents}
              </button>
            </div>
          </section>
        )}

        {activeScreen === 'settings' && (
          <section aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{language === 'fr' ? 'PRÉFÉRENCES' : 'PREFERENCES'}</p>
              <h1 id="page-title">{text.settings}</h1>
            </div>
            <div className="settings-panel">
              <label>
                <span>{text.language}</span>
                <select
                  aria-label={text.language}
                  value={settings.languagePreference}
                  onChange={(event) => {
                    const nextSettings = { ...settings, languagePreference: event.target.value as Settings['languagePreference'] }
                    void invoke('save_settings', nextSettings)
                      .then(() => setSettings(nextSettings))
                      .catch(() => setError(text.saveError))
                  }}
                >
                  <option value="system">{text.systemLanguage}</option>
                  <option value="en">{text.english}</option>
                  <option value="fr">{text.french}</option>
                </select>
              </label>
              <label>
                <span>{text.theme}</span>
                <select
                  aria-label={text.theme}
                  value={settings.themePreference}
                  onChange={(event) => {
                    const nextSettings = { ...settings, themePreference: event.target.value as Theme }
                    void invoke('save_settings', nextSettings)
                      .then(() => setSettings(nextSettings))
                      .catch(() => setError(text.saveError))
                  }}
                >
                  <option value="system">{text.systemTheme}</option>
                  <option value="light">{text.lightTheme}</option>
                  <option value="dark">{text.darkTheme}</option>
                </select>
              </label>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

export default App
