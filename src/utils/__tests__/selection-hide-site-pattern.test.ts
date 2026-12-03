import { describe, expect, it } from "vitest"
import { addSitePattern, matchDomainPattern } from "../url"

describe("selection toolbar site hiding", () => {
  it("stores a domain with its subdomains and does not add it twice", () => {
    const patterns = addSitePattern(["github.com"], "example.com")
    expect(patterns).toEqual(["github.com", "*.example.com"])
    expect(addSitePattern(patterns, "example.com")).toEqual(patterns)
    expect(matchDomainPattern("https://example.com/page", patterns[1]!)).toBe(true)
    expect(matchDomainPattern("https://docs.example.com/page", patterns[1]!)).toBe(true)
    expect(matchDomainPattern("https://notexample.com/page", patterns[1]!)).toBe(false)
  })

  it("does not duplicate an existing bare domain rule", () => {
    expect(addSitePattern(["example.com"], "example.com")).toEqual(["example.com"])
  })

  it.each(["127.0.0.1", "[::1]"])("keeps the IP address %s without a wildcard", (host) => {
    const patterns = addSitePattern([], host)
    expect(patterns).toEqual([host])
    expect(matchDomainPattern(`http://${host}/page`, patterns[0]!)).toBe(true)
    expect(addSitePattern(patterns, host)).toEqual(patterns)
  })
})
