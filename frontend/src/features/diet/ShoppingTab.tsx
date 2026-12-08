import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { Checkbox } from '../../components/ui/Checkbox'
import { idbGet, idbSet } from '../../lib/idb'
import { errorMessage } from '../auth/errors'
import { useMe } from '../auth/useAuth'
import type { DietPlan } from './dietApi'
import { formatGrams, measureText, shoppingList, type ShoppingItem } from './nutrition'
import { useCurrentDietPlan } from './useDiet'

/** What was marked as bought stays on this device only (per account and plan). */
type Bought = { planId: number; foods: number[] }
const boughtKey = (userId: number) => `shopping:${userId}`

/** Dieta → Lista de compras (SPEC 6.4, phase 10.8). */
export function ShoppingTab() {
  const { t } = useTranslation()
  const query = useCurrentDietPlan()
  if (query.isPending) return <p className="text-muted">{t('appPages.loading')}</p>
  if (query.isError) return <Alert tone="error">{errorMessage(query.error, t)}</Alert>
  if (!query.plan) return <p className="text-muted">{t('diet.shopping.noPlan')}</p>
  return <ShoppingList plan={query.plan} />
}

function ShoppingList({ plan }: { plan: DietPlan }) {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const sections = useMemo(() => shoppingList(plan, t('diet.shopping.other')), [plan, t])
  const [bought, setBought] = useState<number[]>([])
  const total = sections.reduce((n, s) => n + s.items.length, 0)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    void idbGet<Bought>(boughtKey(user.id)).then((saved) => {
      if (!cancelled && saved?.planId === plan.id) setBought(saved.foods)
    })
    return () => {
      cancelled = true
    }
  }, [user, plan.id])

  const save = (foods: number[]) => {
    setBought(foods)
    if (user) void idbSet(boughtKey(user.id), { planId: plan.id, foods } satisfies Bought)
  }
  const toggle = (foodId: number, on: boolean) =>
    save(on ? [...bought, foodId] : bought.filter((id) => id !== foodId))
  const done = sections.flatMap((s) => s.items).filter((i) => bought.includes(i.food.id)).length

  return (
    <div className="grid gap-4">
      <Card className="grid gap-2">
        <p className="text-muted text-sm">{t('diet.shopping.intro')}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">{t('diet.shopping.progress', { done, total })}</p>
          {done > 0 && (
            <Button variant="ghost" onClick={() => save([])}>
              {t('diet.shopping.clear')}
            </Button>
          )}
        </div>
      </Card>
      {sections.map((section) => (
        <Card key={section.category} className="grid gap-3">
          <CardTitle>{section.category}</CardTitle>
          <ul className="grid gap-1" aria-label={section.category}>
            {section.items.map((item) => (
              <li key={item.food.id}>
                <Checkbox
                  checked={bought.includes(item.food.id)}
                  onChange={(e) => toggle(item.food.id, e.target.checked)}
                  label={<ShoppingLine item={item} />}
                />
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  )
}

/** "Arroz, tipo 1, cozido — 1.050 g (≈ 380 g cru)" or "Ovo — 14 unidades (700 g)". */
function ShoppingLine({ item }: { item: ShoppingItem }) {
  const { t } = useTranslation()
  const measure = item.food.by_unit ? measureText(item.food, item.grams) : null
  return (
    <span className="grid gap-0.5">
      <span className="font-semibold">{item.food.name}</span>
      <span className="text-muted text-sm">
        {measure ? `${measure} (${formatGrams(item.grams)})` : formatGrams(item.grams)}
        {item.rawGrams !== null && ` ${t('diet.shopping.raw', { grams: formatGrams(item.rawGrams) })}`}
      </span>
    </span>
  )
}
