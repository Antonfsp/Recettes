import { type FormEvent, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import './App.css'

type Language = 'en' | 'fr'
type Theme = 'system' | 'light' | 'dark'
type Screen = 'recipes' | 'ingredients' | 'events' | 'archived' | 'settings' | 'new-recipe' | 'new-event'

type Settings = {
  languagePreference: 'system' | Language
  themePreference: Theme
}

type Ingredient = {
  id: number
  name: string
  isArchived: boolean
}

type IngredientUnitKind = 'mass' | 'volume' | 'builtInCount' | 'customCount'

type IngredientUnit = {
  kind: IngredientUnitKind
  value: string
}

type RecipeIngredientLineInput = {
  ingredientId: number
  quantity: string | null
  qualitativeAmount: string | null
  unit: IngredientUnit | null
  ingredientName?: string
  ingredientArchived?: boolean
}

type RecipeIngredientLine = RecipeIngredientLineInput & {
  position: number
  ingredient: Ingredient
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

type ArchivedRecipe = {
  recipe: Recipe
  referenceCount: number
}

type ArchivedIngredient = {
  ingredient: Ingredient
  referenceCount: number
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
  ingredientLines: RecipeIngredientLineInput[]
}

type EventRecipeEntryInput = {
  id: number | null
  recipeId: number | null
  guestCount: string
  position: number
  recipeTitle?: string
}

type EventCourse = {
  id: number | null
  name: string
  guestCount: string
  position: number
  entries: EventRecipeEntryInput[]
}

type EventMealService = {
  id: number | null
  name: string
  dateTime: string
  guestCount: string
  position: number
  courses: EventCourse[]
}

type EventDraft = {
  id: number | null
  name: string
  guestCount: string
  mealServices: EventMealService[]
}

type ScaledIngredientLine = {
  position: number
  ingredient: Ingredient
  displayQuantity: string | null
  qualitativeAmount: string | null
  unit: IngredientUnit | null
}

type EventPlan = {
  id: number
  name: string
  guestCount: number
  dateRange: { start: string; end: string } | null
  mealServices: Array<{
    id: number
    name: string
    dateTime: string | null
    guestCount: number | null
    effectiveGuestCount: number
    position: number
    courses: Array<{
      id: number
      name: string
      guestCount: number | null
      effectiveGuestCount: number
      position: number
      entries: Array<{
        id: number
        recipeId: number
        recipeTitle: string
        guestCount: number | null
        effectiveGuestCount: number
        position: number
        ingredientLines: ScaledIngredientLine[]
      }>
    }>
  }>
}

function eventMatchesSearch(event: EventPlan, search: string): boolean {
  const query = search.trim().toLowerCase()
  if (!query) return true
  const names = [
    event.name,
    ...event.mealServices.flatMap((service) => [
      service.name,
      ...service.courses.flatMap((course) => [
        course.name,
        ...course.entries.map((entry) => entry.recipeTitle),
      ]),
    ]),
  ]
  return names.some((name) => name.toLowerCase().includes(query))
}

const copy = {
  en: {
    recipes: 'Recipes',
    ingredients: 'Ingredients',
    events: 'Events',
    archived: 'Archived',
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
    searchEvents: 'Search Events',
    searchEventsPlaceholder: 'Event, meal service, Course, or Recipe',
    noEventSearchResults: 'No Events match your search.',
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
    exportPdf: 'Export PDF',
    exportPdfError: 'The PDF could not be exported.',
    openRecipeDetails: 'Open recipe details',
    closeRecipeDetails: 'Close recipe details',
    preparationHeading: 'Preparation',
    exportPdfSuccess: 'PDF exported to',
    cancel: 'Cancel',
    incomplete: 'Incomplete',
    complete: 'Complete',
    searchRecipes: 'Search recipes',
    noSearchResults: 'No recipes match your search.',
    loadRecipesError: 'The recipe library could not be loaded.',
    saveRecipeError: 'The recipe could not be saved.',
    recipeInUseError: 'A Recipe used by an Event must keep a yield and at least one ingredient line.',
    ingredientName: 'Ingredient name',
    ingredientNameRequired: 'Enter an Ingredient name.',
    newIngredientName: 'New ingredient name',
    addIngredient: 'Add ingredient',
    createAndUse: 'Create and use',
    renameIngredient: 'Rename',
    saveIngredient: 'Save ingredient',
    loadIngredientsError: 'The Ingredient catalog could not be loaded.',
    saveIngredientError: 'The Ingredient could not be saved.',
    addIngredientLine: 'Add ingredient line',
    editIngredientLine: 'Edit line',
    updateIngredientLine: 'Update ingredient line',
    ingredientLines: 'Recipe ingredient lines',
    chooseIngredient: 'Choose an ingredient',
    amountType: 'Amount type',
    numericAmount: 'Numeric',
    qualitative: 'Qualitative',
    quantity: 'Quantity',
    qualitativeAmount: 'Qualitative amount',
    qualitativeRequired: 'Enter a qualitative amount.',
    quantityRequired: 'Enter a valid decimal quantity.',
    customUnitRequired: 'Enter a custom count unit.',
    unitRequired: 'Choose a valid unit.',
    unit: 'Unit',
    massUnits: 'Mass',
    volumeUnits: 'Volume',
    countUnits: 'Count',
    customCountUnit: 'Custom count unit',
    moveUp: 'Move up',
    moveDown: 'Move down',
    remove: 'Remove',
    eventEntryTitle: 'Plan an event',
    eventEntryDescription: 'Create an Event plan with Meal services and Courses.',
    backToRecipes: 'Back to recipes',
    backToEvents: 'Back to events',
    eventName: 'Event name',
    eventNameRequired: 'Enter an Event name.',
    defaultGuestCount: 'Default guests',
    guestCountRequired: 'Enter a positive whole-number guest count.',
    addMealService: 'Add Meal service',
    mealServiceName: 'Meal-service name',
    mealServiceDateTime: 'Date and time',
    mealServiceGuestCount: 'Meal-service guest count',
    addCourse: 'Add Course',
    courseName: 'Course name',
    courseGuestCount: 'Course guest count',
    recipe: 'Recipe',
    addRecipeToCourse: 'Add recipe to Course',
    recipeEntries: 'Recipe entries',
    recipeEntryGuestCount: 'Recipe-entry guest count',
    scaledIngredients: 'Scaled ingredients',
    exportEventRecipePdf: 'Export Recipe PDF',
    exportEventPdf: 'Export Event PDF',
    noEligibleRecipes: 'Complete a Recipe before adding it to an Event.',
    saveEvent: 'Save Event',
    deleteEvent: 'Delete Event',
    deleteEventConfirmation: 'Delete this Event and its plan?',
    noEvents: 'No Events yet',
    mealServicesShort: 'meal services',
    upcomingEvents: 'Upcoming',
    pastEvents: 'Past',
    undatedEvents: 'Undated',
    saveEventError: 'The Event could not be saved.',
    archiveRecipes: 'Archived Recipes',
    archiveIngredients: 'Archived Ingredients',
    archive: 'Archive',
    restore: 'Restore',
    deletePermanently: 'Delete permanently',
    noArchivedItems: 'No archived items.',
    referencedItem: 'In use; permanent deletion is unavailable.',
    deleteArchivedConfirmation: 'Permanently delete this archived item? This cannot be undone.',
    archivedLoadError: 'Archived items could not be loaded.',
    archivedActionError: 'The archived item could not be updated.',
    backupLibrary: 'Back up library',
    restoreLibrary: 'Restore library',
    restoreConfirmation: 'Replace the current library with this backup? This cannot be undone.',
    backupError: 'The library backup could not be saved.',
    restoreError: 'The library backup could not be restored.',
    restoreSuccess: 'Library restored.',
  },
  fr: {
    recipes: 'Recettes',
    ingredients: 'Ingrédients',
    events: 'Événements',
    archived: 'Archivées',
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
    searchEvents: 'Rechercher des événements',
    searchEventsPlaceholder: 'Événement, repas, cours ou recette',
    noEventSearchResults: 'Aucun événement ne correspond à la recherche.',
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
    openRecipeDetails: 'Ouvrir les détails de la recette',
    closeRecipeDetails: 'Fermer les détails de la recette',
    preparationHeading: 'Préparation',
    saveRecipe: 'Enregistrer la recette',
    exportPdf: 'Exporter en PDF',
    exportPdfError: 'Le PDF n’a pas pu être exporté.',
    exportPdfSuccess: 'PDF exporté vers',
    cancel: 'Annuler',
    incomplete: 'Incomplète',
    complete: 'Complète',
    searchRecipes: 'Rechercher des recettes',
    noSearchResults: 'Aucune recette ne correspond à votre recherche.',
    loadRecipesError: 'La bibliothèque de recettes n’a pas pu être chargée.',
    saveRecipeError: 'La recette n’a pas pu être enregistrée.',
    recipeInUseError: 'Une recette utilisée par un événement doit garder un rendement et au moins un ingrédient.',
    ingredientName: 'Nom de l’ingrédient',
    ingredientNameRequired: 'Saisissez un nom d’ingrédient.',
    newIngredientName: 'Nom du nouvel ingrédient',
    addIngredient: 'Ajouter un ingrédient',
    createAndUse: 'Créer et utiliser',
    renameIngredient: 'Renommer',
    saveIngredient: 'Enregistrer l’ingrédient',
    loadIngredientsError: 'Le catalogue d’ingrédients n’a pas pu être chargé.',
    saveIngredientError: 'L’ingrédient n’a pas pu être enregistré.',
    addIngredientLine: 'Ajouter à la recette',
    editIngredientLine: 'Modifier la ligne',
    updateIngredientLine: 'Enregistrer la ligne',
    ingredientLines: 'Ingrédients de la recette',
    chooseIngredient: 'Choisir un ingrédient',
    amountType: 'Type de quantité',
    numericAmount: 'Numérique',
    qualitative: 'Qualitative',
    quantity: 'Quantité',
    qualitativeAmount: 'Quantité qualitative',
    qualitativeRequired: 'Saisissez une quantité qualitative.',
    quantityRequired: 'Saisissez une quantité décimale valide.',
    customUnitRequired: 'Saisissez une unité de comptage personnalisée.',
    unitRequired: 'Choisissez une unité valide.',
    unit: 'Unité',
    massUnits: 'Masse',
    volumeUnits: 'Volume',
    countUnits: 'Comptage',
    customCountUnit: 'Unité personnalisée',
    moveUp: 'Monter',
    moveDown: 'Descendre',
    remove: 'Retirer',
    eventEntryTitle: 'Planifier un événement',
    eventEntryDescription: 'Créez un plan d’événement avec des services et des cours.',
    backToRecipes: 'Retour aux recettes',
    backToEvents: 'Retour aux événements',
    eventName: 'Nom de l’événement',
    eventNameRequired: 'Saisissez un nom d’événement.',
    defaultGuestCount: 'Invités par défaut',
    guestCountRequired: 'Saisissez un nombre entier positif d’invités.',
    addMealService: 'Ajouter un service',
    mealServiceName: 'Nom du service',
    mealServiceDateTime: 'Date et heure',
    mealServiceGuestCount: 'Invités du service',
    addCourse: 'Ajouter un cours',
    courseName: 'Nom du cours',
    courseGuestCount: 'Invités du cours',
    recipe: 'Recette',
    addRecipeToCourse: 'Ajouter la recette au cours',
    recipeEntries: 'Entrées de recette',
    recipeEntryGuestCount: 'Invités de la recette',
    scaledIngredients: 'Ingrédients ajustés',
    exportEventRecipePdf: 'Exporter la recette en PDF',
    exportEventPdf: 'Exporter l’événement en PDF',
    noEligibleRecipes: 'Complétez une recette avant de l’ajouter à un événement.',
    saveEvent: 'Enregistrer l’événement',
    deleteEvent: 'Supprimer l’événement',
    deleteEventConfirmation: 'Supprimer cet événement et son plan ?',
    noEvents: 'Aucun événement pour le moment',
    mealServicesShort: 'repas',
    upcomingEvents: 'À venir',
    pastEvents: 'Passés',
    undatedEvents: 'Sans date',
    saveEventError: 'L’événement n’a pas pu être enregistré.',
    archiveRecipes: 'Recettes archivées',
    archiveIngredients: 'Ingrédients archivés',
    archive: 'Archiver',
    restore: 'Restaurer',
    deletePermanently: 'Supprimer définitivement',
    noArchivedItems: 'Aucun élément archivé.',
    referencedItem: 'Utilisé ; suppression définitive indisponible.',
    deleteArchivedConfirmation: 'Supprimer définitivement cet élément archivé ? Cette action est irréversible.',
    archivedLoadError: 'Les éléments archivés n’ont pas pu être chargés.',
    archivedActionError: 'L’élément archivé n’a pas pu être modifié.',
    backupLibrary: 'Sauvegarder la bibliothèque',
    restoreLibrary: 'Restaurer la bibliothèque',
    restoreConfirmation: 'Remplacer la bibliothèque actuelle par cette sauvegarde ? Cette action est irréversible.',
    backupError: 'La sauvegarde de la bibliothèque n’a pas pu être enregistrée.',
    restoreError: 'La sauvegarde de la bibliothèque n’a pas pu être restaurée.',
    restoreSuccess: 'Bibliothèque restaurée.',
  },
} satisfies Record<Language, Record<string, string>>

function getSystemLanguage(): Language {
  return navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en'
}

function exportErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return `${fallback} ${error.message}`
  const message = String(error).trim()
  return message ? `${fallback} ${message}` : fallback
}

function isIngredientUnitKind(value: string | undefined): value is IngredientUnitKind {
  return value === 'mass' || value === 'volume' || value === 'builtInCount' || value === 'customCount'
}

function App() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [ingredients, setIngredients] = useState<Ingredient[]>([])
  const [archivedRecipes, setArchivedRecipes] = useState<ArchivedRecipe[]>([])
  const [archivedIngredients, setArchivedIngredients] = useState<ArchivedIngredient[]>([])
  const [recipeSearch, setRecipeSearch] = useState('')
  const [eventSearch, setEventSearch] = useState('')
  const [recipeDraft, setRecipeDraft] = useState<RecipeDraft | null>(null)
  const [events, setEvents] = useState<EventPlan[]>([])
  const [eventDraft, setEventDraft] = useState<EventDraft | null>(null)
  const [eventError, setEventError] = useState<string | null>(null)
  const [recipeError, setRecipeError] = useState<string | null>(null)
  const [ingredientName, setIngredientName] = useState('')
  const [editingIngredientId, setEditingIngredientId] = useState<number | null>(null)
  const [editingIngredientName, setEditingIngredientName] = useState('')
  const [ingredientError, setIngredientError] = useState<string | null>(null)
  const [archivedError, setArchivedError] = useState<string | null>(null)
  const [savingRecipe, setSavingRecipe] = useState(false)
  const [activeScreen, setActiveScreen] = useState<Screen>('recipes')
  const [systemDark, setSystemDark] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [libraryStatus, setLibraryStatus] = useState<string | null>(null)
  const [exportStatus, setExportStatus] = useState<string | null>(null)
  const [libraryReloadCounter, setLibraryReloadCounter] = useState(0)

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
  }, [libraryReloadCounter])

  useEffect(() => {
    let active = true
    invoke<Recipe[]>('list_recipes', { query: recipeSearch.trim() || null })
      .then((loadedRecipes) => {
        if (active) setRecipes(loadedRecipes)
      })
      .catch(() => {
        if (active) setError(copy[getSystemLanguage()].loadRecipesError)
      })

    return () => {
      active = false
    }
  }, [recipeSearch, libraryReloadCounter])

  useEffect(() => {
    let active = true
    invoke<Ingredient[]>('list_ingredients')
      .then((loadedIngredients) => {
        if (active) setIngredients(loadedIngredients)
      })
      .catch(() => {
        if (active) setError(copy[getSystemLanguage()].loadIngredientsError)
      })

    return () => {
      active = false
    }
  }, [libraryReloadCounter])

  useEffect(() => {
    if (activeScreen !== 'events') return
    let active = true
    invoke<EventPlan[]>('list_events')
      .then((loadedEvents) => {
        if (active) setEvents(loadedEvents)
      })
      .catch(() => {
        if (active) setEventError(copy[getSystemLanguage()].saveEventError)
      })
    return () => {
      active = false
    }
  }, [activeScreen, libraryReloadCounter])

  useEffect(() => {
    if (activeScreen !== 'archived') return
    let active = true
    Promise.all([
      invoke<ArchivedRecipe[]>('list_archived_recipes', { query: null }),
      invoke<ArchivedIngredient[]>('list_archived_ingredients'),
    ])
      .then(([loadedRecipes, loadedIngredients]) => {
        if (active) {
          setArchivedRecipes(loadedRecipes)
          setArchivedIngredients(loadedIngredients)
          setArchivedError(null)
        }
      })
      .catch(() => {
        if (active) setArchivedError(copy[getSystemLanguage()].archivedLoadError)
      })
    return () => {
      active = false
    }
  }, [activeScreen, libraryReloadCounter])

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
  const matchingEvents = events.filter((event) => eventMatchesSearch(event, eventSearch))
  const displayedRecipes = recipeSearch.trim()
    ? recipes
    : [...recipes].sort((left, right) =>
        left.title.localeCompare(right.title, language, { sensitivity: 'base' }),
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
          ingredientLines: recipe.ingredientLines.map((line) => ({
            ingredientId: line.ingredient.id,
            quantity: line.quantity,
            qualitativeAmount: line.qualitativeAmount,
            unit: line.unit,
            ingredientName: line.ingredient.name,
            ingredientArchived: line.ingredient.isArchived,
          })),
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
          ingredientLines: [],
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
          ingredientLines: recipeDraft.ingredientLines.map(
            ({ ingredientName: _ingredientName, ingredientArchived: _ingredientArchived, ...line }) =>
              line,
          ),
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
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : String(saveError)
      setRecipeError(
        message.includes('used by an Event') ? text.recipeInUseError : text.saveRecipeError,
      )
    } finally {
      setSavingRecipe(false)
    }
  }

  function openEventForm(event?: EventPlan) {
    setEventError(null)
    setEventDraft(event
      ? {
          id: event.id,
          name: event.name,
          guestCount: event.guestCount.toString(),
          mealServices: event.mealServices.map((service) => ({
            id: service.id,
            name: service.name,
            dateTime: service.dateTime ?? '',
            guestCount: service.guestCount?.toString() ?? '',
            position: service.position,
            courses: service.courses.map((course) => ({
              id: course.id,
              name: course.name,
              guestCount: course.guestCount?.toString() ?? '',
              position: course.position,
              entries: course.entries.map((entry) => ({
                id: entry.id,
                recipeId: entry.recipeId,
                guestCount: entry.guestCount?.toString() ?? '',
                position: entry.position,
                recipeTitle: entry.recipeTitle,
              })),
            })),
          })),
        }
      : { id: null, name: '', guestCount: '1', mealServices: [] })
    setActiveScreen('new-event')
  }

  async function handleSaveEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!eventDraft) return
    if (!eventDraft.name.trim()) {
      setEventError(text.eventNameRequired)
      return
    }
    const guestCount = Number(eventDraft.guestCount)
    if (!Number.isInteger(guestCount) || guestCount <= 0) {
      setEventError(text.guestCountRequired)
      return
    }
    for (const service of eventDraft.mealServices) {
      for (const course of service.courses) {
        for (const entry of course.entries) {
          if (entry.recipeId === null) {
            setEventError(text.noEligibleRecipes)
            return
          }
          if (
            entry.guestCount !== '' &&
            (!Number.isInteger(Number(entry.guestCount)) || Number(entry.guestCount) <= 0)
          ) {
            setEventError(text.guestCountRequired)
            return
          }
        }
      }
    }
    try {
      const saved = await invoke<EventPlan>('save_event', {
        event: {
          id: eventDraft.id,
          name: eventDraft.name,
          guestCount,
          mealServices: eventDraft.mealServices.map((service) => ({
            id: service.id,
            name: service.name,
            dateTime: service.dateTime || null,
            guestCount: service.guestCount ? Number(service.guestCount) : null,
            position: service.position,
            courses: service.courses.map((course) => ({
              id: course.id,
              name: course.name,
              guestCount: course.guestCount ? Number(course.guestCount) : null,
              position: course.position,
              entries: course.entries.map((entry) => ({
                id: entry.id,
                recipeId: entry.recipeId,
                guestCount: entry.guestCount === '' ? null : Number(entry.guestCount),
                position: entry.position,
              })),
            })),
          })),
        },
      })
      setEvents((current) => [...current.filter((item) => item.id !== saved.id), saved])
      setEventDraft(null)
      setEventError(null)
      setActiveScreen('events')
    } catch {
      setEventError(text.saveEventError)
    }
  }

  async function handleDeleteEvent(eventId: number) {
    if (!window.confirm(text.deleteEventConfirmation)) return
    await invoke('delete_event', { id: eventId })
    setEvents((current) => current.filter((event) => event.id !== eventId))
  }

  function updateCourse(
    serviceIndex: number,
    courseIndex: number,
    update: (course: EventCourse) => EventCourse,
  ) {
    setEventDraft((current) => current && {
      ...current,
      mealServices: current.mealServices.map((service, index) => index === serviceIndex ? {
        ...service,
        courses: service.courses.map((course, coursePosition) =>
          coursePosition === courseIndex ? update(course) : course),
      } : service),
    })
  }

  async function createIngredient(name: string): Promise<Ingredient> {
    const created = await invoke<Ingredient>('create_ingredient', { name })
    setIngredients((current) =>
      [...current, created].sort((left, right) =>
        left.name.localeCompare(right.name, language, { sensitivity: 'base' }),
      ),
    )
    return created
  }

  async function handleAddIngredient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIngredientError(null)
    try {
      await createIngredient(ingredientName)
      setIngredientName('')
    } catch {
      setIngredientError(text.saveIngredientError)
    }
  }

  async function handleRenameIngredient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editingIngredientId === null) return
    setIngredientError(null)
    let renamed: Ingredient
    try {
      renamed = await invoke<Ingredient>('rename_ingredient', {
        id: editingIngredientId,
        name: editingIngredientName,
      })
    } catch {
      setIngredientError(text.saveIngredientError)
      return
    }

    setIngredients((current) =>
      current
        .map((ingredient) => ingredient.id === renamed.id ? renamed : ingredient)
        .sort((left, right) =>
          left.name.localeCompare(right.name, language, { sensitivity: 'base' }),
        ),
    )
    setEditingIngredientId(null)
    try {
      const loadedRecipes = await invoke<Recipe[]>('list_recipes', {
        query: recipeSearch.trim() || null,
      })
      setRecipes(loadedRecipes)
    } catch {
      setError(text.loadRecipesError)
    }
  }

  async function archiveRecipe(id: number) {
    setArchivedError(null)
    try {
      await invoke('archive_recipe', { id })
      setRecipes((current) => current.filter((recipe) => recipe.id !== id))
    } catch {
      setArchivedError(text.archivedActionError)
    }
  }

  async function archiveIngredient(id: number) {
    setArchivedError(null)
    try {
      await invoke('archive_ingredient', { id })
      setIngredients((current) => current.filter((ingredient) => ingredient.id !== id))
    } catch {
      setArchivedError(text.archivedActionError)
    }
  }

  async function restoreRecipe(item: ArchivedRecipe) {
    setArchivedError(null)
    try {
      await invoke<Recipe>('restore_recipe', { id: item.recipe.id })
      setArchivedRecipes((current) => current.filter(({ recipe }) => recipe.id !== item.recipe.id))
      const loadedRecipes = await invoke<Recipe[]>('list_recipes', {
        query: recipeSearch.trim() || null,
      })
      setRecipes(loadedRecipes)
    } catch {
      setArchivedError(text.archivedActionError)
    }
  }

  async function restoreIngredient(item: ArchivedIngredient) {
    setArchivedError(null)
    try {
      const ingredient = await invoke<Ingredient>('restore_ingredient', { id: item.ingredient.id })
      setArchivedIngredients((current) =>
        current.filter(({ ingredient: archived }) => archived.id !== item.ingredient.id),
      )
      setIngredients((current) =>
        [...current, ingredient].sort((left, right) =>
          left.name.localeCompare(right.name, language, { sensitivity: 'base' }),
        ),
      )
    } catch {
      setArchivedError(text.archivedActionError)
    }
  }

  async function deleteArchivedRecipe(item: ArchivedRecipe) {
    if (item.referenceCount > 0 || !window.confirm(text.deleteArchivedConfirmation)) return
    setArchivedError(null)
    try {
      await invoke('delete_archived_recipe', { id: item.recipe.id })
      setArchivedRecipes((current) => current.filter(({ recipe }) => recipe.id !== item.recipe.id))
    } catch {
      setArchivedError(text.archivedActionError)
    }
  }

  async function deleteArchivedIngredient(item: ArchivedIngredient) {
    if (item.referenceCount > 0 || !window.confirm(text.deleteArchivedConfirmation)) return
    setArchivedError(null)
    try {
      await invoke('delete_archived_ingredient', { id: item.ingredient.id })
      setArchivedIngredients((current) =>
        current.filter(({ ingredient }) => ingredient.id !== item.ingredient.id),
      )
    } catch {
      setArchivedError(text.archivedActionError)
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
            className={activeScreen === 'ingredients' ? 'nav-item active' : 'nav-item'}
            aria-current={activeScreen === 'ingredients' ? 'page' : undefined}
            onClick={() => setActiveScreen('ingredients')}
          >
            {text.ingredients}
          </button>
          <button
            type="button"
            className={activeScreen === 'events' || activeScreen === 'new-event' ? 'nav-item active' : 'nav-item'}
            aria-current={activeScreen === 'events' || activeScreen === 'new-event' ? 'page' : undefined}
            onClick={() => setActiveScreen('events')}
          >
            {text.events}
          </button>
          <button
            type="button"
            className={activeScreen === 'archived' ? 'nav-item active' : 'nav-item'}
            aria-current={activeScreen === 'archived' ? 'page' : undefined}
            onClick={() => setActiveScreen('archived')}
          >
            {text.archived}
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
        {exportStatus && (
          <p
            className="recipe-error"
            role={exportStatus.startsWith(text.exportPdfError) ? 'alert' : 'status'}
          >
            {exportStatus}
          </p>
        )}
        {activeScreen === 'recipes' && (
          <section id="recipes" aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{language === 'fr' ? 'VOTRE COLLECTION' : 'YOUR COLLECTION'}</p>
              <h1 id="page-title">{text.recipes}</h1>
            </div>
            {archivedError && <p className="recipe-error" role="alert">{archivedError}</p>}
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
                <button type="button" className="button button-secondary" onClick={() => openEventForm()}>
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
                recipes={displayedRecipes}
                search={recipeSearch}
                text={text}
                language={language}
                onSearchChange={setRecipeSearch}
                onAdd={() => openRecipeForm()}
                onEdit={openRecipeForm}
                onArchive={archiveRecipe}
                onExport={async (recipe) => {
                  setExportStatus(null)
                  try {
                    const outputPath = await save({
                      defaultPath: `${recipe.title}.pdf`,
                      filters: [{ name: 'PDF', extensions: ['pdf'] }],
                    })
                    if (outputPath) {
                      await invoke('export_recipe_pdf', {
                        recipeId: recipe.id,
                        language,
                        outputPath,
                      })
                      setExportStatus(`${text.exportPdfSuccess}: ${outputPath}`)
                    }
                  } catch (exportError) {
                    setExportStatus(exportErrorMessage(exportError, text.exportPdfError))
                  }
                }}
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
                <RecipeIngredientEditor
                  ingredients={ingredients}
                  lines={recipeDraft.ingredientLines}
                  text={text}
                  language={language}
                  onLinesChange={(ingredientLines) =>
                    setRecipeDraft({ ...recipeDraft, ingredientLines })
                  }
                  onCreateIngredient={createIngredient}
                />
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

        {activeScreen === 'ingredients' && (
          <section aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{language === 'fr' ? 'CATALOGUE' : 'CATALOG'}</p>
              <h1 id="page-title">{text.ingredients}</h1>
            </div>
            {archivedError && <p className="recipe-error" role="alert">{archivedError}</p>}
            <form className="ingredient-create-form" onSubmit={handleAddIngredient}>
              <label>
                <span>{text.newIngredientName}</span>
                <input
                  aria-label={text.newIngredientName}
                  required
                  value={ingredientName}
                  onChange={(event) => setIngredientName(event.target.value)}
                />
              </label>
              <button type="submit" className="button button-primary">{text.addIngredient}</button>
            </form>
            {ingredientError && <p className="recipe-error" role="alert">{ingredientError}</p>}
            <ul className="ingredient-catalog">
              {ingredients.map((ingredient) => (
                <li key={ingredient.id}>
                  {editingIngredientId === ingredient.id ? (
                    <form className="ingredient-rename-form" onSubmit={handleRenameIngredient}>
                      <label>
                        <span>{text.ingredientName}</span>
                        <input
                          required
                          value={editingIngredientName}
                          onChange={(event) => setEditingIngredientName(event.target.value)}
                        />
                      </label>
                      <button type="submit" className="button button-primary">{text.saveIngredient}</button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => setEditingIngredientId(null)}
                      >
                        {text.cancel}
                      </button>
                    </form>
                  ) : (
                    <>
                      <span>{ingredient.name}</span>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => {
                          setEditingIngredientId(ingredient.id)
                          setEditingIngredientName(ingredient.name)
                        }}
                      >
                        {text.renameIngredient} {ingredient.name}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-label={`${text.archive} ${ingredient.name}`}
                        onClick={() => archiveIngredient(ingredient.id)}
                      >
                        {text.archive}
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {activeScreen === 'archived' && (
          <section aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{text.archived}</p>
              <h1 id="page-title">{text.archived}</h1>
            </div>
            {archivedError && <p className="recipe-error" role="alert">{archivedError}</p>}
            <section aria-labelledby="archived-recipes-heading">
              <h2 id="archived-recipes-heading">{text.archiveRecipes}</h2>
              {archivedRecipes.length === 0 ? (
                <p>{text.noArchivedItems}</p>
              ) : (
                <ul className="ingredient-catalog">
                  {archivedRecipes.map((item) => (
                    <li key={item.recipe.id}>
                      <span>{item.recipe.title}</span>
                      {item.referenceCount > 0 && <span>{text.referencedItem}</span>}
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-label={`${text.restore} ${item.recipe.title}`}
                        onClick={() => restoreRecipe(item)}
                      >
                        {text.restore}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-label={`${text.deletePermanently} ${item.recipe.title}`}
                        disabled={item.referenceCount > 0}
                        onClick={() => deleteArchivedRecipe(item)}
                      >
                        {text.deletePermanently}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="archived-ingredients-heading">
              <h2 id="archived-ingredients-heading">{text.archiveIngredients}</h2>
              {archivedIngredients.length === 0 ? (
                <p>{text.noArchivedItems}</p>
              ) : (
                <ul className="ingredient-catalog">
                  {archivedIngredients.map((item) => (
                    <li key={item.ingredient.id}>
                      <span>{item.ingredient.name}</span>
                      {item.referenceCount > 0 && <span>{text.referencedItem}</span>}
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-label={`${text.restore} ${item.ingredient.name}`}
                        onClick={() => restoreIngredient(item)}
                      >
                        {text.restore}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-label={`${text.deletePermanently} ${item.ingredient.name}`}
                        disabled={item.referenceCount > 0}
                        onClick={() => deleteArchivedIngredient(item)}
                      >
                        {text.deletePermanently}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </section>
        )}

        {activeScreen === 'events' && (
          <section aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{language === 'fr' ? 'VOS PROJETS' : 'YOUR PLANS'}</p>
              <h1 id="page-title">{text.events}</h1>
            </div>
            {events.length === 0 && !eventSearch.trim() ? (
              <div className="section-empty">
                <div className="section-icon" aria-hidden="true">◇</div>
                <h2>{text.eventsTitle}</h2>
                <p>{text.eventsDescription}</p>
                <button type="button" className="button button-secondary" onClick={() => openEventForm()}>
                  {text.planEvent}
                </button>
                <p className="local-notice">{text.localNotice}</p>
              </div>
            ) : (
              <div className="event-list">
                <div className="event-toolbar">
                  <label className="event-search">
                    <span>{text.searchEvents}</span>
                    <input
                      type="search"
                      aria-label={text.searchEvents}
                      placeholder={text.searchEventsPlaceholder}
                      value={eventSearch}
                      onChange={(change) => setEventSearch(change.target.value)}
                    />
                  </label>
                  <button type="button" className="button button-primary" onClick={() => openEventForm()}>
                    {text.planEvent}
                  </button>
                </div>
                {events.length > 0 && matchingEvents.length === 0 ? (
                  <p className="event-search-empty" role="status">{text.noEventSearchResults}</p>
                ) : (
                <>
                {[
                  {
                    title: text.upcomingEvents,
                    items: matchingEvents
                      .filter((event) => event.dateRange && new Date(event.dateRange.end).getTime() >= Date.now())
                      .sort((left, right) => left.dateRange!.start.localeCompare(right.dateRange!.start)),
                  },
                  {
                    title: text.pastEvents,
                    items: matchingEvents
                      .filter((event) => event.dateRange && new Date(event.dateRange.end).getTime() < Date.now())
                      .sort((left, right) => right.dateRange!.start.localeCompare(left.dateRange!.start)),
                  },
                  {
                    title: text.undatedEvents,
                    items: matchingEvents.filter((event) => !event.dateRange),
                  },
                ].map((group) => group.items.length > 0 && (
                  <section className="event-group" key={group.title}>
                    <h2>{group.title}</h2>
                    <div className="events-timeline">
                    {group.items.map((event) => (
                      <div className="events-timeline-row" key={event.id}>
                        <div className="events-timeline-date">
                          {event.dateRange
                            ? `${event.dateRange.start}${event.dateRange.start !== event.dateRange.end ? ` – ${event.dateRange.end}` : ''}`
                            : text.undatedEvents}
                        </div>
                        <div className="events-timeline-track" aria-hidden="true"><span /></div>
                        <article className="event-card">
                        <div className="event-card-header">
                          <div>
                            <h3>{event.name}</h3>
                            <p>{event.guestCount} {text.servings} <span>·</span> {event.mealServices.length} {text.mealServicesShort}</p>
                          </div>
                        </div>
                        {event.mealServices.map((service) => (
                          <div key={service.id}>
                            <h4>{service.name}</h4>
                            {service.courses.map((course) => (
                              <div key={course.id}>
                                <p>{course.name}</p>
                                {course.entries.length > 0 && (
                                  <ul className="event-entries" aria-label={text.recipeEntries}>
                                    {course.entries.map((entry) => (
                                      <li key={entry.id}>
                                        <strong>{entry.recipeTitle}</strong>
                                        <span>{entry.effectiveGuestCount} {text.servings}</span>
                                        <ul aria-label={text.scaledIngredients}>
                                          {entry.ingredientLines.map((line) => (
                                            <li key={`${line.position}-${line.ingredient.id}`}>
                                              <span>{line.ingredient.name}</span>
                                              <span>{formatScaledAmount(line, language)}</span>
                                            </li>
                                          ))}
                                        </ul>
                                        <button
                                            type="button"
                                            className="button button-secondary"
                                            onClick={async () => {
                                            const outputPath = await save({
                                              defaultPath: `${entry.recipeTitle}.pdf`,
                                              filters: [{ name: 'PDF', extensions: ['pdf'] }],
                                            })
                                            if (outputPath) {
                                              setExportStatus(null)
                                              try {
                                                await invoke('export_event_recipe_pdf', {
                                                  entryId: entry.id,
                                                  language,
                                                  outputPath,
                                                })
                                                setExportStatus(`${text.exportPdfSuccess}: ${outputPath}`)
                                              } catch (exportError) {
                                                setExportStatus(exportErrorMessage(exportError, text.exportPdfError))
                                              }
                                            }
                                          }}
                                        >
                                          {text.exportEventRecipePdf}
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            ))}
                          </div>
                        ))}
                        <div className="event-actions">
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={async () => {
                            const outputPath = await save({
                              defaultPath: `${event.name}.pdf`,
                              filters: [{ name: 'PDF', extensions: ['pdf'] }],
                            })
                            if (outputPath) {
                              setExportStatus(null)
                              try {
                                await invoke('export_event_pdf', {
                                  eventId: event.id,
                                  language,
                                  outputPath,
                                })
                                setExportStatus(`${text.exportPdfSuccess}: ${outputPath}`)
                              } catch (exportError) {
                                setExportStatus(exportErrorMessage(exportError, text.exportPdfError))
                              }
                            }
                            }}
                          >
                            {text.exportEventPdf}
                          </button>
                          <button type="button" className="button button-secondary" onClick={() => handleDeleteEvent(event.id)}>
                            {text.deleteEvent}
                          </button>
                          <button type="button" className="button button-secondary" onClick={() => openEventForm(event)}>
                            {language === 'fr' ? 'Modifier l’événement' : 'Edit Event'}
                          </button>
                        </div>
                        </article>
                      </div>
                    ))}
                    </div>
                  </section>
                ))}
                </>
                )}
              </div>
            )}
          </section>
        )}

        {activeScreen === 'new-event' && (
          <section aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{text.events}</p>
              <h1 id="page-title">{text.eventEntryTitle}</h1>
            </div>
            {eventDraft && (
              <form className="event-form" onSubmit={handleSaveEvent}>
                <label>
                  <span>{text.eventName}</span>
                  <input
                    required
                    value={eventDraft.name}
                    onChange={(change) => setEventDraft({ ...eventDraft, name: change.target.value })}
                  />
                </label>
                <label>
                  <span>{text.defaultGuestCount}</span>
                  <input
                    required
                    type="number"
                    min="1"
                    step="1"
                    value={eventDraft.guestCount}
                    onChange={(change) => setEventDraft({ ...eventDraft, guestCount: change.target.value })}
                  />
                </label>
                {eventDraft.mealServices.map((service, serviceIndex) => (
                  <fieldset key={serviceIndex}>
                    <legend>{text.addMealService}</legend>
                    <label>
                      <span>{text.mealServiceName}</span>
                      <input
                        value={service.name}
                        onChange={(change) => setEventDraft({
                          ...eventDraft,
                          mealServices: eventDraft.mealServices.map((item, index) =>
                            index === serviceIndex ? { ...item, name: change.target.value } : item),
                        })}
                      />
                    </label>
                    <label>
                      <span>{text.mealServiceDateTime}</span>
                      <input
                        type="datetime-local"
                        value={service.dateTime}
                        onChange={(change) => setEventDraft({
                          ...eventDraft,
                          mealServices: eventDraft.mealServices.map((item, index) =>
                            index === serviceIndex ? { ...item, dateTime: change.target.value } : item),
                        })}
                      />
                    </label>
                    <label>
                      <span>{text.mealServiceGuestCount}</span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={service.guestCount}
                        onChange={(change) => setEventDraft({
                          ...eventDraft,
                          mealServices: eventDraft.mealServices.map((item, index) =>
                            index === serviceIndex ? { ...item, guestCount: change.target.value } : item),
                        })}
                      />
                    </label>
                    {service.courses.map((course, courseIndex) => (
                      <fieldset key={courseIndex}>
                        <legend>{text.courseName}</legend>
                        <label>
                          <span>{text.courseName}</span>
                          <input
                            value={course.name}
                            onChange={(change) => setEventDraft({
                              ...eventDraft,
                              mealServices: eventDraft.mealServices.map((item, index) =>
                                index === serviceIndex ? {
                                  ...item,
                                  courses: item.courses.map((entry, entryIndex) =>
                                    entryIndex === courseIndex ? { ...entry, name: change.target.value } : entry),
                                } : item),
                            })}
                          />
                        </label>
                        <label>
                          <span>{text.courseGuestCount}</span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={course.guestCount}
                            onChange={(change) => setEventDraft({
                              ...eventDraft,
                              mealServices: eventDraft.mealServices.map((item, index) =>
                                index === serviceIndex ? {
                                  ...item,
                                  courses: item.courses.map((entry, entryIndex) =>
                                    entryIndex === courseIndex ? { ...entry, guestCount: change.target.value } : entry),
                                } : item),
                            })}
                          />
                        </label>
                        <EventCourseEntries
                          entries={course.entries}
                          recipes={recipes.filter((recipe) => recipe.isComplete)}
                          text={text}
                          onAdd={(recipeId) => updateCourse(serviceIndex, courseIndex, (course) => ({
                            ...course,
                            entries: [...course.entries, {
                              id: null,
                              recipeId,
                              guestCount: '',
                              position: course.entries.length,
                            }],
                          }))}
                          onChange={(entryIndex, changes) => updateCourse(serviceIndex, courseIndex, (course) => ({
                            ...course,
                            entries: course.entries.map((entry, index) =>
                              index === entryIndex ? { ...entry, ...changes } : entry),
                          }))}
                          onMove={(entryIndex, offset) => updateCourse(serviceIndex, courseIndex, (course) => {
                            const destination = entryIndex + offset
                            if (destination < 0 || destination >= course.entries.length) return course
                            const entries = [...course.entries]
                            const moved = entries[entryIndex]
                            entries[entryIndex] = entries[destination]
                            entries[destination] = moved
                            return {
                              ...course,
                              entries: entries.map((entry, index) => ({ ...entry, position: index })),
                            }
                          })}
                          onRemove={(entryIndex) => updateCourse(serviceIndex, courseIndex, (course) => ({
                            ...course,
                            entries: course.entries
                              .filter((_, index) => index !== entryIndex)
                              .map((entry, index) => ({ ...entry, position: index })),
                          }))}
                        />
                        <div className="form-actions">
                          <button
                            type="button"
                            className="button button-secondary"
                            disabled={courseIndex === 0}
                            onClick={() => setEventDraft({
                              ...eventDraft,
                              mealServices: eventDraft.mealServices.map((item, index) =>
                                index === serviceIndex ? {
                                  ...item,
                                  courses: item.courses
                                    .map((entry, index) => {
                                      if (index === courseIndex - 1) return { ...entry, position: courseIndex }
                                      if (index === courseIndex) return { ...entry, position: courseIndex - 1 }
                                      return entry
                                    })
                                    .sort((left, right) => left.position - right.position),
                                } : item),
                            })}
                          >
                            {language === 'fr' ? 'Monter le cours' : 'Move Course up'}
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            disabled={courseIndex === service.courses.length - 1}
                            onClick={() => setEventDraft({
                              ...eventDraft,
                              mealServices: eventDraft.mealServices.map((item, index) =>
                                index === serviceIndex ? {
                                  ...item,
                                  courses: item.courses
                                    .map((entry, index) => {
                                      if (index === courseIndex) return { ...entry, position: courseIndex + 1 }
                                      if (index === courseIndex + 1) return { ...entry, position: courseIndex }
                                      return entry
                                    })
                                    .sort((left, right) => left.position - right.position),
                                } : item),
                            })}
                          >
                            {language === 'fr' ? 'Descendre le cours' : 'Move Course down'}
                          </button>
                        </div>
                      </fieldset>
                    ))}
                    <div className="form-actions">
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={serviceIndex === 0}
                        onClick={() => setEventDraft({
                          ...eventDraft,
                          mealServices: eventDraft.mealServices
                            .map((item, index) => {
                              if (index === serviceIndex - 1) return { ...item, position: serviceIndex }
                              if (index === serviceIndex) return { ...item, position: serviceIndex - 1 }
                              return item
                            })
                            .sort((left, right) => left.position - right.position),
                        })}
                      >
                        {language === 'fr' ? 'Monter le service' : 'Move service up'}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={serviceIndex === eventDraft.mealServices.length - 1}
                        onClick={() => setEventDraft({
                          ...eventDraft,
                          mealServices: eventDraft.mealServices
                            .map((item, index) => {
                              if (index === serviceIndex) return { ...item, position: serviceIndex + 1 }
                              if (index === serviceIndex + 1) return { ...item, position: serviceIndex }
                              return item
                            })
                            .sort((left, right) => left.position - right.position),
                        })}
                      >
                        {language === 'fr' ? 'Descendre le service' : 'Move service down'}
                      </button>
                    </div>
                    <button type="button" className="button button-secondary" onClick={() => setEventDraft({
                      ...eventDraft,
                      mealServices: eventDraft.mealServices.map((item, index) =>
                        index === serviceIndex ? {
                          ...item,
                          courses: [...item.courses, {
                            id: null,
                            name: '',
                            guestCount: '',
                            position: item.courses.length,
                            entries: [],
                          }],
                        } : item),
                    })}>
                      {text.addCourse}
                    </button>
                  </fieldset>
                ))}
                <button type="button" className="button button-secondary" onClick={() => setEventDraft({
                  ...eventDraft,
                  mealServices: [...eventDraft.mealServices, {
                    id: null,
                    name: '',
                    dateTime: '',
                    guestCount: '',
                    position: eventDraft.mealServices.length,
                    courses: [],
                  }],
                })}>
                  {text.addMealService}
                </button>
                {eventError && <p className="form-error" role="alert">{eventError}</p>}
                <div className="form-actions">
                  <button type="submit" className="button button-primary">{text.saveEvent}</button>
                  <button type="button" className="button button-secondary" onClick={() => setActiveScreen('events')}>
                    {text.backToEvents}
                  </button>
                </div>
              </form>
            )}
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
            <div className="settings-panel library-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={async () => {
                  const outputPath = await save({
                    defaultPath: 'Recettes-library.recettes',
                    filters: [{ name: 'Recettes library', extensions: ['recettes'] }],
                  })
                  if (!outputPath) return
                  try {
                    await invoke('save_library_backup', { outputPath })
                    setLibraryStatus(null)
                  } catch {
                    setLibraryStatus(text.backupError)
                  }
                }}
              >
                {text.backupLibrary}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={async () => {
                  const inputPath = await open({
                    multiple: false,
                    directory: false,
                    filters: [{ name: 'Recettes library', extensions: ['recettes'] }],
                  })
                  if (!inputPath || !window.confirm(text.restoreConfirmation)) return
                  try {
                    await invoke('restore_library_backup', { inputPath })
                    setLibraryStatus(text.restoreSuccess)
                    setRecipeSearch('')
                    setLibraryReloadCounter((counter) => counter + 1)
                  } catch {
                    setLibraryStatus(text.restoreError)
                  }
                }}
              >
                {text.restoreLibrary}
              </button>
              {libraryStatus && <p role="status">{libraryStatus}</p>}
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

type RecipeListText = (typeof copy)[Language]

const countUnitLabels: Record<Language, Record<string, string>> = {
  en: {
    piece: 'piece',
    clove: 'clove',
    can: 'can',
    bunch: 'bunch',
    slice: 'slice',
    leaf: 'leaf',
    sprig: 'sprig',
  },
  fr: {
    piece: 'pièce',
    clove: 'gousse',
    can: 'boîte',
    bunch: 'botte',
    slice: 'tranche',
    leaf: 'feuille',
    sprig: 'brin',
  },
}

function ingredientUnitLabel(unit: IngredientUnit, language: Language): string {
  if (unit.kind === 'builtInCount') return countUnitLabels[language][unit.value] ?? unit.value
function formatServings(count: number, language: Language): string {
  return `${count} ${servingUnit(language, count)}`
}

function servingUnit(language: Language, count: number | null): string {
  if (language === 'fr') return count === 1 ? 'couvert' : 'couverts'
  return count === 1 ? 'serving' : 'servings'
}
  return unit.value
}

function localizeDecimal(value: string, language: Language): string {
  return language === 'fr' ? value.replace('.', ',') : value
}

function formatIngredientAmount(line: RecipeIngredientLine, language: Language): string {
  if (line.qualitativeAmount) return line.qualitativeAmount
  if (!line.quantity || !line.unit) return ''
  return `${localizeDecimal(line.quantity, language)} ${ingredientUnitLabel(line.unit, language)}`
}

function formatScaledAmount(line: ScaledIngredientLine, language: Language): string {
  if (line.qualitativeAmount) return line.qualitativeAmount
  if (!line.displayQuantity || !line.unit) return ''
  return `${localizeDecimal(line.displayQuantity, language)} ${ingredientUnitLabel(line.unit, language)}`
}

function RecipeList({
  recipes,
  search,
  text,
  language,
  onSearchChange,
  onAdd,
  onEdit,
  onArchive,
  onExport,
}: {
  recipes: Recipe[]
  search: string
  text: RecipeListText
  language: Language
  onSearchChange: (value: string) => void
  onAdd: () => void
  onEdit: (recipe?: Recipe) => void
  onArchive: (id: number) => void
  onExport: (recipe: Recipe) => void
}) {
  return (
    <div className="recipe-library">
      <div className="recipe-library-toolbar">
        <label className="recipe-search">
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!selectedRecipe || !dialog) return

    const scrollY = window.scrollY
    const previousOverflow = document.documentElement.style.overflow

    if (typeof dialog.showModal === 'function') {
      dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
    document.documentElement.style.overflow = 'hidden'

    return () => {
      if (dialog.open) {
        if (typeof dialog.close === 'function') {
          dialog.close()
        } else {
          dialog.removeAttribute('open')
        }
      }
      document.documentElement.style.overflow = previousOverflow
      if (window.scrollY !== scrollY) window.scrollTo(0, scrollY)
    }
  }, [selectedRecipe])

  function closeDetails() {
    setSelectedRecipe(null)
  }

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
            <article
              className="recipe-card recipe-card-trigger-container"
              key={recipe.id}
            >
              <h2>{recipe.title}</h2>
              {recipe.description && <p className="recipe-description">{recipe.description}</p>}
              {recipe.tags.length > 0 && (
                <ul className="recipe-tags" aria-label={text.tags}>
                  {recipe.tags.map((tag, index) => <li key={`${tag}-${index}`}>{tag}</li>)}
                </ul>
              )}
            </article>
          ))}
        </div>
      )}
              <button
                type="button"
                className="recipe-card-trigger"
                aria-label={`${text.openRecipeDetails}: ${recipe.title}`}
                aria-haspopup="dialog"
                onClick={() => setSelectedRecipe(recipe)}
              />
    </div>
  )
}

      {selectedRecipe && (
        <dialog
          ref={dialogRef}
          className="recipe-dialog"
          aria-modal="true"
          aria-labelledby={`recipe-details-title-${selectedRecipe.id}`}
          onCancel={(event) => {
            event.preventDefault()
            closeDetails()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') closeDetails()
          }}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return
            const bounds = event.currentTarget.getBoundingClientRect()
            const outsideDialog =
              event.clientX < bounds.left
              || event.clientX > bounds.right
              || event.clientY < bounds.top
              || event.clientY > bounds.bottom
            if (outsideDialog) closeDetails()
          }}
        >
          <div className="recipe-dialog-header">
            <div>
              <h2 id={`recipe-details-title-${selectedRecipe.id}`}>{selectedRecipe.title}</h2>
              <p className={selectedRecipe.isComplete ? 'recipe-status' : 'recipe-status incomplete'}>
                {selectedRecipe.isComplete ? text.complete : text.incomplete}
              </p>
            </div>
            <button
              type="button"
              className="recipe-dialog-close"
              aria-label={text.closeRecipeDetails}
              onClick={closeDetails}
            >
              ×
            </button>
          </div>
          <div className="recipe-dialog-scroll">
            {selectedRecipe.description && (
              <p className="recipe-description">{selectedRecipe.description}</p>
            )}
            {(selectedRecipe.yield !== null
              || selectedRecipe.prepTimeMinutes !== null
              || selectedRecipe.cookTimeMinutes !== null) && (
              <p className="recipe-facts">
                {selectedRecipe.yield !== null && (
                  <span>{formatServings(selectedRecipe.yield, language)}</span>
                )}
                {selectedRecipe.prepTimeMinutes !== null && (
                  <span>{text.prepTimeLabel}: {selectedRecipe.prepTimeMinutes} {text.minutesShort}</span>
                )}
                {selectedRecipe.cookTimeMinutes !== null && (
                  <span>{text.cookTimeLabel}: {selectedRecipe.cookTimeMinutes} {text.minutesShort}</span>
                )}
              </p>
            )}
            {selectedRecipe.tags.length > 0 && (
              <ul className="recipe-tags" aria-label={text.tags}>
                {selectedRecipe.tags.map((tag, index) => <li key={`${tag}-${index}`}>{tag}</li>)}
              </ul>
            )}
            <section className="recipe-ingredient-section" aria-labelledby={`recipe-ingredients-${selectedRecipe.id}`}>
              <h3 id={`recipe-ingredients-${selectedRecipe.id}`}>{text.ingredients}</h3>
              {selectedRecipe.ingredientLines.length > 0 ? (
                <ul className="recipe-ingredient-lines" aria-label={text.ingredientLines}>
                  {selectedRecipe.ingredientLines.map((line) => (
                    <li key={`${line.position}-${line.ingredient.id}`}>
                      <span>{line.ingredient.name}</span>
                      <span>{formatIngredientAmount(line, language)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="recipe-detail-empty">—</p>
              )}
            </section>
            {selectedRecipe.steps.length > 0 && (
              <section className="recipe-detail-section" aria-labelledby={`recipe-preparation-${selectedRecipe.id}`}>
                <h3 id={`recipe-preparation-${selectedRecipe.id}`}>{text.preparationHeading}</h3>
                <ol className="recipe-steps" aria-label={text.preparationSteps}>
                  {selectedRecipe.steps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}
                </ol>
              </section>
            )}
          </div>
          <footer className="recipe-dialog-footer">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                closeDetails()
                onEdit(selectedRecipe)
              }}
            >
              {text.editRecipe}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                closeDetails()
                onArchive(selectedRecipe.id)
              }}
            >
              {text.archive}
            </button>
            {selectedRecipe.isComplete && (
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  closeDetails()
                  onExport(selectedRecipe)
                }}
              >
                {text.exportPdf}
              </button>
            )}
          </footer>
        </dialog>
      )}
function EventCourseEntries({
  entries,
  recipes,
  text,
  onAdd,
  onChange,
  onMove,
  onRemove,
}: {
  entries: EventRecipeEntryInput[]
  recipes: Recipe[]
  text: RecipeListText
  onAdd: (recipeId: number) => void
  onChange: (entryIndex: number, changes: Partial<EventRecipeEntryInput>) => void
  onMove: (entryIndex: number, offset: -1 | 1) => void
  onRemove: (entryIndex: number) => void
}) {
  const [selectedRecipeId, setSelectedRecipeId] = useState('')
  const [error, setError] = useState<string | null>(null)

  function addEntry() {
    const recipeId = Number(selectedRecipeId)
    if (!Number.isInteger(recipeId) || recipeId <= 0) {
      setError(text.noEligibleRecipes)
      return
    }
    onAdd(recipeId)
    setError(null)
  }

  return (
    <section className="event-entry-editor">
      <label>
        <span>{text.recipe}</span>
        <select
          aria-label={text.recipe}
          value={selectedRecipeId}
          onChange={(event) => setSelectedRecipeId(event.target.value)}
        >
          <option value="">{text.recipe}</option>
          {recipes.map((recipe) => (
            <option key={recipe.id} value={recipe.id}>{recipe.title}</option>
          ))}
        </select>
      </label>
      <button type="button" className="button button-secondary" onClick={addEntry}>
        {text.addRecipeToCourse}
      </button>
      <ol className="event-recipe-entries" aria-label={text.recipeEntries}>
        {entries.map((entry, index) => (
          <li key={entry.id ?? `new-${index}`}>
            <strong>
              {recipes.find((recipe) => recipe.id === entry.recipeId)?.title ?? entry.recipeTitle ?? text.recipe}
            </strong>
            <label>
              <span>{text.recipeEntryGuestCount}</span>
              <input
                type="number"
                value={entry.guestCount}
                onChange={(event) => onChange(index, { guestCount: event.target.value })}
              />
            </label>
            <button
              type="button"
              className="button button-secondary"
              disabled={index === 0}
              onClick={() => onMove(index, -1)}
            >
              {text.moveUp}
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={index === entries.length - 1}
              onClick={() => onMove(index, 1)}
            >
              {text.moveDown}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => onRemove(index)}
            >
              {text.remove}
            </button>
          </li>
        ))}
      </ol>
      {error && <p className="recipe-error" role="alert">{error}</p>}
    </section>
  )
}

function RecipeIngredientEditor({
  ingredients,
  lines,
  text,
  language,
  onLinesChange,
  onCreateIngredient,
}: {
  ingredients: Ingredient[]
  lines: RecipeIngredientLineInput[]
  text: RecipeListText
  language: Language
  onLinesChange: (lines: RecipeIngredientLineInput[]) => void
  onCreateIngredient: (name: string) => Promise<Ingredient>
}) {
  const [selectedIngredientId, setSelectedIngredientId] = useState('')
  const [newIngredientName, setNewIngredientName] = useState('')
  const [amountType, setAmountType] = useState<'numeric' | 'qualitative'>('numeric')
  const [quantity, setQuantity] = useState('')
  const [qualitativeAmount, setQualitativeAmount] = useState('')
  const [unitSelection, setUnitSelection] = useState('mass:g')
  const [customUnit, setCustomUnit] = useState('')
  const [editingLineIndex, setEditingLineIndex] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function createAndSelectIngredient() {
    setError(null)
    if (!newIngredientName.trim()) {
      setError(text.ingredientNameRequired)
      return
    }
    try {
      const ingredient = await onCreateIngredient(newIngredientName)
      setSelectedIngredientId(ingredient.id.toString())
      setNewIngredientName('')
    } catch {
      setError(text.saveIngredientError)
    }
  }

  function addLine() {
    const ingredientId = Number(selectedIngredientId)
    if (!Number.isInteger(ingredientId) || ingredientId <= 0) {
      setError(text.chooseIngredient)
      return
    }

    if (amountType === 'qualitative') {
      if (!qualitativeAmount.trim()) {
        setError(text.qualitativeRequired)
        return
      }
      const updatedLine = {
        ingredientId,
        quantity: null,
        qualitativeAmount: qualitativeAmount.trim(),
        unit: null,
      }
      updateLines(updatedLine)
      setQualitativeAmount('')
    } else {
      if (!/^\d+(?:[.,]\d+)?$/.test(quantity.trim())) {
        setError(text.quantityRequired)
        return
      }
      const [kind, value] = unitSelection.split(':')
      if (!isIngredientUnitKind(kind)) {
        setError(text.unitRequired)
        return
      }
      if (kind === 'customCount' && !customUnit.trim()) {
        setError(text.customUnitRequired)
        return
      }
      const updatedLine = {
        ingredientId,
        quantity: quantity.trim(),
        qualitativeAmount: null,
        unit: {
          kind,
          value: kind === 'customCount' ? customUnit.trim() : value ?? '',
        },
      }
      updateLines(updatedLine)
      setQuantity('')
    }
    setError(null)
  }

  function updateLines(line: RecipeIngredientLineInput) {
    const previousLine = editingLineIndex === null ? undefined : lines[editingLineIndex]
    const activeIngredient = ingredients.find((ingredient) => ingredient.id === line.ingredientId)
    const updatedLine = {
      ...line,
      ingredientName: activeIngredient?.name
        ?? (previousLine?.ingredientId === line.ingredientId ? previousLine.ingredientName : undefined),
      ingredientArchived: activeIngredient?.isArchived
        ?? (previousLine?.ingredientId === line.ingredientId ? previousLine.ingredientArchived : false),
    }
    if (editingLineIndex === null) {
      onLinesChange([...lines, updatedLine])
    } else {
      onLinesChange(lines.map((current, index) => index === editingLineIndex ? updatedLine : current))
      setEditingLineIndex(null)
    }
  }

  function editLine(index: number, line: RecipeIngredientLineInput) {
    setEditingLineIndex(index)
    setSelectedIngredientId(line.ingredientId.toString())
    setAmountType(line.quantity === null ? 'qualitative' : 'numeric')
    setQuantity(line.quantity ?? '')
    setQualitativeAmount(line.qualitativeAmount ?? '')
    if (line.unit) {
      setUnitSelection(`${line.unit.kind}:${line.unit.kind === 'customCount' ? 'custom' : line.unit.value}`)
      if (line.unit.kind === 'customCount') setCustomUnit(line.unit.value)
    }
  }

  function moveLine(index: number, offset: -1 | 1) {
    const destination = index + offset
    if (destination < 0 || destination >= lines.length) return
    const nextLines = [...lines]
    const currentLine = nextLines[index]
    nextLines[index] = nextLines[destination]
    nextLines[destination] = currentLine
    onLinesChange(nextLines)
    setEditingLineIndex(null)
  }

  return (
    <section className="ingredient-line-editor" aria-labelledby="ingredient-lines-heading">
      <h2 id="ingredient-lines-heading">{text.ingredientLines}</h2>
      <ol className="recipe-ingredient-lines" aria-label={text.ingredientLines}>
        {lines.map((line, index) => {
          const ingredient = ingredients.find((candidate) => candidate.id === line.ingredientId)
          const preview: RecipeIngredientLine = {
            ...line,
            position: index,
            ingredient: ingredient ?? {
              id: line.ingredientId,
              name: line.ingredientName ?? '',
              isArchived: line.ingredientArchived ?? false,
            },
          }
          return (
            <li key={`${line.ingredientId}-${index}`}>
              <span>
                <strong>{preview.ingredient.name}</strong>
                {formatIngredientAmount(preview, language) && ` — ${formatIngredientAmount(preview, language)}`}
              </span>
              <span className="ingredient-line-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  aria-label={`${text.editIngredientLine} ${preview.ingredient.name}`}
                  onClick={() => editLine(index, line)}
                >
                  {text.editIngredientLine}
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  aria-label={`${text.moveUp} ${preview.ingredient.name}`}
                  disabled={index === 0}
                  onClick={() => moveLine(index, -1)}
                >
                  {text.moveUp}
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  aria-label={`${text.moveDown} ${preview.ingredient.name}`}
                  disabled={index === lines.length - 1}
                  onClick={() => moveLine(index, 1)}
                >
                  {text.moveDown}
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  aria-label={`${text.remove} ${preview.ingredient.name}`}
                  onClick={() => {
                    onLinesChange(lines.filter((_, lineIndex) => lineIndex !== index))
                    if (editingLineIndex === index) setEditingLineIndex(null)
                  }}
                >
                  {text.remove}
                </button>
              </span>
            </li>
          )
        })}
      </ol>
      <div className="ingredient-line-form">
        <label>
          <span>{text.chooseIngredient}</span>
          <select
            aria-label={text.chooseIngredient}
            value={selectedIngredientId}
            onChange={(event) => setSelectedIngredientId(event.target.value)}
          >
            <option value="">{text.chooseIngredient}</option>
            {editingLineIndex !== null && lines[editingLineIndex]?.ingredientArchived && (
              <option value={lines[editingLineIndex].ingredientId} disabled>
                {lines[editingLineIndex].ingredientName} ({text.archived})
              </option>
            )}
            {ingredients.map((ingredient) => (
              <option key={ingredient.id} value={ingredient.id}>{ingredient.name}</option>
            ))}
          </select>
        </label>
        <div className="ingredient-inline-create">
          <label>
            <span>{text.newIngredientName}</span>
            <input
              aria-label={text.newIngredientName}
              value={newIngredientName}
              onChange={(event) => setNewIngredientName(event.target.value)}
            />
          </label>
          <button type="button" className="button button-secondary" onClick={createAndSelectIngredient}>
            {text.createAndUse}
          </button>
        </div>
        <label>
          <span>{text.amountType}</span>
          <select
            aria-label={text.amountType}
            value={amountType}
            onChange={(event) => setAmountType(event.target.value as 'numeric' | 'qualitative')}
          >
            <option value="numeric">{text.numericAmount}</option>
            <option value="qualitative">{text.qualitative}</option>
          </select>
        </label>
        {amountType === 'numeric' ? (
          <div className="ingredient-amount-fields">
            <label>
              <span>{text.quantity}</span>
              <input
                aria-label={text.quantity}
                inputMode="decimal"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </label>
            <label>
              <span>{text.unit}</span>
              <select
                aria-label={text.unit}
                value={unitSelection}
                onChange={(event) => setUnitSelection(event.target.value)}
              >
                <optgroup label={text.massUnits}>
                  <option value="mass:g">g</option>
                  <option value="mass:kg">kg</option>
                </optgroup>
                <optgroup label={text.volumeUnits}>
                  <option value="volume:ml">ml</option>
                  <option value="volume:l">L</option>
                </optgroup>
                <optgroup label={text.countUnits}>
                  {Object.entries(countUnitLabels.en).map(([code]) => (
                    <option key={code} value={`builtInCount:${code}`}>
                      {countUnitLabels[language][code]}
                    </option>
                  ))}
                  <option value="customCount">{text.customCountUnit}</option>
                </optgroup>
              </select>
            </label>
            {unitSelection === 'customCount' && (
              <label>
                <span>{text.customCountUnit}</span>
                <input value={customUnit} onChange={(event) => setCustomUnit(event.target.value)} />
              </label>
            )}
          </div>
        ) : (
          <label>
            <span>{text.qualitativeAmount}</span>
            <input
              aria-label={text.qualitativeAmount}
              value={qualitativeAmount}
              onChange={(event) => setQualitativeAmount(event.target.value)}
            />
          </label>
        )}
        {error && <p className="recipe-error" role="alert">{error}</p>}
        <button type="button" className="button button-secondary" onClick={addLine}>
          {editingLineIndex === null ? text.addIngredientLine : text.updateIngredientLine}
        </button>
      </div>
    </section>
  )
}

export default App
