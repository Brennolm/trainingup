import { CloudUpload } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useMe } from '../auth/useAuth'
import { usePendingCount } from './offline'

/** SPEC 6.4 "sincronização pendente": workouts saved on the device, waiting for the internet. */
export function PendingSyncNotice() {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const count = usePendingCount(user?.id)
  if (count === 0) return null
  return (
    <p
      role="status"
      className="bg-warning/10 ring-warning/30 text-text flex items-center gap-2 rounded-xl px-4 py-3 text-sm ring-1 ring-inset"
    >
      <CloudUpload className="text-warning size-5 shrink-0" aria-hidden />
      {t('workout.sync.pending', { count })}
    </p>
  )
}
