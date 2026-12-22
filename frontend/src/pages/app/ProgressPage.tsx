import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { Tabs } from '../../components/ui/Tabs'
import { ConsistencyTab } from '../../features/progress/ConsistencyViews'
import { MeasurementsTab } from '../../features/progress/MeasurementsTab'
import { WeightTab } from '../../features/progress/WeightTab'
import { LoadProgress } from '../../features/workout/HistoryTab'

/**
 * Progresso (SPEC 6.4, phase 9): weight, measurements and load progress (the same view as
 * Treino → Histórico → Cargas) and consistency (phase 11). `?aba=consistencia` opens that tab
 * (link of the Hoje card).
 */
export function ProgressPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const initial = params.get('aba') === 'consistencia' ? 'consistency' : 'weight'

  useEffect(() => {
    document.title = `${t('nav.progress')} · ${t('app.name')}`
  }, [t])

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <h1 className="text-4xl font-extrabold uppercase italic">{t('nav.progress')}</h1>
      <Tabs
        defaultValue={initial}
        items={[
          { value: 'weight', label: t('progress.tabs.weight'), content: <WeightTab /> },
          { value: 'measurements', label: t('progress.tabs.measurements'), content: <MeasurementsTab /> },
          { value: 'loads', label: t('progress.tabs.loads'), content: <LoadProgress /> },
          { value: 'consistency', label: t('progress.tabs.consistency'), content: <ConsistencyTab /> },
        ]}
      />
    </div>
  )
}
