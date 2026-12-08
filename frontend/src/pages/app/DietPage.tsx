import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Tabs } from '../../components/ui/Tabs'
import { DietPlanTab } from '../../features/diet/DietPlanTab'
import { DietTodayTab } from '../../features/diet/MealChecklist'
import { ShoppingTab } from '../../features/diet/ShoppingTab'

/** Dieta (SPEC 6.4, phase 10): Meu plano, Hoje (check) and the shopping list. */
export function DietPage() {
  const { t } = useTranslation()

  useEffect(() => {
    document.title = `${t('nav.diet')} · ${t('app.name')}`
  }, [t])

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <h1 className="text-4xl font-extrabold uppercase italic">{t('nav.diet')}</h1>
      <Tabs
        items={[
          { value: 'plan', label: t('diet.tabs.plan'), content: <DietPlanTab /> },
          { value: 'today', label: t('diet.tabs.today'), content: <DietTodayTab /> },
          { value: 'shopping', label: t('diet.tabs.shopping'), content: <ShoppingTab /> },
        ]}
      />
    </div>
  )
}
