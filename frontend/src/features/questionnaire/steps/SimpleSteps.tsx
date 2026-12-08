import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/Alert'
import { ChoiceGroup, MultiChoice } from '../../../components/ui/ChoiceGroup'
import {
  CARDIO_PREFERENCES,
  DIET_RESTRICTIONS,
  DIET_SPLITS,
  EXPERIENCE,
  GOAL_PACES,
  GOALS,
  MEALS_PER_DAY,
  SESSION_MINUTES,
  TRAINING_DAYS,
  TRAINING_LOCATIONS,
  WEEKDAYS,
  WORK_ACTIVITY,
} from '../options'
import { StepForm, type StepProps } from '../StepForm'
import { dietApi, type FoodContains } from '../../diet/dietApi'
import { INJURIES, LOCATION_EQUIPMENT, type Equipment, type Injury } from '../../workout/exerciseOptions'
import type {
  CardioPreference,
  DietRestriction,
  DietSplit,
  Experience,
  Goal,
  GoalPace,
  TrainingLocation,
  Weekday,
  WorkActivity,
} from '../types'

function useRequired() {
  const { t } = useTranslation()
  const [showErrors, setShowErrors] = useState(false)
  return {
    /** Called by build() when an answer is missing: shows the field errors, sends nothing. */
    missing: () => {
      setShowErrors(true)
      return null
    },
    error: (isMissing: boolean, message = t('questionnaire.required')) =>
      showErrors && isMissing ? message : undefined,
  }
}

/** Step 3 · Rotina. */
export function RoutineStep(props: StepProps) {
  const { t } = useTranslation()
  const [work, setWork] = useState<WorkActivity | null>(props.questionnaire.routine.work_activity)
  const { missing, error } = useRequired()

  const build = () => {
    if (!work) return missing()
    return { work_activity: work }
  }

  return (
    <StepForm section="routine" build={build} {...props}>
      <ChoiceGroup<WorkActivity>
        label={t('questionnaire.routine.work')}
        value={work}
        onChange={setWork}
        options={WORK_ACTIVITY.map((v) => ({
          value: v,
          label: t(`questionnaire.options.work.${v}`),
          description: t(`questionnaire.options.workHint.${v}`),
        }))}
        error={error(!work)}
      />
    </StepForm>
  )
}

/** Step 4 · Objetivo (pace only when losing fat or gaining muscle). */
export function GoalStep(props: StepProps) {
  const { t } = useTranslation()
  const saved = props.questionnaire.goal
  const [goal, setGoal] = useState<Goal | null>(saved.goal)
  const [pace, setPace] = useState<GoalPace | null>(saved.goal_pace)
  const { missing, error } = useRequired()
  const needsPace = goal !== null && goal !== 'maintain'

  const build = () => {
    if (!goal || (needsPace && !pace)) return missing()
    return { goal, goal_pace: needsPace ? pace : null }
  }

  return (
    <StepForm section="goal" build={build} {...props}>
      <ChoiceGroup<Goal>
        label={t('questionnaire.goal.goal')}
        value={goal}
        onChange={setGoal}
        options={GOALS.map((v) => ({ value: v, label: t(`questionnaire.options.goal.${v}`) }))}
        error={error(!goal)}
      />
      {needsPace && (
        <ChoiceGroup<GoalPace>
          label={t('questionnaire.goal.pace')}
          value={pace}
          onChange={setPace}
          options={GOAL_PACES.map((v) => ({
            value: v,
            label: t(`questionnaire.options.pace.${v}`),
            description: t(`questionnaire.options.paceHint.${goal}.${v}`),
          }))}
          error={error(!pace)}
        />
      )}
    </StepForm>
  )
}

/** Step 5 · Treino. Equipment: only the optional items of the chosen location. */
export function TrainingStep(props: StepProps) {
  const { t } = useTranslation()
  const saved = props.questionnaire.training
  const [experience, setExperience] = useState<Experience | null>(saved.experience)
  const [days, setDays] = useState<Weekday[]>(saved.training_days ?? [])
  const [minutes, setMinutes] = useState<number | null>(saved.session_minutes)
  const [location, setLocation] = useState<TrainingLocation | null>(saved.training_location)
  const [equipment, setEquipment] = useState<Equipment[]>(saved.equipment ?? [])
  const [injuries, setInjuries] = useState<Injury[]>(saved.injuries ?? [])
  const [cardio, setCardio] = useState<boolean | null>(saved.wants_cardio)
  const [cardioPref, setCardioPref] = useState<CardioPreference | null>(saved.cardio_preference)
  const { missing, error } = useRequired()
  const daysOk = days.length >= TRAINING_DAYS.min && days.length <= TRAINING_DAYS.max

  const build = () => {
    if (!experience || !daysOk || !minutes || !location || cardio === null || (cardio && !cardioPref)) {
      return missing()
    }
    return {
      experience,
      training_days: WEEKDAYS.filter((d) => days.includes(d)),
      session_minutes: minutes,
      training_location: location,
      // Items of another location (picked before changing it) are dropped.
      equipment: LOCATION_EQUIPMENT[location].optional.filter((e) => equipment.includes(e)),
      injuries: INJURIES.filter((i) => injuries.includes(i)),
      wants_cardio: cardio,
      cardio_preference: cardio ? cardioPref : null,
    }
  }

  return (
    <StepForm section="training" build={build} {...props}>
      <ChoiceGroup<Experience>
        label={t('questionnaire.training.experience')}
        value={experience}
        onChange={setExperience}
        options={EXPERIENCE.map((v) => ({
          value: v,
          label: t(`questionnaire.options.experience.${v}`),
          description: t(`questionnaire.options.experienceHint.${v}`),
        }))}
        error={error(!experience)}
      />
      <MultiChoice<Weekday>
        label={t('questionnaire.training.days')}
        hint={t('questionnaire.training.daysHint', { selected: days.length })}
        values={days}
        onChange={setDays}
        layout="grid"
        options={WEEKDAYS.map((v) => ({ value: v, label: t(`questionnaire.options.weekday.${v}`) }))}
        error={error(!daysOk, t('questionnaire.training.daysError'))}
      />
      <ChoiceGroup<number>
        label={t('questionnaire.training.minutes')}
        layout="grid"
        value={minutes}
        onChange={setMinutes}
        options={SESSION_MINUTES.map((v) => ({
          value: v,
          label: t(v === 75 ? 'questionnaire.training.minutesMax' : 'questionnaire.training.minutesValue', {
            minutes: v,
          }),
        }))}
        error={error(!minutes)}
      />
      <ChoiceGroup<TrainingLocation>
        label={t('questionnaire.training.location')}
        value={location}
        onChange={setLocation}
        options={TRAINING_LOCATIONS.map((v) => ({
          value: v,
          label: t(`questionnaire.options.location.${v}`),
          description: t(`questionnaire.options.locationHint.${v}`),
        }))}
        error={error(!location)}
      />
      {location && LOCATION_EQUIPMENT[location].optional.length > 0 && (
        <MultiChoice<Equipment>
          label={t('questionnaire.training.equipment')}
          hint={t(`questionnaire.training.equipmentHint.${location}`)}
          values={equipment}
          onChange={setEquipment}
          layout="grid"
          options={LOCATION_EQUIPMENT[location].optional.map((v) => ({
            value: v,
            label: t(`exercise.equipment.${v}`),
          }))}
        />
      )}
      {location === 'home' && !LOCATION_EQUIPMENT.home.optional.some((e) => equipment.includes(e)) && (
        <Alert tone="info">{t('questionnaire.training.noEquipment')}</Alert>
      )}
      <MultiChoice<Injury>
        label={t('questionnaire.training.injuries')}
        hint={t('questionnaire.training.injuriesHint')}
        values={injuries}
        onChange={setInjuries}
        layout="grid"
        options={INJURIES.map((v) => ({ value: v, label: t(`exercise.injuries.${v}`) }))}
      />
      <ChoiceGroup<boolean>
        label={t('questionnaire.training.cardio')}
        layout="row"
        value={cardio}
        onChange={setCardio}
        options={[
          { value: true, label: t('questionnaire.yes') },
          { value: false, label: t('questionnaire.no') },
        ]}
        error={error(cardio === null)}
      />
      {cardio && (
        <ChoiceGroup<CardioPreference>
          label={t('questionnaire.training.cardioPreference')}
          layout="grid"
          value={cardioPref}
          onChange={setCardioPref}
          options={CARDIO_PREFERENCES.map((v) => ({
            value: v,
            label: t(`questionnaire.options.cardio.${v}`),
          }))}
          error={error(!cardioPref)}
        />
      )}
    </StepForm>
  )
}

/** Step 6 · Alimentação: restrictions, foods the person doesn't eat, meals and the kind of plan. */
export function DietStep(props: StepProps) {
  const { t } = useTranslation()
  const saved = props.questionnaire.diet
  const [restrictions, setRestrictions] = useState<DietRestriction[]>(saved.diet_restrictions ?? [])
  const [excluded, setExcluded] = useState<number[]>(saved.excluded_foods ?? [])
  const [meals, setMeals] = useState<number | null>(saved.meals_per_day)
  const [split, setSplit] = useState<DietSplit | null>(saved.diet_split)
  const { missing, error } = useRequired()

  const build = () => {
    if (!meals || !split) return missing()
    return {
      diet_restrictions: DIET_RESTRICTIONS.filter((r) => restrictions.includes(r)),
      excluded_foods: excluded,
      meals_per_day: meals,
      diet_split: split,
    }
  }

  return (
    <StepForm section="diet" build={build} {...props}>
      <MultiChoice<DietRestriction>
        label={t('questionnaire.diet.restrictions')}
        hint={t('questionnaire.diet.restrictionsHint')}
        values={restrictions}
        onChange={setRestrictions}
        layout="grid"
        options={DIET_RESTRICTIONS.map((v) => ({
          value: v,
          label: t(`questionnaire.options.restriction.${v}`),
        }))}
      />
      <ExcludedFoods restrictions={restrictions} values={excluded} onChange={setExcluded} />
      <ChoiceGroup<number>
        label={t('questionnaire.diet.meals')}
        hint={t('questionnaire.diet.mealsHint')}
        layout="row"
        value={meals}
        onChange={setMeals}
        options={MEALS_PER_DAY.map((v) => ({ value: v, label: String(v) }))}
        error={error(!meals)}
      />
      <ChoiceGroup<DietSplit>
        label={t('questionnaire.diet.split')}
        value={split}
        onChange={setSplit}
        options={DIET_SPLITS.map((v) => ({
          value: v,
          label: t(`questionnaire.options.split.${v}`),
          description: t(`questionnaire.options.splitHint.${v}`),
        }))}
        error={error(!split)}
      />
    </StepForm>
  )
}

/** Which foods each restriction already keeps out (mirrors the API's DietRules). */
const RESTRICTION_EXCLUDES: Record<DietRestriction, FoodContains[]> = {
  vegetarian: ['meat'],
  vegan: ['meat', 'egg', 'dairy'],
  lactose_free: ['lactose'],
  gluten_free: ['gluten'],
}

/**
 * Step 6: foods the person doesn't eat, by group (SPEC 6.3). Foods the chosen restrictions
 * already keep out are not listed. Optional; without the list (offline), the answer stays as it was.
 */
function ExcludedFoods({
  restrictions,
  values,
  onChange,
}: {
  restrictions: DietRestriction[]
  values: number[]
  onChange: (ids: number[]) => void
}) {
  const { t } = useTranslation()
  const groups = useQuery({ queryKey: ['diet', 'food-groups'], queryFn: dietApi.foodGroups })
  const out = new Set(restrictions.flatMap((r) => RESTRICTION_EXCLUDES[r]))
  const allowed = (contains: FoodContains[]) => !contains.some((c) => out.has(c))

  return (
    <fieldset className="grid gap-2">
      <legend className="text-text mb-1 text-base font-semibold">{t('questionnaire.diet.foods')}</legend>
      <p className="text-muted text-sm">{t('questionnaire.diet.foodsHint')}</p>
      {groups.isPending && <p className="text-muted text-sm">{t('appPages.loading')}</p>}
      {groups.isError && <Alert tone="warning">{t('questionnaire.diet.foodsUnavailable')}</Alert>}
      {groups.data?.map((group) => {
        const foods = group.foods.filter((f) => allowed(f.contains))
        if (foods.length === 0) return null
        const chosen = foods.filter((f) => values.includes(f.id)).length
        return (
          <details key={group.id} className="bg-surface-2 rounded-xl px-4 py-1">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 font-semibold">
              {group.name}
              {chosen > 0 && (
                <span className="text-muted text-sm font-normal">
                  {t('questionnaire.diet.foodsChosen', { count: chosen })}
                </span>
              )}
            </summary>
            <div className="pb-3">
              <MultiChoice<string>
                label={<span className="sr-only">{group.name}</span>}
                values={values.map(String)}
                onChange={(ids) => onChange(ids.map(Number))}
                layout="grid"
                options={foods.map((f) => ({ value: String(f.id), label: f.name }))}
              />
            </div>
          </details>
        )
      })}
    </fieldset>
  )
}
