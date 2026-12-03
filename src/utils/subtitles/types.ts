export type SubtitlesState = "idle" | "loading" | "error"

export interface StateData {
  state: SubtitlesState
  message?: string
  persistent?: boolean
}

export interface SubtitlesFragment {
  text: string
  start: number
  end: number
  translation?: string
}
