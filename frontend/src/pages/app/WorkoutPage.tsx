import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Tabs } from '../../components/ui/Tabs'
import { ExerciseLibrary } from '../../features/workout/ExerciseLibrary'
import { HistoryTab } from '../../features/workout/HistoryTab'
import { PlanTab } from '../../features/workout/PlanTab'

/** Treino (SPEC 6.4): Meu plano (8.4), Histórico (8.7) and the exercise library (8.1). */
export function WorkoutPage() {
  const { t } = useTranslation()

  useEffect(() => {
    document.title = `${t('nav.workout')} · ${t('app.name')}`
  }, [t])

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <h1 className="text-4xl font-extrabold uppercase italic">{t('nav.workout')}</h1>
      <Tabs
        items={[
          { value: 'plan', label: t('workout.tabs.plan'), content: <PlanTab /> },
          { value: 'history', label: t('workout.tabs.history'), content: <HistoryTab /> },
          { value: 'library', label: t('workout.tabs.library'), content: <ExerciseLibrary /> },
        ]}
      />
    </div>
  )
}
