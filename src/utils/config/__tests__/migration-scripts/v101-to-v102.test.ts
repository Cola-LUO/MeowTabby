import { describe, expect, it } from "vitest"
import { configSchema } from "@/types/config/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { migrate } from "../../migration-scripts/v101-to-v102"

describe("v101-to-v102 migration", () => {
  it("turns translate-on-open on for every platform when it was on", () => {
    const oldConfig = { videoSubtitles: { enabled: true, autoStart: true } }
    const snapshot = structuredClone(oldConfig)

    const migrated = migrate(oldConfig)

    expect(migrated).toEqual({
      videoSubtitles: {
        enabled: true,
        autoStart: { youtube: true, xcom: true, netflix: true, bilibili: true },
      },
    })
    expect(oldConfig).toEqual(snapshot)
    expect(migrate(migrated)).toBe(migrated)
  })

  it("leaves every platform off when it was off", () => {
    expect(migrate({ videoSubtitles: { autoStart: false } })).toEqual({
      videoSubtitles: {
        autoStart: { youtube: false, xcom: false, netflix: false, bilibili: false },
      },
    })
  })

  it("treats a missing value as off", () => {
    expect(migrate({ videoSubtitles: {} })).toEqual({
      videoSubtitles: {
        autoStart: { youtube: false, xcom: false, netflix: false, bilibili: false },
      },
    })
  })

  it("keeps per-platform switches that are already there when rerun", () => {
    const oldConfig = {
      videoSubtitles: { autoStart: { youtube: true, xcom: false, netflix: true, bilibili: false } },
    }

    expect(migrate(oldConfig)).toBe(oldConfig)
  })

  it("gives a config that the v102 schema accepts", () => {
    const config = {
      ...DEFAULT_CONFIG,
      videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, autoStart: true },
    }

    const parsed = configSchema.safeParse(migrate(structuredClone(config)))

    expect(parsed.success).toBe(true)
    expect(parsed.data?.videoSubtitles.autoStart).toEqual({
      youtube: true,
      xcom: true,
      netflix: true,
      bilibili: true,
    })
  })

  it("leaves malformed config shapes unchanged", () => {
    expect(migrate(null)).toBeNull()
    expect(migrate([])).toEqual([])
    expect(migrate({})).toEqual({})
    expect(migrate({ videoSubtitles: null })).toEqual({ videoSubtitles: null })
    expect(migrate({ videoSubtitles: [] })).toEqual({ videoSubtitles: [] })
  })
})
