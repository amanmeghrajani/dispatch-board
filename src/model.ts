export const labels = {
  queued: 'Queued',
  transit: 'En route',
  failed: 'Failed',
  delivered: 'Delivered',
}
export type Stage = keyof typeof labels
export type Entry = { at: string; title: string; note: string; stage: Stage }
export type Order = {
  id: number
  stop: string
  address: string
  driver: string
  area: string
  stage: Stage
  version: number
  events: Entry[]
}
export type Board = { revision: number; orders: Order[]; running: boolean }
export const recovery = ['Meet at entrance', 'Use alternate access', 'Return to depot'] as const
