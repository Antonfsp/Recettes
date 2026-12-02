// Throwaway: three distinct Events layouts, switchable via ?variant= in development.
import { useEffect } from 'react'
import './EventsPrototype.css'

type EventEntry = {
  id: number
  recipeTitle: string
}

type EventCourse = {
  id: number
  name: string
  entries: EventEntry[]
}

type MealService = {
  id: number
  name: string
  dateTime: string | null
  courses: EventCourse[]
}

type EventPlan = {
  id: number
  name: string
  guestCount: number
  dateRange: { start: string; end: string } | null
  mealServices: MealService[]
}

export type EventPrototypeVariant = 'timeline' | 'service-board' | 'overview'

type Props = {
  events: EventPlan[]
  language: 'en' | 'fr'
  variant: EventPrototypeVariant
  onVariantChange: (variant: EventPrototypeVariant) => void
  onPlanEvent: () => void
  onEditEvent: (eventId: number) => void
}

const variants: Array<{ key: EventPrototypeVariant; name: string }> = [
  { key: 'timeline', name: 'Timeline' },
  { key: 'service-board', name: 'Meal-service agenda' },
  { key: 'overview', name: 'Compact overview' },
]

function dateLabel(dateTime: string | null, language: 'en' | 'fr') {
  if (!dateTime) return language === 'fr' ? 'Date à définir' : 'Date to be set'
  return new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(dateTime))
}

function eventDateLabel(event: EventPlan, language: 'en' | 'fr') {
  if (!event.dateRange) return language === 'fr' ? 'Sans date' : 'Undated'
  if (event.dateRange.start === event.dateRange.end) return event.dateRange.start
  return `${event.dateRange.start} – ${event.dateRange.end}`
}

function EventMenu({ event, language }: { event: EventPlan; language: 'en' | 'fr' }) {
  const noServices = language === 'fr' ? 'Aucun repas planifié' : 'No meal services planned'
  const noCourses = language === 'fr' ? 'Cours à définir' : 'Courses to plan'
  return (
    <div className="ep-menu">
      {event.mealServices.length === 0 ? <p>{noServices}</p> : event.mealServices.map((service) => (
        <section className="ep-menu-service" key={service.id}>
          <div className="ep-menu-service-heading">
            <strong>{service.name}</strong>
            <span>{dateLabel(service.dateTime, language)}</span>
          </div>
          {service.courses.length === 0 ? <p>{noCourses}</p> : service.courses.map((course) => (
            <div className="ep-menu-course" key={course.id}>
              <span>{course.name}</span>
              <span>
                {course.entries.length
                  ? course.entries.map((entry) => entry.recipeTitle).join(', ')
                  : noCourses}
              </span>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

function EventTimeline({ events, language, onEditEvent }: Props) {
  const labels = language === 'fr'
    ? { guests: 'invités', services: 'repas', empty: 'Aucun événement pour le moment', edit: 'Modifier' }
    : { guests: 'guests', services: 'meal services', empty: 'No events yet', edit: 'Edit event' }

  if (!events.length) return <p className="ep-empty">{labels.empty}</p>
  return (
    <div className="ep-timeline">
      {events.map((event) => (
        <article className="ep-timeline-event" key={event.id}>
          <div className="ep-timeline-date">{eventDateLabel(event, language)}</div>
          <div className="ep-timeline-line" aria-hidden="true"><span /></div>
          <div className="ep-timeline-body">
            <div className="ep-event-heading">
              <div>
                <h2>{event.name}</h2>
                <p>{event.guestCount} {labels.guests} <span>·</span> {event.mealServices.length} {labels.services}</p>
              </div>
              <button type="button" className="button button-secondary" onClick={() => onEditEvent(event.id)}>
                {labels.edit}
              </button>
            </div>
            <EventMenu event={event} language={language} />
          </div>
        </article>
      ))}
    </div>
  )
}

function ServiceBoard({ events, language, onEditEvent }: Props) {
  const labels = language === 'fr'
    ? { title: 'Planning des repas', event: 'ÉVÉNEMENT', guests: 'invités', empty: 'Aucun repas planifié', edit: 'Modifier l’événement' }
    : { title: 'Meal-service agenda', event: 'EVENT', guests: 'guests', empty: 'No meal services planned', edit: 'Edit event' }
  const rows = events.reduce<Array<{ event: EventPlan; service: MealService | null }>>((items, event) => {
    if (event.mealServices.length) {
      event.mealServices.forEach((service) => items.push({ event, service }))
    } else {
      items.push({ event, service: null })
    }
    return items
  }, [])

  return (
    <div className="ep-agenda">
      <div className="ep-agenda-title">
        <div>
          <p className="eyebrow">{language === 'fr' ? 'VOTRE PROGRAMME' : 'YOUR SCHEDULE'}</p>
          <h2>{labels.title}</h2>
        </div>
        <span>{rows.length} {language === 'fr' ? 'repas' : 'items'}</span>
      </div>
      {!rows.length && <p className="ep-empty">{labels.empty}</p>}
      {rows.map(({ event, service }) => (
        <article className="ep-agenda-row" key={`${event.id}-${service?.id ?? 'empty'}`}>
          <div className="ep-agenda-time">{dateLabel(service?.dateTime ?? null, language)}</div>
          <div className="ep-agenda-main">
            <div className="ep-agenda-event">
              <span>{labels.event}</span>
              <strong>{event.name}</strong>
              <span>{event.guestCount} {labels.guests}</span>
            </div>
            <h3>{service?.name ?? labels.empty}</h3>
            <div className="ep-agenda-courses">
              {service?.courses.length
                ? service.courses.map((course) => (
                    <p key={course.id}>
                      <strong>{course.name}</strong>
                      <span>
                        {course.entries.length
                          ? course.entries.map((entry) => entry.recipeTitle).join(' · ')
                          : language === 'fr' ? 'À compléter' : 'To be planned'}
                      </span>
                    </p>
                  ))
                : <p>{language === 'fr' ? 'Ajoutez des repas et des cours à votre événement.' : 'Add meal services and courses to this event.'}</p>}
            </div>
          </div>
          <button type="button" className="button button-secondary" onClick={() => onEditEvent(event.id)}>
            {labels.edit}
          </button>
        </article>
      ))}
    </div>
  )
}

function CompactOverview({ events, language, onEditEvent }: Props) {
  const labels = language === 'fr'
    ? { event: 'Événement', date: 'Dates', guests: 'Invités', meals: 'Repas', empty: 'Aucun événement', edit: 'Ouvrir' }
    : { event: 'Event', date: 'Dates', guests: 'Guests', meals: 'Meals', empty: 'No events', edit: 'Open' }

  return (
    <div className="ep-overview">
      <div className="ep-overview-heading">
        <h2>{language === 'fr' ? 'Tous les événements' : 'All events'}</h2>
        <p>{language === 'fr' ? 'Une vue rapide de vos plans.' : 'A quick scan of your plans.'}</p>
      </div>
      {!events.length ? <p className="ep-empty">{labels.empty}</p> : (
        <div className="ep-table-wrap">
          <table className="ep-table">
            <thead>
              <tr><th>{labels.event}</th><th>{labels.date}</th><th>{labels.guests}</th><th>{labels.meals}</th><th /></tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id}>
                  <th scope="row">
                    <details>
                      <summary>{event.name}</summary>
                      <EventMenu event={event} language={language} />
                    </details>
                  </th>
                  <td>{eventDateLabel(event, language)}</td>
                  <td>{event.guestCount}</td>
                  <td>{event.mealServices.length}</td>
                  <td>
                    <button type="button" className="ep-text-button" onClick={() => onEditEvent(event.id)}>
                      {labels.edit} →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function PrototypeSwitcher({
  variant,
  onChange,
  language,
}: {
  variant: EventPrototypeVariant
  onChange: (variant: EventPrototypeVariant) => void
  language: 'en' | 'fr'
}) {
  const index = variants.findIndex((item) => item.key === variant)
  const cycle = (direction: number) => {
    const nextIndex = (index + direction + variants.length) % variants.length
    onChange(variants[nextIndex].key)
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target
      if (
        target instanceof HTMLElement
        && (target.isContentEditable || target.matches('input, textarea, select'))
      ) return
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        cycle(-1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        cycle(1)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [index, onChange])

  const selected = variants[index]
  return (
    <nav className="ep-switcher" aria-label="Prototype variant selector">
      <button type="button" aria-label={language === 'fr' ? 'Variante précédente' : 'Previous variant'} onClick={() => cycle(-1)}>
        ←
      </button>
      <span>{selected.key} <strong>{selected.name}</strong></span>
      <button type="button" aria-label={language === 'fr' ? 'Variante suivante' : 'Next variant'} onClick={() => cycle(1)}>
        →
      </button>
    </nav>
  )
}

export default function EventsPrototype({
  events,
  language,
  variant,
  onVariantChange,
  onPlanEvent,
  onEditEvent,
}: Props) {
  const labels = language === 'fr'
    ? { eyebrow: 'VOS PROJETS', title: 'Événements', description: 'Choisissez une vue pour organiser vos plans.', plan: 'Planifier un événement' }
    : { eyebrow: 'YOUR PLANS', title: 'Events', description: 'A clearer view of your upcoming plans.', plan: 'Plan an event' }
  const props: Props = { events, language, variant, onVariantChange, onPlanEvent, onEditEvent }

  return (
    <section className="ep-screen" aria-labelledby="events-title">
      <header className="ep-page-heading">
        <div>
          <p className="eyebrow">{labels.eyebrow}</p>
          <h1 id="events-title">{labels.title}</h1>
          <p>{labels.description}</p>
        </div>
        <button type="button" className="button button-primary" onClick={onPlanEvent}>{labels.plan}</button>
      </header>
      {variant === 'timeline' && <EventTimeline {...props} />}
      {variant === 'service-board' && <ServiceBoard {...props} />}
      {variant === 'overview' && <CompactOverview {...props} />}
      {import.meta.env.MODE === 'development' && (
        <PrototypeSwitcher variant={variant} onChange={onVariantChange} language={language} />
      )}
    </section>
  )
}
