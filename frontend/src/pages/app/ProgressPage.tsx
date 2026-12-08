import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Tabs } from '../../components/ui/Tabs'
import { MeasurementsTab } from '../../features/progress/MeasurementsTab'
import { WeightTab } from '../../features/progress/WeightTab'
import { LoadProgress } from '../../features/workout/HistoryTab'

/**
 * Progresso (SPEC 6.4, phase 9): weight, measurements and load progress (the same view as
 * Treino → Histórico → Cargas). Consistency joins in phase 11.
 */
export function ProgressPage() {
  const { t } = useTranslation()

  useEffect(() => {
    document.title = `${t('nav.progress')} · ${t('app.name')}`
  }, [t])

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <h1 className="text-4xl font-extrabold uppercase italic">{t('nav.progress')}</h1>
      <Tabs
        items={[
          { value: 'weight', label: t('progress.tabs.weight'), content: <WeightTab /> },
          { value: 'measurements', label: t('progress.tabs.measurements'), content: <MeasurementsTab /> },
          { value: 'loads', label: t('progress.tabs.loads'), content: <LoadProgress /> },
        ]}
      />
    </div>
  )
}
