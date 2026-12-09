export type EditorReceipt = {
  sessionId: string
  id: string
  base: string
  revision: number
} & (
  | { state: 'editing' }
  | { state: 'ready'; text: string }
  | { state: 'error'; error: string }
)
