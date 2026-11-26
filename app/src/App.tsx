import { type FormEvent, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import './App.css'

type Language = 'en' | 'fr'
type Theme = 'system' | 'light' | 'dark'
type Screen = 'recipes' | 'events' | 'settings' | 'new-recipe' | 'new-event'

type Settings = {
  languagePreference: 'system' | Language
  themePreference: Theme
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
  isComplete: boolean
}

type RecipeDraft = {
  id: number | null
  title: string
  description: string
  yield: string
  prepTimeMinutes: string
  cookTimeMinutes: string
  steps: string
  tags: string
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
    editRecipe: 'Edit recipe',
    title: 'Title',
    titleRequired: 'Enter a recipe title.',
    description: 'Description',
    yield: 'Yield (servings)',
    servings: 'servings',
    prepTimeLabel: 'Prep',
    cookTimeLabel: 'Cook',
    minutesShort: 'min',
    preparationTime: 'Preparation time (minutes)',
    cookingTime: 'Cooking time (minutes)',
    preparationSteps: 'Preparation steps (one per line)',
    tags: 'Tags (comma-separated)',
    saveRecipe: 'Save recipe',
    cancel: 'Cancel',
    incomplete: 'Incomplete',
    complete: 'Complete',
    searchRecipes: 'Search recipes',
    noSearchResults: 'No recipes match your search.',
    loadRecipesError: 'The recipe library could not be loaded.',
    saveRecipeError: 'The recipe could not be saved.',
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
    editRecipe: 'Modifier la recette',
    title: 'Titre',
    titleRequired: 'Saisissez un titre de recette.',
    description: 'Description',
    yield: 'Rendement (parts)',
    servings: 'parts',
    prepTimeLabel: 'Préparation',
    cookTimeLabel: 'Cuisson',
    minutesShort: 'min',
    preparationTime: 'Préparation (minutes)',
    cookingTime: 'Cuisson (minutes)',
    preparationSteps: 'Étapes de préparation (une par ligne)',
    tags: 'Mots-clés (séparés par des virgules)',
    saveRecipe: 'Enregistrer la recette',
    cancel: 'Annuler',
    incomplete: 'Incomplète',
    complete: 'Complète',
    searchRecipes: 'Rechercher des recettes',
    noSearchResults: 'Aucune recette ne correspond à votre recherche.',
    loadRecipesError: 'La bibliothèque de recettes n’a pas pu être chargée.',
    saveRecipeError: 'La recette n’a pas pu être enregistrée.',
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
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [recipeSearch, setRecipeSearch] = useState('')
  const [recipeDraft, setRecipeDraft] = useState<RecipeDraft | null>(null)
  const [recipeError, setRecipeError] = useState<string | null>(null)
  const [savingRecipe, setSavingRecipe] = useState(false)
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
    let active = true
    invoke<Recipe[]>('list_recipes')
      .then((loadedRecipes) => {
        if (active) setRecipes(loadedRecipes)
      })
      .catch(() => {
        if (active) setError(copy[getSystemLanguage()].loadRecipesError)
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
  const filteredRecipes = [...recipes]
    .sort((left, right) => left.title.localeCompare(right.title, language, { sensitivity: 'base' }))
    .filter((recipe) =>
      recipe.title.toLocaleLowerCase().includes(recipeSearch.trim().toLocaleLowerCase()),
    )

  function openRecipeForm(recipe?: Recipe) {
    setRecipeError(null)
    setRecipeDraft(recipe
      ? {
          id: recipe.id,
          title: recipe.title,
          description: recipe.description ?? '',
          yield: recipe.yield?.toString() ?? '',
          prepTimeMinutes: recipe.prepTimeMinutes?.toString() ?? '',
          cookTimeMinutes: recipe.cookTimeMinutes?.toString() ?? '',
          steps: recipe.steps.join('\n'),
          tags: recipe.tags.join(', '),
        }
      : {
          id: null,
          title: '',
          description: '',
          yield: '',
          prepTimeMinutes: '',
          cookTimeMinutes: '',
          steps: '',
          tags: '',
        })
    setActiveScreen('new-recipe')
  }

  async function handleSaveRecipe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!recipeDraft) return
    if (!recipeDraft.title.trim()) {
      setRecipeError(text.titleRequired)
      return
    }

    setSavingRecipe(true)
    setRecipeError(null)
    const optionalNumber = (value: string) => value === '' ? null : Number(value)
    try {
      const savedRecipe = await invoke<Recipe>('save_recipe', {
        recipe: {
          ...recipeDraft,
          description: recipeDraft.description || null,
          yield: optionalNumber(recipeDraft.yield),
          prepTimeMinutes: optionalNumber(recipeDraft.prepTimeMinutes),
          cookTimeMinutes: optionalNumber(recipeDraft.cookTimeMinutes),
          steps: recipeDraft.steps.split('\n').map((step) => step.trim()).filter(Boolean),
          tags: recipeDraft.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
        },
      })
      setRecipes((current) => {
        const updated = current.filter((recipe) => recipe.id !== savedRecipe.id)
        updated.push(savedRecipe)
        return updated
      })
      setRecipeSearch('')
      setRecipeDraft(null)
      setActiveScreen('recipes')
    } catch {
      setRecipeError(text.saveRecipeError)
    } finally {
      setSavingRecipe(false)
    }
  }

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
            {recipes.length === 0 && (
            <div className="welcome-card">
              <div className="welcome-mark" aria-hidden="true">R</div>
              <p className="eyebrow">{language === 'fr' ? 'BIENVENUE DANS RECETTES' : 'WELCOME TO RECETTES'}</p>
              <h2>{text.emptyTitle}</h2>
              <p className="welcome-description">{text.emptyDescription}</p>
              <div className="welcome-actions">
                <button type="button" className="button button-primary" onClick={() => openRecipeForm()}>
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
            )}
            {recipes.length === 0 && <p className="empty-list-label">{text.noRecipes}</p>}
            {recipes.length > 0 && (
              <RecipeList
                recipes={filteredRecipes}
                search={recipeSearch}
                text={text}
                onSearchChange={setRecipeSearch}
                onAdd={() => openRecipeForm()}
                onEdit={openRecipeForm}
              />
            )}
          </section>
        )}

        {activeScreen === 'new-recipe' && (
          <section aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{text.recipes}</p>
              <h1 id="page-title">{recipeDraft?.id ? text.editRecipe : text.recipeEntryTitle}</h1>
            </div>
            {recipeDraft && (
              <form className="recipe-form" onSubmit={handleSaveRecipe}>
                <label>
                  <span>{text.title}</span>
                  <input
                    autoFocus
                    required
                    value={recipeDraft.title}
                    onChange={(event) => setRecipeDraft({ ...recipeDraft, title: event.target.value })}
                  />
                </label>
                <label>
                  <span>{text.description}</span>
                  <textarea
                    rows={3}
                    value={recipeDraft.description}
                    onChange={(event) => setRecipeDraft({ ...recipeDraft, description: event.target.value })}
                  />
                </label>
                <div className="recipe-form-grid">
                  <label>
                    <span>{text.yield}</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={recipeDraft.yield}
                      onChange={(event) => setRecipeDraft({ ...recipeDraft, yield: event.target.value })}
                    />
                  </label>
                  <label>
                    <span>{text.preparationTime}</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={recipeDraft.prepTimeMinutes}
                      onChange={(event) => setRecipeDraft({ ...recipeDraft, prepTimeMinutes: event.target.value })}
                    />
                  </label>
                  <label>
                    <span>{text.cookingTime}</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={recipeDraft.cookTimeMinutes}
                      onChange={(event) => setRecipeDraft({ ...recipeDraft, cookTimeMinutes: event.target.value })}
                    />
                  </label>
                </div>
                <label>
                  <span>{text.preparationSteps}</span>
                  <textarea
                    rows={5}
                    value={recipeDraft.steps}
                    onChange={(event) => setRecipeDraft({ ...recipeDraft, steps: event.target.value })}
                  />
                </label>
                <label>
                  <span>{text.tags}</span>
                  <input
                    value={recipeDraft.tags}
                    onChange={(event) => setRecipeDraft({ ...recipeDraft, tags: event.target.value })}
                  />
                </label>
                {recipeError && <p className="recipe-error" role="alert">{recipeError}</p>}
                <div className="recipe-form-actions">
                  <button type="submit" className="button button-primary" disabled={savingRecipe}>
                    {text.saveRecipe}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => {
                      setRecipeDraft(null)
                      setActiveScreen('recipes')
                    }}
                  >
                    {text.cancel}
                  </button>
                </div>
              </form>
            )}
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

type RecipeListText = (typeof copy)[Language]

function RecipeList({
  recipes,
  search,
  text,
  onSearchChange,
  onAdd,
  onEdit,
}: {
  recipes: Recipe[]
  search: string
  text: RecipeListText
  onSearchChange: (value: string) => void
  onAdd: () => void
  onEdit: (recipe?: Recipe) => void
}) {
  return (
    <div className="recipe-library">
      <div className="recipe-library-toolbar">
        <label className="recipe-search">
          <span>{text.searchRecipes}</span>
          <input
            type="search"
            aria-label={text.searchRecipes}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </label>
        <button type="button" className="button button-primary" onClick={onAdd}>
          {text.addRecipe}
        </button>
      </div>
      {recipes.length === 0 ? (
        <p className="recipe-no-results">{text.noSearchResults}</p>
      ) : (
        <div className="recipe-cards">
          {recipes.map((recipe) => (
            <article className="recipe-card" key={recipe.id}>
              <div className="recipe-card-heading">
                <div>
                  <h2>{recipe.title}</h2>
                  <p className={recipe.isComplete ? 'recipe-status' : 'recipe-status incomplete'}>
                    {recipe.isComplete ? text.complete : text.incomplete}
                  </p>
                </div>
                <button type="button" className="button button-secondary" onClick={() => onEdit(recipe)}>
                  {text.editRecipe}
                </button>
              </div>
              {recipe.description && <p className="recipe-description">{recipe.description}</p>}
              {(recipe.yield !== null || recipe.prepTimeMinutes !== null || recipe.cookTimeMinutes !== null) && (
                <p className="recipe-facts">
                  {recipe.yield !== null && <span>{recipe.yield} {text.servings}</span>}
                  {recipe.prepTimeMinutes !== null && (
                    <span>{text.prepTimeLabel}: {recipe.prepTimeMinutes} {text.minutesShort}</span>
                  )}
                  {recipe.cookTimeMinutes !== null && (
                    <span>{text.cookTimeLabel}: {recipe.cookTimeMinutes} {text.minutesShort}</span>
                  )}
                </p>
              )}
              {recipe.steps.length > 0 && (
                <ol className="recipe-steps" aria-label={text.preparationSteps}>
                  {recipe.steps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}
                </ol>
              )}
              {recipe.tags.length > 0 && (
                <ul className="recipe-tags" aria-label={text.tags}>
                  {recipe.tags.map((tag, index) => <li key={`${tag}-${index}`}>{tag}</li>)}
                </ul>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export default App
