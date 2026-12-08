import { api } from '../../lib/api'

/** SPEC 5.8: one weight per day, always in kg (SPEC 2.3). */
export type BodyWeight = { date: string; weight_kg: number }

export type MeasurementType = { id: number; name: string; is_active: boolean }

/** Measurements of one day: type id → centimetres. */
export type MeasurementEntry = { date: string; values: Record<string, number> }

export type BodyMeasurements = { types: MeasurementType[]; entries: MeasurementEntry[] }

/** What a save sends: type id → cm, or null to remove that measurement of the day. */
export type MeasurementValues = Record<string, number | null>

export const bodyApi = {
  weights: async () => (await api.get<{ data: BodyWeight[] }>('/api/body-weights')).data,
  saveWeight: async (date: string, weightKg: number) =>
    (await api.put<{ data: BodyWeight }>(`/api/body-weights/${date}`, { weight_kg: weightKg })).data,
  deleteWeight: (date: string) => api.delete<unknown>(`/api/body-weights/${date}`),
  measurements: async () => (await api.get<{ data: BodyMeasurements }>('/api/body-measurements')).data,
  saveMeasurements: async (date: string, values: MeasurementValues) =>
    (await api.put<{ data: MeasurementEntry }>(`/api/body-measurements/${date}`, { values })).data,
}

/** Admin → Medidas (SPEC 5.8: list kept in the admin). */
export const measurementTypesAdminApi = {
  list: async () => (await api.get<{ data: MeasurementType[] }>('/api/admin/measurement-types')).data,
  create: (name: string) =>
    api.post<{ data: MeasurementType[]; message: string }>('/api/admin/measurement-types', { name }),
  update: (id: number, body: { name: string; is_active: boolean }) =>
    api.put<{ data: MeasurementType[]; message: string }>(`/api/admin/measurement-types/${id}`, body),
  order: async (ids: number[]) =>
    (await api.put<{ data: MeasurementType[] }>('/api/admin/measurement-types/order', { ids })).data,
}
