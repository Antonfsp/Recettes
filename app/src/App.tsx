import { Fragment, type DragEvent, type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import './App.css'

type Language = 'en' | 'fr'
type Theme = 'system' | 'light' | 'dark'
type Screen = 'recipes' | 'ingredients' | 'events' | 'archived' | 'settings' | 'new-recipe' | 'new-event'

type ExportTemplate = 'cookbook' | 'kitchen_sheet'

type Settings = {
  languagePreference: 'system' | Language
  themePreference: Theme
  exportTemplate: ExportTemplate
}

type UnitOrigin = 'builtInCount' | 'customCount'

type IngredientUnitKind = 'mass' | 'volume' | 'builtInCount' | 'customCount'

type IngredientUnit = {
  kind: IngredientUnitKind
  value: string
}

type Unit = {
  id: number
  origin: UnitOrigin
  label: string
  isArchived: boolean
}

type ArchivedUnit = {
  unit: Unit
  referenceCount: number
}

type QualitativeAmountPreset = {
  id: number
  label: string
  isArchived: boolean
}

type ArchivedQualitativeAmountPreset = {
  preset: QualitativeAmountPreset
  referenceCount: number
}

type IngredientDefaultAmountKind = 'unit' | 'qualitativePreset'

type IngredientDefaultAmountInput = {
  kind: IngredientDefaultAmountKind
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
    ingredientsAndUnits: 'Ingredients & Units',
    ingredientsTab: 'Ingredients',
    unitsTab: 'Units',
    countUnitsHeading: 'Count units',
    qualitativeAmountsHeading: 'Qualitative amounts',
    newUnit: 'New unit…',
    newQualitativeAmount: 'New qualitative amount…',
    newUnitName: 'New unit label',
    newQualitativeAmountName: 'New qualitative amount',
    addUnit: 'Add unit',
    addQualitativeAmount: 'Add qualitative amount',
    saveUnit: 'Save unit',
    saveQualitativeAmount: 'Save qualitative amount',
    renameUnit: 'Rename unit',
    unitNameRequired: 'Enter a unit label.',
    defaultAmount: 'Default amount',
    defaultAmountNone: 'No default amount',
    defaultAmountArchived: 'archived',
    qualitativePreset: 'Qualitative preset',
    qualitativePresetFreeText: 'Type a custom amount',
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
    searchIngredients: 'Search ingredients',
    language: 'Language',
    systemLanguage: 'Follow system language',
    english: 'English',
    french: 'French',
    theme: 'Appearance',
    systemTheme: 'Follow system appearance',
    lightTheme: 'Light',
    darkTheme: 'Dark',
    exportTemplate: 'PDF export template',
    cookbookTemplate: 'Cookbook',
    kitchenSheetTemplate: 'Kitchen sheet',
    loadError: 'The application settings could not be loaded.',
    saveError: 'Your settings could not be saved.',
    recipeEntryTitle: 'Add a recipe',
    editRecipe: 'Edit recipe',
    duplicateRecipe: 'Duplicate recipe',
    copySuffix: ' (copy)',
    title: 'Title',
    titleRequired: 'Enter a recipe title.',
    yieldRequired: 'Enter a positive whole-number yield.',
    description: 'Description',
    yield: 'Yield (servings)',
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
    cancel: 'Cancel',
    incomplete: 'Incomplete',
    complete: 'Complete',
    searchRecipes: 'Search recipes',
    noSearchResults: 'No recipes match your search.',
    loadRecipesError: 'The recipe library could not be loaded.',
    saveRecipeError: 'The recipe could not be saved.',
    ingredientName: 'Ingredient name',
    ingredientNameRequired: 'Enter an Ingredient name.',
    newIngredientName: 'New ingredient name',
    addIngredient: 'Add ingredient',
    createAndUse: 'Create and use',
    renameIngredient: 'Rename',
    saveIngredient: 'Save ingredient',
    loadIngredientsError: 'The Ingredient catalog could not be loaded.',
    saveIngredientError: 'The Ingredient could not be saved.',
    loadUnitsError: 'The Unit catalog could not be loaded.',
    saveUnitError: 'The Unit could not be saved.',
    saveQualitativeAmountError: 'The qualitative amount could not be saved.',
    addIngredientLine: 'Add ingredient line',
    editIngredientLine: 'Edit line',
    updateIngredientLine: 'Update ingredient line',
    ingredientLines: 'Recipe ingredient lines',
    chooseIngredient: 'Choose an ingredient',
    noIngredientSearchResults: 'No ingredients match your search.',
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
    noUnit: 'No unit',
    massUnits: 'Mass',
    volumeUnits: 'Volume',
    countUnits: 'Count',
    customCountUnit: 'Custom count unit',
    moveUp: 'Move up',
    moveDown: 'Move down',
    remove: 'Remove',
    mealService: 'Meal service',
    course: 'Course',
    chooseRecipe: 'Choose a recipe',
    noRecipeSearchResults: 'No recipes match your search.',
    eventEntryTitle: 'Plan an event',
    eventEntryDescription: 'Create an Event plan with Meal services and Courses.',
    backToRecipes: 'Back to recipes',
    backToEvents: 'Back to events',
    eventName: 'Event name',
    eventNameRequired: 'Enter an Event name.',
    defaultGuestCount: 'Default guests',
    guestCountRequired: 'Enter a positive whole-number guest count.',
    mealServiceNameRequired: 'Give every Meal service a name.',
    courseNameRequired: 'Give every Course a name.',
    requiredFieldsHint: 'Fields marked * are required to save.',
    addMealService: 'Add Meal service',
    mealServiceName: 'Meal-service name',
    mealServiceDateTime: 'Date and time',
    mealServiceGuestCount: 'Meal-service guest count',
    addCourse: 'Add Course',
    courseName: 'Course name',
    courseGuestCount: 'Course guest count',
    recipe: 'Recipe',
    addRecipeToCourse: 'Add',
    recipeEntries: 'Recipe entries',
    recipeEntryGuestCount: 'Recipe-entry guest count',
    inheritedFromEvent: 'Inherited from event',
    inheritedFromService: 'Inherited from service',
    inheritedFromCourse: 'Inherited from course',
    moveServiceUp: 'Move service up',
    moveServiceDown: 'Move service down',
    moveCourseUp: 'Move course up',
    moveCourseDown: 'Move course down',
    removeMealService: 'Remove Meal service',
    removeCourse: 'Remove Course',
    reorderRecipe: 'Reorder recipe',
    exportEventPdf: 'Export Event PDF',
    exportRecipeSheet: 'Export Recipe Sheet',
    recipeSheetTitle: 'Export Recipe Sheet',
    recipeSheetServings: 'Servings',
    recipeSheetServingsRequired: 'Enter a positive whole-number serving count.',
    recipeSheetRecipes: 'Recipes to include',
    recipeSheetNoRecipesSelected: 'Select at least one Recipe.',
    recipeSheetExport: 'Export',
    recipeSheetError: 'The Recipe sheet could not be exported.',
    noEligibleRecipes: 'Complete a Recipe before adding it to an Event.',
    saveEvent: 'Save Event',
    editEvent: 'Edit',
    deleteEvent: 'Delete',
    deleteEventConfirmation: 'Delete this Event and its plan?',
    noEvents: 'No Events yet',
    mealServicesShort: 'meal services',
    upcomingEvents: 'Upcoming',
    pastEvents: 'Past',
    undatedEvents: 'Undated',
    saveEventError: 'The Event could not be saved.',
    archiveRecipes: 'Archived Recipes',
    archiveIngredients: 'Archived Ingredients',
    archiveUnits: 'Archived units',
    archiveQualitativeAmounts: 'Archived qualitative amounts',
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
    ingredientsAndUnits: 'Ingrédients et unités',
    ingredientsTab: 'Ingrédients',
    unitsTab: 'Unités',
    countUnitsHeading: 'Unités de comptage',
    qualitativeAmountsHeading: 'Quantités qualitatives',
    newUnit: 'Nouvelle unité…',
    newQualitativeAmount: 'Nouvelle quantité qualitative…',
    newUnitName: 'Libellé de la nouvelle unité',
    newQualitativeAmountName: 'Nouvelle quantité qualitative',
    addUnit: 'Ajouter une unité',
    addQualitativeAmount: 'Ajouter une quantité qualitative',
    saveUnit: 'Enregistrer l’unité',
    saveQualitativeAmount: 'Enregistrer la quantité qualitative',
    renameUnit: 'Renommer l’unité',
    unitNameRequired: 'Saisissez un libellé d’unité.',
    defaultAmount: 'Unité par défaut',
    defaultAmountNone: 'Aucune unité par défaut',
    defaultAmountArchived: 'archivée',
    qualitativePreset: 'Quantité qualitative prédéfinie',
    qualitativePresetFreeText: 'Saisir une quantité personnalisée',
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
    searchEventsPlaceholder: 'Événement, repas, plat ou recette',
    noEventSearchResults: 'Aucun événement ne correspond à la recherche.',
    searchIngredients: 'Rechercher des ingrédients',
    language: 'Langue',
    systemLanguage: 'Suivre la langue du système',
    english: 'Anglais',
    french: 'Français',
    theme: 'Apparence',
    systemTheme: 'Suivre l’apparence du système',
    lightTheme: 'Clair',
    darkTheme: 'Sombre',
    exportTemplate: 'Modèle d’export PDF',
    cookbookTemplate: 'Livre de recettes',
    kitchenSheetTemplate: 'Fiche de cuisine',
    loadError: 'Les paramètres de l’application n’ont pas pu être chargés.',
    saveError: 'Les paramètres n’ont pas pu être enregistrés.',
    recipeEntryTitle: 'Ajouter une recette',
    editRecipe: 'Modifier la recette',
    duplicateRecipe: 'Dupliquer la recette',
    copySuffix: ' (copie)',
    title: 'Titre',
    titleRequired: 'Saisissez un titre de recette.',
    yieldRequired: 'Saisissez un rendement entier positif.',
    description: 'Description',
    yield: 'Rendement (couverts)',
    prepTimeLabel: 'Préparation',
    cookTimeLabel: 'Cuisson',
    minutesShort: 'min',
    preparationTime: 'Préparation (minutes)',
    cookingTime: 'Cuisson (minutes)',
    preparationSteps: 'Étapes de préparation (une par ligne)',
    tags: 'Mots-clés (séparés par des virgules)',
    saveRecipe: 'Enregistrer la recette',
    exportPdf: 'Exporter en PDF',
    exportPdfError: 'Le PDF n’a pas pu être exporté.',
    openRecipeDetails: 'Ouvrir les détails de la recette',
    closeRecipeDetails: 'Fermer les détails de la recette',
    preparationHeading: 'Préparation',
    cancel: 'Annuler',
    incomplete: 'Incomplète',
    complete: 'Complète',
    searchRecipes: 'Rechercher des recettes',
    noSearchResults: 'Aucune recette ne correspond à votre recherche.',
    loadRecipesError: 'La bibliothèque de recettes n’a pas pu être chargée.',
    saveRecipeError: 'La recette n’a pas pu être enregistrée.',
    ingredientName: 'Nom de l’ingrédient',
    ingredientNameRequired: 'Saisissez un nom d’ingrédient.',
    newIngredientName: 'Nom du nouvel ingrédient',
    addIngredient: 'Ajouter un ingrédient',
    createAndUse: 'Créer et utiliser',
    renameIngredient: 'Renommer',
    saveIngredient: 'Enregistrer l’ingrédient',
    loadIngredientsError: 'Le catalogue d’ingrédients n’a pas pu être chargé.',
    saveIngredientError: 'L’ingrédient n’a pas pu être enregistré.',
    loadUnitsError: 'Le catalogue d’unités n’a pas pu être chargé.',
    saveUnitError: 'L’unité n’a pas pu être enregistrée.',
    saveQualitativeAmountError: 'La quantité qualitative n’a pas pu être enregistrée.',
    addIngredientLine: 'Ajouter à la recette',
    editIngredientLine: 'Modifier la ligne',
    updateIngredientLine: 'Enregistrer la ligne',
    ingredientLines: 'Ingrédients de la recette',
    chooseIngredient: 'Choisir un ingrédient',
    noIngredientSearchResults: 'Aucun ingrédient ne correspond à votre recherche.',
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
    noUnit: 'Sans unité',
    massUnits: 'Masse',
    volumeUnits: 'Volume',
    countUnits: 'Comptage',
    customCountUnit: 'Unité personnalisée',
    moveUp: 'Monter',
    moveDown: 'Descendre',
    remove: 'Retirer',
    mealService: 'Service',
    course: 'Plat',
    chooseRecipe: 'Choisir une recette',
    noRecipeSearchResults: 'Aucune recette ne correspond à votre recherche.',
    eventEntryTitle: 'Planifier un événement',
    eventEntryDescription: 'Créez un plan d’événement avec des services et des plats.',
    backToRecipes: 'Retour aux recettes',
    backToEvents: 'Retour aux événements',
    eventName: 'Nom de l’événement',
    eventNameRequired: 'Saisissez un nom d’événement.',
    defaultGuestCount: 'Couverts par défaut',
    guestCountRequired: 'Saisissez un nombre entier positif de couverts.',
    mealServiceNameRequired: 'Donnez un nom à chaque service.',
    courseNameRequired: 'Donnez un nom à chaque plat.',
    requiredFieldsHint: 'Les champs marqués * sont obligatoires pour enregistrer.',
    addMealService: 'Ajouter un service',
    mealServiceName: 'Nom du service',
    mealServiceDateTime: 'Date et heure',
    mealServiceGuestCount: 'Couverts du service',
    addCourse: 'Ajouter un plat',
    courseName: 'Nom du plat',
    courseGuestCount: 'Couverts du plat',
    recipe: 'Recette',
    addRecipeToCourse: 'Ajouter',
    recipeEntries: 'Entrées de recette',
    recipeEntryGuestCount: 'Couverts de la recette',
    inheritedFromEvent: 'Hérité de l’événement',
    inheritedFromService: 'Hérité du service',
    inheritedFromCourse: 'Hérité du plat',
    moveServiceUp: 'Monter le service',
    moveServiceDown: 'Descendre le service',
    moveCourseUp: 'Monter le plat',
    moveCourseDown: 'Descendre le plat',
    removeMealService: 'Retirer le service',
    removeCourse: 'Retirer le plat',
    reorderRecipe: 'Réordonner la recette',
    exportEventPdf: 'Exporter l’événement en PDF',
    exportRecipeSheet: 'Exporter la feuille de recettes',
    recipeSheetTitle: 'Exporter la feuille de recettes',
    recipeSheetServings: 'Couverts',
    recipeSheetServingsRequired: 'Saisissez un nombre entier positif de couverts.',
    recipeSheetRecipes: 'Recettes à inclure',
    recipeSheetNoRecipesSelected: 'Sélectionnez au moins une recette.',
    recipeSheetExport: 'Exporter',
    recipeSheetError: 'La feuille de recettes n’a pas pu être exportée.',
    noEligibleRecipes: 'Complétez une recette avant de l’ajouter à un événement.',
    saveEvent: 'Enregistrer l’événement',
    editEvent: 'Modifier',
    deleteEvent: 'Supprimer',
    deleteEventConfirmation: 'Supprimer cet événement et son plan ?',
    noEvents: 'Aucun événement pour le moment',
    mealServicesShort: 'repas',
    upcomingEvents: 'À venir',
    pastEvents: 'Passés',
    undatedEvents: 'Sans date',
    saveEventError: 'L’événement n’a pas pu être enregistré.',
    archiveRecipes: 'Recettes archivées',
    archiveIngredients: 'Ingrédients archivés',
    archiveUnits: 'Unités archivées',
    archiveQualitativeAmounts: 'Quantités qualitatives archivées',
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

function ingredientGroups(ingredients: Ingredient[], search: string, language: Language): Array<[string, Ingredient[]]> {
  const query = search.trim().toLocaleLowerCase(language)
  const groups = new Map<string, Ingredient[]>()
  for (const ingredient of ingredients) {
    if (query && !ingredient.name.toLocaleLowerCase(language).includes(query)) continue
    const letter = ingredient.name.trim().charAt(0).toLocaleUpperCase(language) || '#'
    const group = groups.get(letter)
    if (group) group.push(ingredient)
    else groups.set(letter, [ingredient])
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right, language))
    .map(([letter, items]) => [
      letter,
      [...items].sort((left, right) =>
        left.name.localeCompare(right.name, language, { sensitivity: 'base' }),
      ),
    ])
}

function RenameIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 13.6V16h2.4l7.1-7.1-2.4-2.4L4 13.6Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="m13.9 4.9 1.2-1.2a1.4 1.4 0 0 1 2 2l-1.2 1.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function ArchiveIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M3.5 5.5h13M5.5 5.5v9.5h9V5.5M8 8.5v4M12 8.5v4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="m4.5 10.5 3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="m5.5 5.5 9 9M14.5 5.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function PdfIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5 2.5h6l4 4v11H5v-15Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M11 2.5v4h4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M7.5 10.5h5M7.5 13h3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function SheetIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <rect x="3.5" y="3.5" width="13" height="13" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3.5 7.5h13M8 7.5v9" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M4 5.5h12M8 5.5v-2h4v2M6 5.5l.7 11h6.6l.7-11M8.5 8.5v5M11.5 8.5v5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function DefaultAmountField({
  id,
  value,
  units,
  presets,
  archivedUnits = [],
  archivedPresets = [],
  text,
  language,
  onChange,
}: {
  id: string
  value: string
  units: Unit[]
  presets: QualitativeAmountPreset[]
  archivedUnits?: ArchivedUnit[]
  archivedPresets?: ArchivedQualitativeAmountPreset[]
  text: RecipeListText
  language: Language
  onChange: (value: string) => void
}) {
  const selected = parseDefaultAmountSelection(value)
  const selectedUnit = selected?.kind === 'unit' ? selected.unit : null
  const selectedPresetId = selected?.kind === 'qualitativePreset'
    ? selected.qualitativePresetId
    : null
  const selectedArchivedUnit = selectedUnit === null || selectedUnit.kind === 'mass' || selectedUnit.kind === 'volume'
    ? undefined
    : archivedUnits.find(
        ({ unit }) =>
          (unit.origin === 'builtInCount' ? 'builtInCount' : 'customCount') === selectedUnit.kind
          && sameCatalogLabel(unit.label, selectedUnit.value),
      )?.unit
  const selectedArchivedPreset = selectedPresetId === null
    ? undefined
    : archivedPresets.find(({ preset }) => preset.id === selectedPresetId)?.preset
  const unitChoices = selectedArchivedUnit
    ? [...units, selectedArchivedUnit]
    : units
  const presetChoices = selectedArchivedPreset
    ? [...presets, selectedArchivedPreset]
    : presets
  const options: SelectMenuOption[] = [
    { value: '', label: text.defaultAmountNone },
    { value: 'unit:mass:g', label: 'g', group: text.massUnits },
    { value: 'unit:mass:kg', label: 'kg', group: text.massUnits },
    { value: 'unit:volume:ml', label: 'ml', group: text.volumeUnits },
    { value: 'unit:volume:l', label: 'L', group: text.volumeUnits },
    ...unitChoices.map((unit) => ({
      value: `unit:${unit.origin === 'builtInCount' ? 'builtInCount' : 'customCount'}:${unit.label}`,
      label: `${catalogUnitLabel(unit, language)}${unit.isArchived ? ` (${text.defaultAmountArchived})` : ''}`,
      group: text.countUnits,
    })),
    ...presetChoices.map((preset) => ({
      value: `preset:${preset.id}`,
      label: `${preset.label}${preset.isArchived ? ` (${text.defaultAmountArchived})` : ''}`,
      group: text.qualitativeAmountsHeading,
    })),
  ]
  return (
    <SelectMenu
      id={id}
      label={text.defaultAmount}
      value={value}
      options={options}
      onChange={onChange}
    />
  )
}

function App() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [ingredients, setIngredients] = useState<Ingredient[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [qualitativePresets, setQualitativePresets] = useState<QualitativeAmountPreset[]>([])
  const [archivedRecipes, setArchivedRecipes] = useState<ArchivedRecipe[]>([])
  const [archivedIngredients, setArchivedIngredients] = useState<ArchivedIngredient[]>([])
  const [archivedUnits, setArchivedUnits] = useState<ArchivedUnit[]>([])
  const [archivedQualitativePresets, setArchivedQualitativePresets] = useState<
    ArchivedQualitativeAmountPreset[]
  >([])
  const [recipeSearch, setRecipeSearch] = useState('')
  const [eventSearch, setEventSearch] = useState('')
  const [ingredientSearch, setIngredientSearch] = useState('')
  const [ingredientTab, setIngredientTab] = useState<'ingredients' | 'units'>('ingredients')
  const [recipeDraft, setRecipeDraft] = useState<RecipeDraft | null>(null)
  const [events, setEvents] = useState<EventPlan[]>([])
  const [eventDraft, setEventDraft] = useState<EventDraft | null>(null)
  const [eventError, setEventError] = useState<string | null>(null)
  const [recipeError, setRecipeError] = useState<string | null>(null)
  const [ingredientName, setIngredientName] = useState('')
  const [ingredientDefault, setIngredientDefault] = useState('')
  const [editingIngredientId, setEditingIngredientId] = useState<number | null>(null)
  const [editingIngredientName, setEditingIngredientName] = useState('')
  const [editingIngredientDefault, setEditingIngredientDefault] = useState('')
  const [ingredientError, setIngredientError] = useState<string | null>(null)
  const [unitName, setUnitName] = useState('')
  const [presetName, setPresetName] = useState('')
  const [editingUnitId, setEditingUnitId] = useState<number | null>(null)
  const [editingUnitName, setEditingUnitName] = useState('')
  const [editingPresetId, setEditingPresetId] = useState<number | null>(null)
  const [editingPresetName, setEditingPresetName] = useState('')
  const [unitsError, setUnitsError] = useState<string | null>(null)
  const [archivedError, setArchivedError] = useState<string | null>(null)
  const [savingRecipe, setSavingRecipe] = useState(false)
  const [activeScreen, setActiveScreen] = useState<Screen>('recipes')
  const [systemDark, setSystemDark] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [libraryStatus, setLibraryStatus] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [recipeSheetEvent, setRecipeSheetEvent] = useState<EventPlan | null>(null)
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
    let active = true
    Promise.all([
      invoke<Unit[]>('list_units'),
      invoke<QualitativeAmountPreset[]>('list_qualitative_amount_presets'),
    ])
      .then(([loadedUnits, loadedPresets]) => {
        if (active) {
          setUnits(loadedUnits)
          setQualitativePresets(loadedPresets)
        }
      })
      .catch(() => {
        if (active) setUnitsError(copy[getSystemLanguage()].loadUnitsError)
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
      invoke<ArchivedUnit[]>('list_archived_units'),
      invoke<ArchivedQualitativeAmountPreset[]>('list_archived_qualitative_amount_presets'),
    ])
      .then(([loadedRecipes, loadedIngredients, loadedUnits, loadedPresets]) => {
        if (active) {
          setArchivedRecipes(loadedRecipes)
          setArchivedIngredients(loadedIngredients)
          setArchivedUnits(loadedUnits)
          setArchivedQualitativePresets(loadedPresets)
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
    if (activeScreen !== 'ingredients' && activeScreen !== 'new-recipe') return
    let active = true
    Promise.all([
      invoke<ArchivedUnit[]>('list_archived_units'),
      invoke<ArchivedQualitativeAmountPreset[]>('list_archived_qualitative_amount_presets'),
    ])
      .then(([loadedUnits, loadedPresets]) => {
        if (active) {
          setArchivedUnits(loadedUnits)
          setArchivedQualitativePresets(loadedPresets)
        }
      })
      .catch(() => {})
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
  const showRecipeWelcome = recipes.length === 0 && !recipeSearch.trim()
  const displayedRecipes = recipeSearch.trim()
    ? recipes
    : [...recipes].sort((left, right) =>
        left.title.localeCompare(right.title, language, { sensitivity: 'base' }),
      )
  const ingredientSections = ingredientGroups(ingredients, ingredientSearch, language)

  function openRecipeForm(recipe?: Recipe, duplicate = false) {
    setRecipeError(null)
    setRecipeDraft(recipe
      ? {
          id: duplicate ? null : recipe.id,
          title: duplicate ? `${recipe.title}${text.copySuffix}` : recipe.title,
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
    const recipeYield = parseGuestCount(recipeDraft.yield)
    if (recipeYield === null) {
      setRecipeError(text.yieldRequired)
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
          yield: recipeYield,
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
    } catch {
      setRecipeError(text.saveRecipeError)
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
    const guestCount = parseGuestCount(eventDraft.guestCount)
    if (guestCount === null) {
      setEventError(text.guestCountRequired)
      return
    }
    for (const service of eventDraft.mealServices) {
      if (!service.name.trim()) {
        setEventError(text.mealServiceNameRequired)
        return
      }
      if (service.guestCount !== '' && parseGuestCount(service.guestCount) === null) {
        setEventError(text.guestCountRequired)
        return
      }
      for (const course of service.courses) {
        if (!course.name.trim()) {
          setEventError(text.courseNameRequired)
          return
        }
        if (course.guestCount !== '' && parseGuestCount(course.guestCount) === null) {
          setEventError(text.guestCountRequired)
          return
        }
        for (const entry of course.entries) {
          if (entry.recipeId === null) {
            setEventError(text.noEligibleRecipes)
            return
          }
          if (
            entry.guestCount !== '' &&
            parseGuestCount(entry.guestCount) === null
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

  async function createIngredient(
    name: string,
    defaultAmount: IngredientDefaultAmountInput | null = null,
  ): Promise<Ingredient> {
    const created = await invoke<Ingredient>('create_ingredient', { name, defaultAmount })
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
      await createIngredient(
        ingredientName,
        parseDefaultAmountSelection(ingredientDefault),
      )
      setIngredientName('')
      setIngredientDefault('')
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
      const nextDefault = parseDefaultAmountSelection(editingIngredientDefault)
      if (defaultAmountSelection(nextDefault) !== defaultAmountSelection(renamed.defaultAmount)) {
        renamed = await invoke<Ingredient>('set_ingredient_default_amount', {
          id: editingIngredientId,
          defaultAmount: nextDefault,
        })
      }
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

  async function createUnit(label: string): Promise<Unit> {
    const created = await invoke<Unit>('create_unit', { label })
    setUnits((current) => [...current, created])
    return created
  }

  async function handleAddUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setUnitsError(null)
    try {
      await createUnit(unitName)
      setUnitName('')
    } catch {
      setUnitsError(text.saveUnitError)
    }
  }

  async function handleRenameUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editingUnitId === null) return
    setUnitsError(null)
    try {
      const renamed = await invoke<Unit>('rename_unit', {
        id: editingUnitId,
        label: editingUnitName,
      })
      setUnits((current) =>
        current.map((unit) => unit.id === renamed.id ? renamed : unit),
      )
      setEditingUnitId(null)
      await Promise.all([reloadRecipes(), reloadIngredients()])
    } catch {
      setUnitsError(text.saveUnitError)
    }
  }

  async function archiveUnit(id: number) {
    setUnitsError(null)
    try {
      await invoke('archive_unit', { id })
      setUnits((current) => current.filter((unit) => unit.id !== id))
      await Promise.all([reloadIngredients(), reloadArchivedCatalogs()])
    } catch {
      setUnitsError(text.archivedActionError)
    }
  }

  async function createQualitativePreset(label: string): Promise<QualitativeAmountPreset> {
    const created = await invoke<QualitativeAmountPreset>('create_qualitative_amount_preset', {
      label,
    })
    setQualitativePresets((current) => [...current, created])
    return created
  }

  async function handleAddQualitativePreset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setUnitsError(null)
    try {
      await createQualitativePreset(presetName)
      setPresetName('')
    } catch {
      setUnitsError(text.saveQualitativeAmountError)
    }
  }

  async function handleRenameQualitativePreset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editingPresetId === null) return
    setUnitsError(null)
    try {
      const renamed = await invoke<QualitativeAmountPreset>(
        'rename_qualitative_amount_preset',
        { id: editingPresetId, label: editingPresetName },
      )
      setQualitativePresets((current) =>
        current.map((preset) => preset.id === renamed.id ? renamed : preset),
      )
      setEditingPresetId(null)
      await reloadIngredients()
    } catch {
      setUnitsError(text.saveQualitativeAmountError)
    }
  }

  async function archiveQualitativePreset(id: number) {
    setUnitsError(null)
    try {
      await invoke('archive_qualitative_amount_preset', { id })
      setQualitativePresets((current) => current.filter((preset) => preset.id !== id))
      await Promise.all([reloadIngredients(), reloadArchivedCatalogs()])
    } catch {
      setUnitsError(text.archivedActionError)
    }
  }

  async function reloadRecipes() {
    try {
      const loadedRecipes = await invoke<Recipe[]>('list_recipes', {
        query: recipeSearch.trim() || null,
      })
      setRecipes(loadedRecipes)
    } catch {
      setError(text.loadRecipesError)
    }
  }

  async function reloadIngredients() {
    try {
      const loadedIngredients = await invoke<Ingredient[]>('list_ingredients')
      setIngredients(loadedIngredients)
    } catch {
      setError(text.loadIngredientsError)
    }
  }

  async function reloadArchivedCatalogs() {
    try {
      const [loadedUnits, loadedPresets] = await Promise.all([
        invoke<ArchivedUnit[]>('list_archived_units'),
        invoke<ArchivedQualitativeAmountPreset[]>('list_archived_qualitative_amount_presets'),
      ])
      setArchivedUnits(loadedUnits)
      setArchivedQualitativePresets(loadedPresets)
    } catch {
      setUnitsError(text.archivedLoadError)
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

  async function restoreUnit(item: ArchivedUnit) {
    setArchivedError(null)
    try {
      const unit = await invoke<Unit>('restore_unit', { id: item.unit.id })
      setArchivedUnits((current) => current.filter(({ unit: archived }) => archived.id !== unit.id))
      setUnits((current) => [...current, unit])
      await reloadIngredients()
    } catch {
      setArchivedError(text.archivedActionError)
    }
  }

  async function deleteArchivedUnit(item: ArchivedUnit) {
    if (item.referenceCount > 0 || !window.confirm(text.deleteArchivedConfirmation)) return
    setArchivedError(null)
    try {
      await invoke('delete_archived_unit', { id: item.unit.id })
      setArchivedUnits((current) => current.filter(({ unit }) => unit.id !== item.unit.id))
    } catch {
      setArchivedError(text.archivedActionError)
    }
  }

  async function restoreQualitativePreset(item: ArchivedQualitativeAmountPreset) {
    setArchivedError(null)
    try {
      const preset = await invoke<QualitativeAmountPreset>(
        'restore_qualitative_amount_preset',
        { id: item.preset.id },
      )
      setArchivedQualitativePresets((current) =>
        current.filter(({ preset: archived }) => archived.id !== preset.id),
      )
      setQualitativePresets((current) => [...current, preset])
      await reloadIngredients()
    } catch {
      setArchivedError(text.archivedActionError)
    }
  }

  async function deleteArchivedQualitativePreset(item: ArchivedQualitativeAmountPreset) {
    if (item.referenceCount > 0 || !window.confirm(text.deleteArchivedConfirmation)) return
    setArchivedError(null)
    try {
      await invoke('delete_archived_qualitative_amount_preset', { id: item.preset.id })
      setArchivedQualitativePresets((current) =>
        current.filter(({ preset }) => preset.id !== item.preset.id),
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
            {text.ingredientsAndUnits}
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
        {exportError && <p className="recipe-error" role="alert">{exportError}</p>}
        {activeScreen === 'recipes' && (
          <section id="recipes" aria-labelledby="page-title">
            <div className="page-heading">
              <p className="eyebrow">{language === 'fr' ? 'VOTRE COLLECTION' : 'YOUR COLLECTION'}</p>
              <h1 id="page-title">{text.recipes}</h1>
            </div>
            {archivedError && <p className="recipe-error" role="alert">{archivedError}</p>}
            {showRecipeWelcome && (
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
            {showRecipeWelcome && <p className="empty-list-label">{text.noRecipes}</p>}
            {!showRecipeWelcome && (
              <RecipeList
                recipes={displayedRecipes}
                search={recipeSearch}
                text={text}
                language={language}
                onSearchChange={setRecipeSearch}
                onAdd={() => openRecipeForm()}
                onEdit={openRecipeForm}
                onDuplicate={(recipe) => openRecipeForm(recipe, true)}
                onArchive={archiveRecipe}
                onExport={async (recipe) => {
                  setExportError(null)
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
                    }
                  } catch (exportError) {
                    setExportError(exportErrorMessage(exportError, text.exportPdfError))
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
              <form className="recipe-form" noValidate onSubmit={handleSaveRecipe}>
                <p className="form-required-hint">{text.requiredFieldsHint}</p>
                <label>
                  <span>{text.title}<RequiredMark /></span>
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
                    <span>{text.yield}<RequiredMark /></span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      required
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
                  units={units}
                  qualitativePresets={qualitativePresets}
                  archivedQualitativePresets={archivedQualitativePresets}
                  lines={recipeDraft.ingredientLines}
                  text={text}
                  language={language}
                  onLinesChange={(ingredientLines) =>
                    setRecipeDraft({ ...recipeDraft, ingredientLines })
                  }
                  onCreateIngredient={createIngredient}
                  onCreateUnit={createUnit}
                  onCreateQualitativePreset={createQualitativePreset}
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
              <h1 id="page-title">{text.ingredientsAndUnits}</h1>
            </div>
            {archivedError && <p className="recipe-error" role="alert">{archivedError}</p>}
            <div className="catalog-tabs" role="tablist" aria-label={text.ingredientsAndUnits}>
              <button
                type="button"
                role="tab"
                aria-selected={ingredientTab === 'ingredients'}
                className={ingredientTab === 'ingredients' ? 'catalog-tab active' : 'catalog-tab'}
                onClick={() => setIngredientTab('ingredients')}
              >
                {text.ingredientsTab}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ingredientTab === 'units'}
                className={ingredientTab === 'units' ? 'catalog-tab active' : 'catalog-tab'}
                onClick={() => setIngredientTab('units')}
              >
                {text.unitsTab}
              </button>
            </div>
            {ingredientTab === 'ingredients' && (
              <>
                <div className="ingredient-toolbar">
                  <label className="ingredient-search">
                    <span className="sr-only">{text.searchIngredients}</span>
                    <input
                      type="search"
                      value={ingredientSearch}
                      placeholder={text.searchIngredients}
                      onChange={(event) => setIngredientSearch(event.target.value)}
                    />
                  </label>
                  <form className="ingredient-create-form" onSubmit={handleAddIngredient}>
                    <label>
                      <span className="sr-only">{text.newIngredientName}</span>
                      <input
                        aria-label={text.newIngredientName}
                        placeholder={text.newIngredientName}
                        required
                        value={ingredientName}
                        onChange={(event) => setIngredientName(event.target.value)}
                      />
                    </label>
                    <DefaultAmountField
                      id="new-ingredient-default"
                      value={ingredientDefault}
                      units={units}
                      presets={qualitativePresets}
                      archivedUnits={archivedUnits}
                      archivedPresets={archivedQualitativePresets}
                      text={text}
                      language={language}
                      onChange={setIngredientDefault}
                    />
                    <button type="submit" className="button button-primary">{text.addIngredient}</button>
                  </form>
                </div>
                {ingredientError && <p className="recipe-error" role="alert">{ingredientError}</p>}
                {ingredientSections.length === 0 ? (
                  <p className="empty-list-label">{text.noIngredientSearchResults}</p>
                ) : (
                  <div className="ingredient-index-groups">
                    {ingredientSections.map(([letter, items]) => (
                      <section className="ingredient-index-group" key={letter}>
                        <h2 className="ingredient-index-letter">{letter} <span>{items.length}</span></h2>
                        <ul className="ingredient-index-list">
                          {items.map((ingredient) => (
                            <li className="ingredient-index-row" key={ingredient.id}>
                              {editingIngredientId === ingredient.id ? (
                                <form className="ingredient-index-rename" onSubmit={handleRenameIngredient}>
                                  <label className="sr-only" htmlFor={`ingredient-name-${ingredient.id}`}>
                                    {text.ingredientName}
                                  </label>
                                  <input
                                    id={`ingredient-name-${ingredient.id}`}
                                    required
                                    autoFocus
                                    value={editingIngredientName}
                                    onChange={(event) => setEditingIngredientName(event.target.value)}
                                  />
                                  <DefaultAmountField
                                    id={`ingredient-default-${ingredient.id}`}
                                    value={editingIngredientDefault}
                                    units={units}
                                    presets={qualitativePresets}
                                    archivedUnits={archivedUnits}
                                    archivedPresets={archivedQualitativePresets}
                                    text={text}
                                    language={language}
                                    onChange={setEditingIngredientDefault}
                                  />
                                  <button
                                    type="submit"
                                    className="icon-button"
                                    aria-label={text.saveIngredient}
                                    title={text.saveIngredient}
                                  >
                                    <CheckIcon />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-button"
                                    aria-label={text.cancel}
                                    title={text.cancel}
                                    onClick={() => setEditingIngredientId(null)}
                                  >
                                    <CloseIcon />
                                  </button>
                                </form>
                              ) : (
                                <>
                                  <span className="ingredient-index-name">{ingredient.name}</span>
                                  {ingredient.defaultAmount && (
                                    <span className="ingredient-index-default">
                                      {defaultAmountLabel(ingredient.defaultAmount, language)}
                                      {ingredient.defaultAmount.isArchived
                                        && ` (${text.defaultAmountArchived})`}
                                    </span>
                                  )}
                                  <span className="ingredient-index-actions">
                                    <button
                                      type="button"
                                      className="icon-button"
                                      aria-label={`${text.renameIngredient} ${ingredient.name}`}
                                      title={text.renameIngredient}
                                      onClick={() => {
                                        setEditingIngredientId(ingredient.id)
                                        setEditingIngredientName(ingredient.name)
                                        setEditingIngredientDefault(
                                          defaultAmountSelection(ingredient.defaultAmount),
                                        )
                                      }}
                                    >
                                      <RenameIcon />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-button icon-button-danger"
                                      aria-label={`${text.archive} ${ingredient.name}`}
                                      title={text.archive}
                                      onClick={() => archiveIngredient(ingredient.id)}
                                    >
                                      <ArchiveIcon />
                                    </button>
                                  </span>
                                </>
                              )}
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                )}
              </>
            )}
            {ingredientTab === 'units' && (
              <div className="unit-manager">
                {unitsError && <p className="recipe-error" role="alert">{unitsError}</p>}
                <section aria-labelledby="count-units-heading">
                  <h2 id="count-units-heading">{text.countUnitsHeading}</h2>
                  <form className="ingredient-create-form" onSubmit={handleAddUnit}>
                    <label>
                      <span className="sr-only">{text.newUnitName}</span>
                      <input
                        aria-label={text.newUnitName}
                        placeholder={text.newUnitName}
                        required
                        value={unitName}
                        onChange={(event) => setUnitName(event.target.value)}
                      />
                    </label>
                    <button type="submit" className="button button-primary">{text.addUnit}</button>
                  </form>
                  {units.length === 0 ? (
                    <p className="empty-list-label">{text.noArchivedItems}</p>
                  ) : (
                    <ul className="ingredient-catalog">
                      {units.map((unit) => (
                        <li key={unit.id}>
                          {editingUnitId === unit.id ? (
                            <form className="ingredient-rename-form" onSubmit={handleRenameUnit}>
                              <input
                                aria-label={text.renameUnit}
                                required
                                autoFocus
                                value={editingUnitName}
                                onChange={(event) => setEditingUnitName(event.target.value)}
                              />
                              <button
                                type="submit"
                                className="icon-button"
                                aria-label={text.saveUnit}
                                title={text.saveUnit}
                              >
                                <CheckIcon />
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={text.cancel}
                                title={text.cancel}
                                onClick={() => setEditingUnitId(null)}
                              >
                                <CloseIcon />
                              </button>
                            </form>
                          ) : (
                            <>
                              <span>{catalogUnitLabel(unit, language)}</span>
                              <span className="ingredient-index-actions">
                                {unit.origin === 'customCount' && (
                                  <button
                                    type="button"
                                    className="icon-button"
                                    aria-label={`${text.renameUnit} ${unit.label}`}
                                    title={text.renameUnit}
                                    onClick={() => {
                                      setEditingUnitId(unit.id)
                                      setEditingUnitName(unit.label)
                                    }}
                                  >
                                    <RenameIcon />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="icon-button icon-button-danger"
                                  aria-label={`${text.archive} ${unit.label}`}
                                  title={text.archive}
                                  onClick={() => archiveUnit(unit.id)}
                                >
                                  <ArchiveIcon />
                                </button>
                              </span>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section aria-labelledby="qualitative-amounts-heading">
                  <h2 id="qualitative-amounts-heading">{text.qualitativeAmountsHeading}</h2>
                  <form className="ingredient-create-form" onSubmit={handleAddQualitativePreset}>
                    <label>
                      <span className="sr-only">{text.newQualitativeAmountName}</span>
                      <input
                        aria-label={text.newQualitativeAmountName}
                        placeholder={text.newQualitativeAmountName}
                        required
                        value={presetName}
                        onChange={(event) => setPresetName(event.target.value)}
                      />
                    </label>
                    <button type="submit" className="button button-primary">
                      {text.addQualitativeAmount}
                    </button>
                  </form>
                  {qualitativePresets.length === 0 ? (
                    <p className="empty-list-label">{text.noArchivedItems}</p>
                  ) : (
                    <ul className="ingredient-catalog">
                      {qualitativePresets.map((preset) => (
                        <li key={preset.id}>
                          {editingPresetId === preset.id ? (
                            <form className="ingredient-rename-form" onSubmit={handleRenameQualitativePreset}>
                              <input
                                aria-label={text.renameIngredient}
                                required
                                autoFocus
                                value={editingPresetName}
                                onChange={(event) => setEditingPresetName(event.target.value)}
                              />
                              <button
                                type="submit"
                                className="icon-button"
                                aria-label={text.saveQualitativeAmount}
                                title={text.saveQualitativeAmount}
                              >
                                <CheckIcon />
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={text.cancel}
                                title={text.cancel}
                                onClick={() => setEditingPresetId(null)}
                              >
                                <CloseIcon />
                              </button>
                            </form>
                          ) : (
                            <>
                              <span>{preset.label}</span>
                              <span className="ingredient-index-actions">
                                <button
                                  type="button"
                                  className="icon-button"
                                  aria-label={`${text.renameIngredient} ${preset.label}`}
                                  title={text.renameIngredient}
                                  onClick={() => {
                                    setEditingPresetId(preset.id)
                                    setEditingPresetName(preset.label)
                                  }}
                                >
                                  <RenameIcon />
                                </button>
                                <button
                                  type="button"
                                  className="icon-button icon-button-danger"
                                  aria-label={`${text.archive} ${preset.label}`}
                                  title={text.archive}
                                  onClick={() => archiveQualitativePreset(preset.id)}
                                >
                                  <ArchiveIcon />
                                </button>
                              </span>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            )}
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
            <section aria-labelledby="archived-units-heading">
              <h2 id="archived-units-heading">{text.archiveUnits}</h2>
              {archivedUnits.length === 0 ? (
                <p>{text.noArchivedItems}</p>
              ) : (
                <ul className="ingredient-catalog">
                  {archivedUnits.map((item) => (
                    <li key={item.unit.id}>
                      <span>{catalogUnitLabel(item.unit, language)}</span>
                      {item.referenceCount > 0 && <span>{text.referencedItem}</span>}
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-label={`${text.restore} ${item.unit.label}`}
                        onClick={() => restoreUnit(item)}
                      >
                        {text.restore}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-label={`${text.deletePermanently} ${item.unit.label}`}
                        disabled={item.referenceCount > 0}
                        onClick={() => deleteArchivedUnit(item)}
                      >
                        {text.deletePermanently}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="archived-qualitative-amounts-heading">
              <h2 id="archived-qualitative-amounts-heading">{text.archiveQualitativeAmounts}</h2>
              {archivedQualitativePresets.length === 0 ? (
                <p>{text.noArchivedItems}</p>
              ) : (
                <ul className="ingredient-catalog">
                  {archivedQualitativePresets.map((item) => (
                    <li key={item.preset.id}>
                      <span>{item.preset.label}</span>
                      {item.referenceCount > 0 && <span>{text.referencedItem}</span>}
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-label={`${text.restore} ${item.preset.label}`}
                        onClick={() => restoreQualitativePreset(item)}
                      >
                        {text.restore}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-label={`${text.deletePermanently} ${item.preset.label}`}
                        disabled={item.referenceCount > 0}
                        onClick={() => deleteArchivedQualitativePreset(item)}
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
                            <h3>{event.name}</h3>
                            <p>{formatServings(event.guestCount, language)}</p>
                            {isEventIncomplete(event) && (
                              <p className="recipe-status incomplete">{text.incomplete}</p>
                            )}
                          </div>
                          <div className="event-actions">
                            <div className="event-action-group">
                              <button
                                type="button"
                                className="button button-secondary"
                                title={text.exportEventPdf}
                                onClick={async () => {
                                  const outputPath = await save({
                                    defaultPath: `${event.name}.pdf`,
                                    filters: [{ name: 'PDF', extensions: ['pdf'] }],
                                  })
                                  if (outputPath) {
                                    setExportError(null)
                                    try {
                                      await invoke('export_event_pdf', {
                                        eventId: event.id,
                                        language,
                                        outputPath,
                                      })
                                    } catch (exportError) {
                                      setExportError(exportErrorMessage(exportError, text.exportPdfError))
                                    }
                                  }
                                }}
                              >
                                <PdfIcon />
                                <span>{text.exportEventPdf}</span>
                              </button>
                              <button
                                type="button"
                                className="button button-secondary"
                                title={text.exportRecipeSheet}
                                disabled={event.mealServices.every((service) =>
                                  service.courses.every((course) => course.entries.length === 0),
                                )}
                                onClick={() => setRecipeSheetEvent(event)}
                              >
                                <SheetIcon />
                                <span>{text.exportRecipeSheet}</span>
                              </button>
                            </div>
                            <div className="event-action-group">
                              <button
                                type="button"
                                className="button button-secondary"
                                title={text.editEvent}
                                onClick={() => openEventForm(event)}
                              >
                                <RenameIcon />
                                <span>{text.editEvent}</span>
                              </button>
                              <button
                                type="button"
                                className="button button-secondary event-action-danger"
                                title={text.deleteEvent}
                                onClick={() => handleDeleteEvent(event.id)}
                              >
                                <TrashIcon />
                                <span>{text.deleteEvent}</span>
                              </button>
                            </div>
                          </div>
                          <div className="event-services">
                            {event.mealServices.map((service) => (
                              <section className="event-service" key={service.id}>
                                <h4>
                                  {service.name}
                                  {service.effectiveGuestCount !== event.guestCount && (
                                    <span className="event-guest-count"> · {formatServings(service.effectiveGuestCount, language)}</span>
                                  )}
                                </h4>
                                {service.courses.map((course) => (
                                  <section className="event-course" key={course.id}>
                                    <h5>
                                      {course.name}
                                      {course.effectiveGuestCount !== service.effectiveGuestCount && (
                                        <span className="event-guest-count"> · {formatServings(course.effectiveGuestCount, language)}</span>
                                      )}
                                    </h5>
                                    {course.entries.length > 0 && (
                                      <ul className="event-entries" aria-label={text.recipeEntries}>
                                        {course.entries.map((entry) => (
                                          <li key={entry.id}>
                                            <strong>{entry.recipeTitle}</strong>
                                            {entry.effectiveGuestCount !== course.effectiveGuestCount && (
                                              <span className="event-guest-count">({formatServings(entry.effectiveGuestCount, language)})</span>
                                            )}
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                  </section>
                                ))}
                              </section>
                            ))}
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
            {recipeSheetEvent && (
              <EventRecipeSheetDialog
                event={recipeSheetEvent}
                language={language}
                text={text}
                onClose={() => setRecipeSheetEvent(null)}
              />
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
              <form className="event-form" noValidate onSubmit={handleSaveEvent}>
                <p className="form-required-hint">{text.requiredFieldsHint}</p>
                <div className="event-form-basics">
                  <label className="event-form-field">
                    <span>{text.eventName}<RequiredMark /></span>
                    <input
                      required
                      value={eventDraft.name}
                      onChange={(change) => setEventDraft({ ...eventDraft, name: change.target.value })}
                    />
                  </label>
                  <EventGuestCountField
                    id="event-default-guest-count"
                    label={text.defaultGuestCount}
                    value={eventDraft.guestCount}
                    language={language}
                    required
                    onChange={(value) => setEventDraft({ ...eventDraft, guestCount: value })}
                  />
                </div>
                {eventDraft.mealServices.map((service, serviceIndex) => {
                  const serviceGuestCount = service.guestCount === ''
                    ? parseGuestCount(eventDraft.guestCount)
                    : parseGuestCount(service.guestCount)
                  return (
                    <fieldset className="event-service-card" key={serviceIndex}>
                      <legend>{service.name || `${text.mealService} ${serviceIndex + 1}`}</legend>
                      <div className="event-form-fields">
                        <label className="event-form-field">
                          <span>{text.mealServiceName}<RequiredMark /></span>
                          <input
                            required
                            value={service.name}
                            onChange={(change) => setEventDraft({
                              ...eventDraft,
                              mealServices: eventDraft.mealServices.map((item, index) =>
                                index === serviceIndex ? { ...item, name: change.target.value } : item),
                            })}
                          />
                        </label>
                        <label className="event-form-field">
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
                        <EventGuestCountField
                          id={`event-service-${serviceIndex}-guest-count`}
                          label={text.mealServiceGuestCount}
                          value={service.guestCount}
                          language={language}
                          inheritedGuestCount={parseGuestCount(eventDraft.guestCount)}
                          inheritedLabel={text.inheritedFromEvent}
                          onChange={(value) => setEventDraft({
                            ...eventDraft,
                            mealServices: eventDraft.mealServices.map((item, index) =>
                              index === serviceIndex ? { ...item, guestCount: value } : item),
                          })}
                        />
                      </div>
                      {service.courses.map((course, courseIndex) => {
                        const courseGuestCount = course.guestCount === ''
                          ? serviceGuestCount
                          : parseGuestCount(course.guestCount)
                        return (
                          <fieldset className="event-course-card" key={courseIndex}>
                            <legend>{course.name || `${text.course} ${courseIndex + 1}`}</legend>
                            <div className="event-form-fields">
                              <label className="event-form-field">
                                <span>{text.courseName}<RequiredMark /></span>
                                <input
                                  required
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
                              <EventGuestCountField
                                id={`event-service-${serviceIndex}-course-${courseIndex}-guest-count`}
                                label={text.courseGuestCount}
                                value={course.guestCount}
                                language={language}
                                inheritedGuestCount={serviceGuestCount}
                                inheritedLabel={text.inheritedFromService}
                                onChange={(value) => setEventDraft({
                                  ...eventDraft,
                                  mealServices: eventDraft.mealServices.map((item, index) =>
                                    index === serviceIndex ? {
                                      ...item,
                                      courses: item.courses.map((entry, entryIndex) =>
                                        entryIndex === courseIndex ? { ...entry, guestCount: value } : entry),
                                    } : item),
                                })}
                              />
                            </div>
                            <EventCourseEntries
                              entries={course.entries}
                              recipes={recipes.filter((recipe) => recipe.isComplete)}
                              text={text}
                              language={language}
                              inheritedGuestCount={courseGuestCount}
                              idPrefix={`event-service-${serviceIndex}-course-${courseIndex}`}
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
                              onReorder={(fromIndex, toIndex) => updateCourse(serviceIndex, courseIndex, (course) => {
                                if (fromIndex === toIndex) return course
                                const entries = [...course.entries]
                                const [moved] = entries.splice(fromIndex, 1)
                                entries.splice(toIndex, 0, moved)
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
                            <div className="event-editor-actions event-course-actions">
                              <ReorderIconButton
                                direction="up"
                                label={`${text.moveCourseUp}: ${course.name || `${text.course} ${courseIndex + 1}`}`}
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
                              />
                              <ReorderIconButton
                                direction="down"
                                label={`${text.moveCourseDown}: ${course.name || `${text.course} ${courseIndex + 1}`}`}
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
                              />
                              <RemoveIconButton
                                label={`${text.removeCourse}: ${course.name || `${text.course} ${courseIndex + 1}`}`}
                                onClick={() => setEventDraft({
                                  ...eventDraft,
                                  mealServices: eventDraft.mealServices.map((item, index) =>
                                    index === serviceIndex ? {
                                      ...item,
                                      courses: item.courses
                                        .filter((_, entryIndex) => entryIndex !== courseIndex)
                                        .map((entry, entryIndex) => ({ ...entry, position: entryIndex })),
                                    } : item),
                                })}
                              />
                            </div>
                          </fieldset>
                        )
                      })}
                    <div className="event-service-actions">
                      <div className="event-editor-actions">
                        <ReorderIconButton
                          direction="up"
                          label={`${text.moveServiceUp}: ${service.name || `${text.mealService} ${serviceIndex + 1}`}`}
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
                        />
                        <ReorderIconButton
                          direction="down"
                          label={`${text.moveServiceDown}: ${service.name || `${text.mealService} ${serviceIndex + 1}`}`}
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
                        />
                        <RemoveIconButton
                          label={`${text.removeMealService}: ${service.name || `${text.mealService} ${serviceIndex + 1}`}`}
                          onClick={() => setEventDraft({
                            ...eventDraft,
                            mealServices: eventDraft.mealServices
                              .filter((_, index) => index !== serviceIndex)
                              .map((item, index) => ({ ...item, position: index })),
                          })}
                        />
                      </div>
                      <button type="button" className="button button-secondary event-add-course" onClick={() => setEventDraft({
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
                    </div>
                  </fieldset>
                  )
                })}
                <button type="button" className="button button-secondary event-add-service" onClick={() => setEventDraft({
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
              <label>
                <span>{text.exportTemplate}</span>
                <select
                  aria-label={text.exportTemplate}
                  value={settings.exportTemplate}
                  onChange={(event) => {
                    const nextSettings = { ...settings, exportTemplate: event.target.value as ExportTemplate }
                    void invoke('save_settings', nextSettings)
                      .then(() => setSettings(nextSettings))
                      .catch(() => setError(text.saveError))
                  }}
                >
                  <option value="cookbook">{text.cookbookTemplate}</option>
                  <option value="kitchen_sheet">{text.kitchenSheetTemplate}</option>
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

const countUnitPluralLabels: Record<Language, Record<string, string>> = {
  en: {
    piece: 'pieces',
    clove: 'cloves',
    can: 'cans',
    bunch: 'bunches',
    slice: 'slices',
    leaf: 'leaves',
    sprig: 'sprigs',
  },
  fr: {
    piece: 'pièces',
    clove: 'gousses',
    can: 'boîtes',
    bunch: 'bottes',
    slice: 'tranches',
    leaf: 'feuilles',
    sprig: 'brins',
  },
}

function isSingularQuantity(quantity: string | null): boolean {
  if (quantity === null || quantity.trim() === '') return false
  const value = Number(quantity)
  return Number.isFinite(value) && value === 1
}

function ingredientUnitLabel(unit: IngredientUnit, language: Language, quantity: string | null = null): string {
  if (unit.kind === 'builtInCount') {
    const labels = isSingularQuantity(quantity) ? countUnitLabels[language] : countUnitPluralLabels[language]
    return labels[unit.value] ?? unit.value
  }
  return unit.value
}

function catalogUnitLabel(unit: Unit, language: Language): string {
  if (unit.origin === 'builtInCount') {
    return countUnitLabels[language][unit.label] ?? unit.label
  }
  return unit.label
}

function sameCatalogLabel(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase()
}

function defaultAmountLabel(amount: IngredientDefaultAmount, language: Language): string {
  if (amount.kind === 'unit' && amount.unit) {
    return ingredientUnitLabel(amount.unit, language, '1')
  }
  return amount.qualitativeAmount ?? ''
}

function defaultAmountSelection(
  amount: IngredientDefaultAmountInput | null | undefined,
): string {
  if (!amount) return ''
  if (amount.kind === 'unit' && amount.unit) {
    return `unit:${amount.unit.kind}:${amount.unit.value}`
  }
  if (amount.kind === 'qualitativePreset' && amount.qualitativePresetId !== null) {
    return `preset:${amount.qualitativePresetId}`
  }
  return ''
}

function parseDefaultAmountSelection(
  selection: string,
): IngredientDefaultAmountInput | null {
  if (!selection) return null
  if (selection.startsWith('unit:')) {
    const rest = selection.slice('unit:'.length)
    const separator = rest.indexOf(':')
    if (separator < 0) return null
    const kind = rest.slice(0, separator)
    const value = rest.slice(separator + 1)
    if (!value || !isIngredientUnitKind(kind)) return null
    return {
      kind: 'unit',
      unit: { kind, value },
      qualitativePresetId: null,
    }
  }
  if (selection.startsWith('preset:')) {
    const id = Number(selection.slice('preset:'.length))
    if (!Number.isInteger(id) || id <= 0) return null
    return {
      kind: 'qualitativePreset',
      unit: null,
      qualitativePresetId: id,
    }
  }
  return null
}

function splitUnitSelection(selection: string): { kind: string; value: string } | null {
  const separator = selection.indexOf(':')
  if (separator < 0) return null
  return { kind: selection.slice(0, separator), value: selection.slice(separator + 1) }
}

function localizeDecimal(value: string, language: Language): string {
  return language === 'fr' ? value.replace('.', ',') : value
}

function formatServings(count: number, language: Language): string {
  return `${count} ${servingUnit(language, count)}`
}

function servingUnit(language: Language, count: number | null): string {
  if (language === 'fr') return count === 1 ? 'couvert' : 'couverts'
  return count === 1 ? 'serving' : 'servings'
}

function parseGuestCount(value: string): number | null {
  const count = Number(value)
  return value !== '' && Number.isInteger(count) && count > 0 ? count : null
}

function isEventIncomplete(event: EventPlan): boolean {
  return !event.name.trim()
    || event.guestCount <= 0
    || event.mealServices.some((service) =>
      !service.name.trim()
      || (service.guestCount !== null && service.guestCount <= 0)
      || service.courses.some((course) =>
        !course.name.trim()
        || (course.guestCount !== null && course.guestCount <= 0)
        || course.entries.some((entry) => entry.guestCount !== null && entry.guestCount <= 0)))
}

function formatIngredientAmount(line: RecipeIngredientLine, language: Language): string {
  if (line.qualitativeAmount) return line.qualitativeAmount
  if (!line.quantity) return ''
  if (!line.unit) return localizeDecimal(line.quantity, language)
  return `${localizeDecimal(line.quantity, language)} ${ingredientUnitLabel(line.unit, language, line.quantity)}`
}

function RecipeList({
  recipes,
  search,
  text,
  language,
  onSearchChange,
  onAdd,
  onEdit,
  onDuplicate,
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
  onDuplicate: (recipe: Recipe) => void
  onArchive: (id: number) => void
  onExport: (recipe: Recipe) => void
}) {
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
            <article
              className="recipe-card recipe-card-trigger-container"
              key={recipe.id}
            >
              <h2>{recipe.title}</h2>
              {!recipe.isComplete && <p className="recipe-status incomplete">{text.incomplete}</p>}
              {recipe.description && <p className="recipe-description">{recipe.description}</p>}
              {recipe.tags.length > 0 && (
                <ul className="recipe-tags" aria-label={text.tags}>
                  {recipe.tags.map((tag, index) => <li key={`${tag}-${index}`}>{tag}</li>)}
                </ul>
              )}
              <button
                type="button"
                className="recipe-card-trigger"
                aria-label={`${text.openRecipeDetails}: ${recipe.title}`}
                aria-haspopup="dialog"
                onClick={() => setSelectedRecipe(recipe)}
              />
            </article>
          ))}
        </div>
      )}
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
                onDuplicate(selectedRecipe)
              }}
            >
              {text.duplicateRecipe}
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
    </div>
  )
}

function EventCourseEntries({
  entries,
  recipes,
  text,
  language,
  inheritedGuestCount,
  idPrefix,
  onAdd,
  onChange,
  onReorder,
  onRemove,
}: {
  entries: EventRecipeEntryInput[]
  recipes: Recipe[]
  text: RecipeListText
  language: Language
  inheritedGuestCount: number | null
  idPrefix: string
  onAdd: (recipeId: number) => void
  onChange: (entryIndex: number, changes: Partial<EventRecipeEntryInput>) => void
  onReorder: (fromIndex: number, toIndex: number) => void
  onRemove: (entryIndex: number) => void
}) {
  const [selectedRecipeId, setSelectedRecipeId] = useState('')
  const [recipeQuery, setRecipeQuery] = useState('')
  const [isRecipeListOpen, setIsRecipeListOpen] = useState(false)
  const [activeRecipeIndex, setActiveRecipeIndex] = useState(-1)
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const matchingRecipes = recipes.filter((recipe) =>
    recipe.title.toLocaleLowerCase(language).includes(recipeQuery.trim().toLocaleLowerCase(language)),
  )
  const selectedRecipe = recipes.find((recipe) => recipe.id === Number(selectedRecipeId))
  const recipePickerId = `${idPrefix}-recipe-picker`
  const recipeListId = `${idPrefix}-recipe-options`

  function chooseRecipe(recipe: Recipe) {
    setSelectedRecipeId(String(recipe.id))
    setRecipeQuery(recipe.title)
    setIsRecipeListOpen(false)
    setActiveRecipeIndex(-1)
  }

  function handleRecipeSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setIsRecipeListOpen(true)
      setActiveRecipeIndex((current) =>
        Math.min(current < 0 ? 0 : current + 1, matchingRecipes.length - 1),
      )
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setIsRecipeListOpen(true)
      setActiveRecipeIndex((current) =>
        current < 0 ? matchingRecipes.length - 1 : Math.max(current - 1, 0),
      )
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (isRecipeListOpen && matchingRecipes[activeRecipeIndex]) {
        chooseRecipe(matchingRecipes[activeRecipeIndex])
      }
    } else if (event.key === 'Escape') {
      setIsRecipeListOpen(false)
    }
  }

  function addEntry() {
    const recipeId = Number(selectedRecipeId)
    if (!Number.isInteger(recipeId) || recipeId <= 0) {
      return
    }
    onAdd(recipeId)
    setSelectedRecipeId('')
    setRecipeQuery('')
  }

  function startDragging(index: number, event: DragEvent<HTMLElement>) {
    setDraggedIndex(index)
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', String(index))
    }
  }

  function dragOverEntry(index: number, event: DragEvent<HTMLElement>) {
    if (draggedIndex === null) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    const bounds = event.currentTarget.getBoundingClientRect()
    const insertIndex = event.clientY > bounds.top + bounds.height / 2 ? index + 1 : index
    if (dropIndex !== insertIndex) setDropIndex(insertIndex)
  }

  function dropEntry(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    if (draggedIndex !== null && dropIndex !== null) {
      const targetIndex = draggedIndex < dropIndex ? dropIndex - 1 : dropIndex
      if (targetIndex !== draggedIndex) onReorder(draggedIndex, targetIndex)
    }
    stopDragging()
  }

  function stopDragging() {
    setDraggedIndex(null)
    setDropIndex(null)
  }

  return (
    <fieldset className="event-entry-editor">
      <legend>{text.recipes}</legend>
      <div className="event-add-recipe">
        <div className="event-recipe-picker">
          <label htmlFor={recipePickerId}>{text.chooseRecipe}</label>
          <div className="event-recipe-search">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <circle cx="10.8" cy="10.8" r="6.3" />
              <path d="m15.4 15.4 4.2 4.2" />
            </svg>
            <input
              id={recipePickerId}
              type="search"
              role="combobox"
              aria-label={text.chooseRecipe}
              aria-autocomplete="list"
              aria-expanded={isRecipeListOpen && matchingRecipes.length > 0}
              aria-controls={recipeListId}
              aria-activedescendant={
                isRecipeListOpen && activeRecipeIndex >= 0 && matchingRecipes[activeRecipeIndex]
                  ? `${recipeListId}-${matchingRecipes[activeRecipeIndex].id}`
                  : undefined
              }
              autoComplete="off"
              value={selectedRecipe?.title ?? recipeQuery}
              onFocus={(event) => {
                setIsRecipeListOpen(true)
                if (selectedRecipeId) event.currentTarget.select()
              }}
              onBlur={() => setIsRecipeListOpen(false)}
              onChange={(event) => {
                setSelectedRecipeId('')
                setRecipeQuery(event.target.value)
                setActiveRecipeIndex(-1)
                setIsRecipeListOpen(true)
              }}
              onKeyDown={handleRecipeSearchKeyDown}
            />
          </div>
          {isRecipeListOpen && matchingRecipes.length > 0 && (
            <ul id={recipeListId} className="event-recipe-options" role="listbox">
              {matchingRecipes.map((recipe, index) => (
                <li
                  id={`${recipeListId}-${recipe.id}`}
                  key={recipe.id}
                  role="option"
                  aria-selected={recipe.id === Number(selectedRecipeId)}
                  className={index === activeRecipeIndex ? 'active' : undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveRecipeIndex(index)}
                  onClick={() => chooseRecipe(recipe)}
                >
                  {recipe.title}
                </li>
              ))}
            </ul>
          )}
          {isRecipeListOpen && recipeQuery.trim() && matchingRecipes.length === 0 && (
            <p className="event-no-recipes" role="status">{text.noRecipeSearchResults}</p>
          )}
        </div>
        <button
          type="button"
          className={`button ${selectedRecipeId ? 'button-primary' : 'button-secondary'}`}
          disabled={!selectedRecipeId}
          onClick={addEntry}
        >
          {text.addRecipeToCourse}
        </button>
      </div>
      {recipes.length === 0 && <p className="event-no-recipes">{text.noEligibleRecipes}</p>}
      <ol className="event-recipe-entries" aria-label={text.recipeEntries}>
        {entries.map((entry, index) => {
          const recipeTitle = recipes.find((recipe) => recipe.id === entry.recipeId)?.title
            ?? entry.recipeTitle
            ?? text.recipe
          return (
            <li
              className={[
                'event-recipe-entry',
                draggedIndex === index ? 'dragging' : '',
                dropIndex === index ? 'drop-before' : '',
                dropIndex === entries.length && index === entries.length - 1 ? 'drop-after' : '',
              ].filter(Boolean).join(' ')}
              key={entry.id ?? `new-${index}`}
              onDragOver={(event) => dragOverEntry(index, event)}
              onDrop={dropEntry}
            >
              <span
                className="event-drag-handle"
                role="button"
                tabIndex={0}
                draggable
                aria-label={`${text.reorderRecipe}: ${recipeTitle}`}
                title={`${text.reorderRecipe}: ${recipeTitle}`}
                onDragStart={(event) => startDragging(index, event)}
                onDragEnd={stopDragging}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowUp' && index > 0) {
                    event.preventDefault()
                    onReorder(index, index - 1)
                  } else if (event.key === 'ArrowDown' && index < entries.length - 1) {
                    event.preventDefault()
                    onReorder(index, index + 1)
                  }
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <circle cx="9" cy="6" r="1.5" />
                  <circle cx="15" cy="6" r="1.5" />
                  <circle cx="9" cy="12" r="1.5" />
                  <circle cx="15" cy="12" r="1.5" />
                  <circle cx="9" cy="18" r="1.5" />
                  <circle cx="15" cy="18" r="1.5" />
                </svg>
              </span>
              <strong title={recipeTitle}>{recipeTitle}</strong>
              <EventGuestCountField
                id={`${idPrefix}-recipe-${index}-guest-count`}
                label={text.recipeEntryGuestCount}
                value={entry.guestCount}
                language={language}
                inheritedGuestCount={inheritedGuestCount}
                inheritedLabel={text.inheritedFromCourse}
                compact
                onChange={(value) => onChange(index, { guestCount: value })}
              />
              <RemoveIconButton
                label={`${text.remove} ${recipeTitle}`}
                onClick={() => onRemove(index)}
              />
            </li>
          )
        })}
      </ol>
    </fieldset>
  )
}

function EventGuestCountField({
  id,
  label,
  value,
  language,
  onChange,
  required = false,
  inheritedGuestCount,
  inheritedLabel,
  compact = false,
}: {
  id: string
  label: string
  value: string
  language: Language
  onChange: (value: string) => void
  required?: boolean
  inheritedGuestCount?: number | null
  inheritedLabel?: string
  compact?: boolean
}) {
  const hintId = `${id}-hint`
  const inherited = value === '' && inheritedGuestCount !== null && inheritedGuestCount !== undefined

  return (
    <div className={`event-form-field event-guest-count-field${compact ? ' compact' : ''}`}>
      <label className={compact ? 'sr-only' : undefined} htmlFor={id}>
        {label}
        {required && <span className="required-mark" aria-hidden="true"> *</span>}
      </label>
      <div className="event-number-input">
        <input
          id={id}
          type="number"
          min="1"
          step="1"
          required={required}
          value={value}
          aria-describedby={inherited ? hintId : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <span aria-hidden="true">{servingUnit(language, value === '' ? null : Number(value))}</span>
      </div>
      {inherited && inheritedGuestCount !== null && inheritedGuestCount !== undefined && inheritedLabel && (
        <span
          id={hintId}
          className="event-inherited-hint"
          title={`${inheritedLabel}: ${formatServings(inheritedGuestCount, language)}`}
        >
          {compact ? (
            <>
              <span className="sr-only">{inheritedLabel}: {formatServings(inheritedGuestCount, language)}</span>
              <span className="event-inherited-value" aria-hidden="true">
                ↳ {formatServings(inheritedGuestCount, language)}
              </span>
            </>
          ) : `${inheritedLabel}: ${formatServings(inheritedGuestCount, language)}`}
        </span>
      )}
    </div>
  )
}

function eventUniqueRecipes(event: EventPlan): Array<{ id: number; title: string }> {
  const seen = new Set<number>()
  const recipes: Array<{ id: number; title: string }> = []
  for (const service of event.mealServices) {
    for (const course of service.courses) {
      for (const entry of course.entries) {
        if (seen.has(entry.recipeId)) continue
        seen.add(entry.recipeId)
        recipes.push({ id: entry.recipeId, title: entry.recipeTitle })
      }
    }
  }
  return recipes
}

function EventRecipeSheetDialog({
  event,
  language,
  text,
  onClose,
}: {
  event: EventPlan
  language: Language
  text: (typeof copy)[Language]
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const uniqueRecipes = eventUniqueRecipes(event)
  const [servings, setServings] = useState('6')
  const [selectedRecipeIds, setSelectedRecipeIds] = useState<Set<number>>(
    () => new Set(uniqueRecipes.map((recipe) => recipe.id)),
  )
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const titleId = `recipe-sheet-title-${event.id}`

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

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
  }, [])

  const servingCount = parseGuestCount(servings)
  const canExport = servingCount !== null && selectedRecipeIds.size > 0 && !exporting

  function toggleRecipe(id: number) {
    setSelectedRecipeIds((current) => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  async function handleExport() {
    if (servingCount === null || selectedRecipeIds.size === 0) return
    setExportError(null)
    setExporting(true)
    try {
      const outputPath = await save({
        defaultPath: `${event.name}.pdf`,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      })
      if (!outputPath) return
      await invoke('export_event_recipes_sheet_pdf', {
        eventId: event.id,
        recipeIds: uniqueRecipes
          .filter((recipe) => selectedRecipeIds.has(recipe.id))
          .map((recipe) => recipe.id),
        servings: servingCount,
        language,
        outputPath,
      })
      onClose()
    } catch (error) {
      setExportError(exportErrorMessage(error, text.recipeSheetError))
    } finally {
      setExporting(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="recipe-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        const bounds = event.currentTarget.getBoundingClientRect()
        const outsideDialog =
          event.clientX < bounds.left
          || event.clientX > bounds.right
          || event.clientY < bounds.top
          || event.clientY > bounds.bottom
        if (outsideDialog) onClose()
      }}
    >
      <div className="recipe-dialog-header">
        <div>
          <h2 id={titleId}>{text.recipeSheetTitle}</h2>
          <p className="recipe-status">{event.name}</p>
        </div>
        <button
          type="button"
          className="recipe-dialog-close"
          aria-label={text.closeRecipeDetails}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="recipe-dialog-scroll">
        <EventGuestCountField
          id={`recipe-sheet-servings-${event.id}`}
          label={text.recipeSheetServings}
          value={servings}
          language={language}
          required
          onChange={setServings}
        />
        {servingCount === null && (
          <p className="recipe-error" role="alert">{text.recipeSheetServingsRequired}</p>
        )}
        <fieldset className="recipe-sheet-recipes">
          <legend>{text.recipeSheetRecipes}</legend>
          {uniqueRecipes.map((recipe) => (
            <label key={recipe.id}>
              <input
                type="checkbox"
                checked={selectedRecipeIds.has(recipe.id)}
                onChange={() => toggleRecipe(recipe.id)}
              />
              {recipe.title}
            </label>
          ))}
        </fieldset>
        {selectedRecipeIds.size === 0 && (
          <p className="recipe-error" role="alert">{text.recipeSheetNoRecipesSelected}</p>
        )}
        {exportError && <p className="recipe-error" role="alert">{exportError}</p>}
      </div>
      <div className="recipe-dialog-footer">
        <button type="button" className="button button-secondary" onClick={onClose}>
          {text.cancel}
        </button>
        <button
          type="button"
          className="button button-primary"
          disabled={!canExport}
          onClick={handleExport}
        >
          {text.recipeSheetExport}
        </button>
      </div>
    </dialog>
  )
}

function RequiredMark() {
  return <span className="required-mark" aria-hidden="true"> *</span>
}

function ReorderIconButton({
  direction,
  label,
  disabled,
  onClick,
}: {
  direction: 'up' | 'down'
  label: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="button button-secondary event-reorder-button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        {direction === 'up'
          ? <path d="M12 19V5m-6 6 6-6 6 6" />
          : <path d="M12 5v14m6-6-6 6-6-6" />}
      </svg>
    </button>
  )
}

function RemoveIconButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="button button-secondary event-item-icon-button"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" />
      </svg>
    </button>
  )
}

type SelectMenuOption = {
  value: string
  label: string
  group?: string
}

function SelectMenu({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  value: string
  options: SelectMenuOption[]
  onChange: (value: string) => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [dropUp, setDropUp] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selectedIndex = options.findIndex((option) => option.value === value)
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined
  const listId = `${id}-options`
  const optionId = (index: number) => `${listId}-${index}`
  const menuMaxHeight = 240

  function openMenu() {
    const trigger = triggerRef.current
    if (trigger) {
      const rect = trigger.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      const spaceAbove = rect.top
      setDropUp(spaceBelow < menuMaxHeight && spaceAbove > spaceBelow)
    }
    setIsOpen(true)
  }

  function commit(index: number) {
    const option = options[index]
    if (!option) return
    onChange(option.value)
    setIsOpen(false)
    setActiveIndex(-1)
  }

  function moveActive(offset: 1 | -1) {
    if (!isOpen) openMenu()
    setActiveIndex((current) => {
      if (options.length === 0) return -1
      if (current < 0) return offset === 1 ? 0 : options.length - 1
      return (current + offset + options.length) % options.length
    })
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveActive(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveActive(-1)
    } else if (event.key === 'Home' && isOpen) {
      event.preventDefault()
      setActiveIndex(0)
    } else if (event.key === 'End' && isOpen) {
      event.preventDefault()
      setActiveIndex(options.length - 1)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (isOpen) {
        commit(activeIndex >= 0 ? activeIndex : selectedIndex)
      } else {
        openMenu()
        setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0)
      }
    } else if (event.key === 'Escape') {
      setIsOpen(false)
      setActiveIndex(-1)
    }
  }

  return (
    <div
      className="select-menu"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsOpen(false)
          setActiveIndex(-1)
        }
      }}
    >
      <span className="select-menu-label" id={`${id}-label`}>{label}</span>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        role="combobox"
        aria-labelledby={`${id}-label`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={isOpen && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        className="select-menu-trigger"
        onClick={() => {
          if (isOpen) {
            setIsOpen(false)
          } else {
            openMenu()
          }
          setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0)
        }}
        onKeyDown={handleKeyDown}
      >
        <span>{selected?.label ?? ''}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {isOpen && (
        <ul
          id={listId}
          className={`event-recipe-options select-menu-options${dropUp ? ' select-menu-options-up' : ''}`}
          role="listbox"
          aria-labelledby={`${id}-label`}
        >
          {options.map((option, index) => {
            const previousGroup = index > 0 ? options[index - 1].group : undefined
            const showGroup = option.group !== undefined && option.group !== previousGroup
            return (
              <Fragment key={option.value}>
                {showGroup && (
                  <li className="select-menu-group" role="presentation">{option.group}</li>
                )}
                <li
                  id={optionId(index)}
                  role="option"
                  aria-selected={option.value === value}
                  className={index === activeIndex ? 'active' : undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => commit(index)}
                >
                  {option.label}
                </li>
              </Fragment>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function RecipeIngredientEditor({
  ingredients,
  units,
  qualitativePresets,
  archivedQualitativePresets,
  lines,
  text,
  language,
  onLinesChange,
  onCreateIngredient,
  onCreateUnit,
  onCreateQualitativePreset,
}: {
  ingredients: Ingredient[]
  units: Unit[]
  qualitativePresets: QualitativeAmountPreset[]
  archivedQualitativePresets: ArchivedQualitativeAmountPreset[]
  lines: RecipeIngredientLineInput[]
  text: RecipeListText
  language: Language
  onLinesChange: (lines: RecipeIngredientLineInput[]) => void
  onCreateIngredient: (name: string) => Promise<Ingredient>
  onCreateUnit: (label: string) => Promise<Unit>
  onCreateQualitativePreset: (label: string) => Promise<QualitativeAmountPreset>
}) {
  const [selectedIngredientId, setSelectedIngredientId] = useState('')
  const [ingredientQuery, setIngredientQuery] = useState('')
  const [isIngredientListOpen, setIsIngredientListOpen] = useState(false)
  const [activeIngredientIndex, setActiveIngredientIndex] = useState(-1)
  const [amountType, setAmountType] = useState<'numeric' | 'qualitative'>('numeric')
  const [quantity, setQuantity] = useState('')
  const [qualitativeAmount, setQualitativeAmount] = useState('')
  const [unitSelection, setUnitSelection] = useState('')
  const [presetSelection, setPresetSelection] = useState('custom')
  const [newUnitLabel, setNewUnitLabel] = useState('')
  const [newPresetLabel, setNewPresetLabel] = useState('')
  const [editingLineIndex, setEditingLineIndex] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const editingLine = editingLineIndex === null ? undefined : lines[editingLineIndex]
  const archivedEditingIngredient = editingLine?.ingredientArchived
    && !ingredients.some((ingredient) => ingredient.id === editingLine.ingredientId)
    ? {
        id: editingLine.ingredientId,
        name: editingLine.ingredientName ?? '',
        isArchived: true,
        defaultAmount: null,
      }
    : null
  const pickerIngredients = archivedEditingIngredient
    ? [...ingredients, archivedEditingIngredient]
    : ingredients
  const selectedIngredient = pickerIngredients.find(
    (ingredient) => ingredient.id === Number(selectedIngredientId),
  )
  const normalizedIngredientQuery = ingredientQuery.trim().toLocaleLowerCase(language)
  const matchingIngredients = pickerIngredients.filter((ingredient) =>
    ingredient.name.toLocaleLowerCase(language).includes(normalizedIngredientQuery),
  )
  const canCreateIngredient = !selectedIngredientId
    && normalizedIngredientQuery.length > 0
    && !pickerIngredients.some(
      (ingredient) => ingredient.name.toLocaleLowerCase(language) === normalizedIngredientQuery,
    )
  const ingredientPickerId = 'recipe-ingredient-picker'
  const ingredientListId = 'recipe-ingredient-options'

  function applyDefaultAmount(ingredient: Ingredient) {
    const defaultAmount = ingredient.defaultAmount
    if (defaultAmount?.kind === 'unit' && defaultAmount.unit) {
      setAmountType('numeric')
      setUnitSelection(`${defaultAmount.unit.kind}:${defaultAmount.unit.value}`)
      setPresetSelection('custom')
      setQualitativeAmount('')
      return
    }
    if (defaultAmount?.kind === 'qualitativePreset' && defaultAmount.qualitativeAmount) {
      setAmountType('qualitative')
      setQualitativeAmount(defaultAmount.qualitativeAmount)
      setPresetSelection(
        defaultAmount.qualitativePresetId === null
          ? 'custom'
          : `preset:${defaultAmount.qualitativePresetId}`,
      )
      setUnitSelection('')
      return
    }
    setAmountType('numeric')
    setUnitSelection('')
    setPresetSelection('custom')
    setQualitativeAmount('')
  }

  function chooseIngredient(ingredient: Ingredient) {
    setSelectedIngredientId(String(ingredient.id))
    setIngredientQuery(ingredient.name)
    setIsIngredientListOpen(false)
    setActiveIngredientIndex(-1)
    applyDefaultAmount(ingredient)
  }

  function handleIngredientSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setIsIngredientListOpen(true)
      setActiveIngredientIndex((current) =>
        Math.min(current < 0 ? 0 : current + 1, matchingIngredients.length - 1),
      )
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setIsIngredientListOpen(true)
      setActiveIngredientIndex((current) =>
        current < 0 ? matchingIngredients.length - 1 : Math.max(current - 1, 0),
      )
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (isIngredientListOpen && matchingIngredients[activeIngredientIndex]) {
        chooseIngredient(matchingIngredients[activeIngredientIndex])
      }
    } else if (event.key === 'Escape') {
      setIsIngredientListOpen(false)
    }
  }

  async function createAndSelectIngredient() {
    setError(null)
    const name = ingredientQuery.trim()
    if (!name) {
      setError(text.ingredientNameRequired)
      return
    }
    try {
      const ingredient = await onCreateIngredient(name)
      setSelectedIngredientId(ingredient.id.toString())
      setIngredientQuery(ingredient.name)
      setIsIngredientListOpen(false)
      setActiveIngredientIndex(-1)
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
      let unit: IngredientUnit | null = null
      if (unitSelection) {
        const parsedUnit = splitUnitSelection(unitSelection)
        if (!parsedUnit || !isIngredientUnitKind(parsedUnit.kind) || !parsedUnit.value) {
          setError(text.unitRequired)
          return
        }
        unit = {
          kind: parsedUnit.kind,
          value: parsedUnit.value,
        }
      }
      const updatedLine = {
        ingredientId,
        quantity: quantity.trim(),
        qualitativeAmount: null,
        unit,
      }
      updateLines(updatedLine)
      setQuantity('')
    }
    setError(null)
    setSelectedIngredientId('')
    setIngredientQuery('')
    setIsIngredientListOpen(false)
    setActiveIngredientIndex(-1)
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
    setIngredientQuery('')
    setIsIngredientListOpen(false)
    setActiveIngredientIndex(-1)
    setAmountType(line.quantity === null ? 'qualitative' : 'numeric')
    setQuantity(line.quantity ?? '')
    setQualitativeAmount(line.qualitativeAmount ?? '')
    setNewUnitLabel('')
    setNewPresetLabel('')
    setUnitSelection(line.unit ? `${line.unit.kind}:${line.unit.value}` : '')
    if (line.qualitativeAmount) {
      const matchingPreset = qualitativePresets.find(
        (preset) => sameCatalogLabel(preset.label, line.qualitativeAmount ?? ''),
      )
      setPresetSelection(matchingPreset ? `preset:${matchingPreset.id}` : 'custom')
    } else {
      setPresetSelection('custom')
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

  const selectedUnit = splitUnitSelection(unitSelection)
  const catalogUnitForSelection = selectedUnit
    ? units.find(
        (unit) => unit.origin === selectedUnit.kind && sameCatalogLabel(unit.label, selectedUnit.value),
      )
    : undefined
  const effectiveUnitSelection = catalogUnitForSelection
    ? `${catalogUnitForSelection.origin}:${catalogUnitForSelection.label}`
    : unitSelection
  const selectedUnitInCatalog = !selectedUnit
    || selectedUnit.kind === 'mass'
    || selectedUnit.kind === 'volume'
    || catalogUnitForSelection !== undefined
  const selectedCountUnit: IngredientUnit | null = selectedUnit
    && isIngredientUnitKind(selectedUnit.kind)
    ? { kind: selectedUnit.kind, value: selectedUnit.value }
    : null
  const unitOptions: SelectMenuOption[] = [
    { value: '', label: text.noUnit },
    { value: 'mass:g', label: 'g', group: text.massUnits },
    { value: 'mass:kg', label: 'kg', group: text.massUnits },
    { value: 'volume:ml', label: 'ml', group: text.volumeUnits },
    { value: 'volume:l', label: 'L', group: text.volumeUnits },
    ...units.map((unit) => ({
      value: `${unit.origin}:${unit.label}`,
      label: catalogUnitLabel(unit, language),
      group: text.countUnits,
    })),
    ...(selectedCountUnit
      && !selectedUnitInCatalog
      && unitSelection !== 'new-unit'
      ? [{
          value: unitSelection,
          label: `${ingredientUnitLabel(selectedCountUnit, language, editingLine?.quantity)} (${text.defaultAmountArchived})`,
          group: text.countUnits,
        }]
      : []),
    { value: 'new-unit', label: text.newUnit, group: text.countUnits },
  ]
  const selectedPresetId = presetSelection.startsWith('preset:')
    ? Number(presetSelection.slice('preset:'.length))
    : null
  const selectedArchivedPreset = selectedPresetId === null
    ? undefined
    : archivedQualitativePresets.find(({ preset }) => preset.id === selectedPresetId)?.preset
  const presetChoices = selectedArchivedPreset
    ? [...qualitativePresets, selectedArchivedPreset]
    : qualitativePresets
  const presetOptions: SelectMenuOption[] = [
    { value: 'custom', label: text.qualitativePresetFreeText },
    ...presetChoices.map((preset) => ({
      value: `preset:${preset.id}`,
      label: preset.isArchived
        ? `${preset.label} (${text.defaultAmountArchived})`
        : preset.label,
      group: text.qualitativeAmountsHeading,
    })),
    {
      value: 'new-preset',
      label: text.newQualitativeAmount,
      group: text.qualitativeAmountsHeading,
    },
  ]

  function selectUnit(value: string) {
    setUnitSelection(value)
    setNewUnitLabel('')
  }

  async function createUnitFromEditor() {
    const label = newUnitLabel.trim()
    if (!label) {
      setError(text.unitNameRequired)
      return
    }
    try {
      const unit = await onCreateUnit(label)
      setUnitSelection(`${unit.origin}:${unit.label}`)
      setNewUnitLabel('')
      setError(null)
    } catch {
      setError(text.saveUnitError)
    }
  }

  function selectPreset(value: string) {
    setPresetSelection(value)
    setNewPresetLabel('')
    if (value.startsWith('preset:')) {
      const id = Number(value.slice('preset:'.length))
      const preset = presetChoices.find((candidate) => candidate.id === id)
      if (preset) setQualitativeAmount(preset.label)
    } else if (value === 'custom') {
      setQualitativeAmount('')
    }
  }

  async function createPresetFromEditor() {
    const label = newPresetLabel.trim()
    if (!label) {
      setError(text.qualitativeRequired)
      return
    }
    try {
      const preset = await onCreateQualitativePreset(label)
      setPresetSelection(`preset:${preset.id}`)
      setQualitativeAmount(preset.label)
      setNewPresetLabel('')
      setError(null)
    } catch {
      setError(text.saveQualitativeAmountError)
    }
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
              defaultAmount: null,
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
                <ReorderIconButton
                  direction="up"
                  label={`${text.moveUp} ${preview.ingredient.name}`}
                  disabled={index === 0}
                  onClick={() => moveLine(index, -1)}
                />
                <ReorderIconButton
                  direction="down"
                  label={`${text.moveDown} ${preview.ingredient.name}`}
                  disabled={index === lines.length - 1}
                  onClick={() => moveLine(index, 1)}
                />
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
        <div className="event-recipe-picker ingredient-picker">
          <label htmlFor={ingredientPickerId}>{text.chooseIngredient}</label>
          <div className="event-recipe-search">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <circle cx="10.8" cy="10.8" r="6.3" />
              <path d="m15.4 15.4 4.2 4.2" />
            </svg>
            <input
              id={ingredientPickerId}
              type="search"
              role="combobox"
              aria-label={text.chooseIngredient}
              aria-autocomplete="list"
              aria-expanded={isIngredientListOpen && matchingIngredients.length > 0}
              aria-controls={ingredientListId}
              aria-activedescendant={
                isIngredientListOpen && activeIngredientIndex >= 0 && matchingIngredients[activeIngredientIndex]
                  ? `${ingredientListId}-${matchingIngredients[activeIngredientIndex].id}`
                  : undefined
              }
              autoComplete="off"
              value={selectedIngredient?.name ?? ingredientQuery}
              onFocus={(event) => {
                setIsIngredientListOpen(true)
                if (selectedIngredientId) event.currentTarget.select()
              }}
              onBlur={() => setIsIngredientListOpen(false)}
              onChange={(event) => {
                setSelectedIngredientId('')
                setIngredientQuery(event.target.value)
                setActiveIngredientIndex(-1)
                setIsIngredientListOpen(true)
              }}
              onKeyDown={handleIngredientSearchKeyDown}
            />
          </div>
          {isIngredientListOpen && matchingIngredients.length > 0 && (
            <ul id={ingredientListId} className="event-recipe-options" role="listbox">
              {matchingIngredients.map((ingredient, index) => (
                <li
                  id={`${ingredientListId}-${ingredient.id}`}
                  key={ingredient.id}
                  role="option"
                  aria-selected={ingredient.id === Number(selectedIngredientId)}
                  className={index === activeIngredientIndex ? 'active' : undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIngredientIndex(index)}
                  onClick={() => chooseIngredient(ingredient)}
                >
                  {ingredient.name}
                  {ingredient.isArchived && ` (${text.archived})`}
                </li>
              ))}
            </ul>
          )}
          {isIngredientListOpen && ingredientQuery.trim() && matchingIngredients.length === 0 && (
            <p className="event-no-recipes" role="status">{text.noIngredientSearchResults}</p>
          )}
          {canCreateIngredient && (
            <button
              type="button"
              className="button button-secondary ingredient-create-option"
              onMouseDown={(event) => event.preventDefault()}
              onClick={createAndSelectIngredient}
            >
              {text.createAndUse} “{ingredientQuery.trim()}”
            </button>
          )}
        </div>
        <SelectMenu
          id="ingredient-amount-type"
          label={text.amountType}
          value={amountType}
          options={[
            { value: 'numeric', label: text.numericAmount },
            { value: 'qualitative', label: text.qualitative },
          ]}
          onChange={(value) => setAmountType(value as 'numeric' | 'qualitative')}
        />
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
            <SelectMenu
              id="ingredient-unit"
              label={text.unit}
              value={effectiveUnitSelection}
              options={unitOptions}
              onChange={selectUnit}
            />
            {unitSelection === 'new-unit' && (
              <div className="ingredient-inline-create">
                <label>
                  <span>{text.unit}</span>
                  <input
                    aria-label={text.newUnitName}
                    value={newUnitLabel}
                    onChange={(event) => setNewUnitLabel(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={createUnitFromEditor}
                >
                  {text.addUnit}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="ingredient-qualitative-fields">
            <SelectMenu
              id="ingredient-qualitative-preset"
              label={text.qualitativePreset}
              value={presetSelection}
              options={presetOptions}
              onChange={selectPreset}
            />
            <label>
              <span>{text.qualitativeAmount}</span>
              <input
                aria-label={text.qualitativeAmount}
                value={qualitativeAmount}
                onChange={(event) => {
                  setQualitativeAmount(event.target.value)
                  setPresetSelection('custom')
                }}
              />
            </label>
            {presetSelection === 'new-preset' && (
              <div className="ingredient-inline-create">
                <label>
                  <span>{text.newQualitativeAmountName}</span>
                  <input
                    aria-label={text.newQualitativeAmountName}
                    value={newPresetLabel}
                    onChange={(event) => setNewPresetLabel(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={createPresetFromEditor}
                >
                  {text.addQualitativeAmount}
                </button>
              </div>
            )}
          </div>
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
