// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { findXcomControlsGroup } from "../dom"

describe("findXcomControlsGroup", () => {
  it("finds legacy X controls group via button[role='button'] > div > svg when slider exists", () => {
    const container = document.createElement("div")
    container.innerHTML = `
      <div role="slider"></div>
      <div class="controls-wrapper">
        <div>
          <button role="button"><div><svg></svg></div></button>
        </div>
      </div>
    `

    const result = findXcomControlsGroup(container)
    expect(result).toBe(container.querySelector(".controls-wrapper"))
  })

  it("finds updated X Tailwind/Base UI controls group via button[data-slot='xds-menu-trigger']", () => {
    const container = document.createElement("div")
    container.innerHTML = `
      <div class="group/controls">
        <div role="slider"></div>
        <div class="right-row">
          <div class="flex" id="xds-controls-group">
            <button data-slot="xds-button" aria-label="Captions"><svg></svg></button>
            <div class="flex items-center"><button data-slot="xds-button" aria-label="Mute"><svg></svg></button></div>
            <button data-slot="xds-menu-trigger" aria-label="Settings"><svg></svg></button>
            <button data-slot="xds-button" aria-label="Fullscreen"><svg></svg></button>
          </div>
        </div>
      </div>
    `

    const result = findXcomControlsGroup(container)
    expect(result).toBe(container.querySelector("#xds-controls-group"))
  })

  it("falls back to right-side button[data-slot='xds-button'] parent with multiple children when menu trigger is absent", () => {
    const container = document.createElement("div")
    container.innerHTML = `
      <div class="group/controls">
        <div role="slider"></div>
        <div class="left-group">
          <button data-slot="xds-button" aria-label="Pause"><svg></svg></button>
        </div>
        <div class="right-group" id="xds-fallback-group">
          <button data-slot="xds-button" aria-label="Captions"><svg></svg></button>
          <button data-slot="xds-button" aria-label="Fullscreen"><svg></svg></button>
        </div>
      </div>
    `

    const result = findXcomControlsGroup(container)
    expect(result).toBe(container.querySelector("#xds-fallback-group"))
  })

  it("returns null when [role='slider'] is absent even if xds buttons exist", () => {
    const container = document.createElement("div")
    container.innerHTML = `
      <div class="flex">
        <button data-slot="xds-button" aria-label="Captions"><svg></svg></button>
        <button data-slot="xds-menu-trigger" aria-label="Settings"><svg></svg></button>
      </div>
    `

    expect(findXcomControlsGroup(container)).toBeNull()
  })
})
