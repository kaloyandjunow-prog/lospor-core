import { describe, expect, it } from "vitest"
import {
  ADULT_FASTING_POLICY,
  aspirationRiskTicksOf,
  fastedFromTimes,
  fastingAssignmentsFor,
  fastingOrderText,
  fastingPolicyFor,
  fullStomachReasons,
  HOSPITAL_FASTING_POLICY_ID,
  isAssignmentBelowPolicy,
  lastIntakeInstant,
  PEDIATRIC_FASTING_POLICY,
  suggestedAspirationRisks,
  fastingOverview,
} from "./fasting"
import { defaultPreopSectionConfig, preopSectionConfigFor } from "./preop-orders"

const SOFIA = "Europe/Sofia"

describe("nil by mouth for both populations (10.14.0)", () => {
  it("gives adults 2 h clear fluids, 6 h milk and a light meal, 8 h fatty food", () => {
    expect(fastingAssignmentsFor(fastingPolicyFor("ADULT")).map(row => [row.category, row.hoursBefore])).toEqual([
      ["CLEAR_FLUIDS", 2], ["NON_HUMAN_MILK", 6], ["LIGHT_MEAL", 6], ["FATTY_MEAL", 8],
    ])
    expect(fastingPolicyFor("ADULT")).toBe(ADULT_FASTING_POLICY)
    expect(fastingPolicyFor("PEDIATRIC")).toBe(PEDIATRIC_FASTING_POLICY)
  })

  it("follows the hospital's own times, and names them as the hospital's", () => {
    const policy = fastingPolicyFor("ADULT", { CLEAR_FLUIDS: 1, LIGHT_MEAL: 6, BREAST_MILK: 3, FATTY_MEAL: 30 })
    expect(policy.id).toBe(HOSPITAL_FASTING_POLICY_ID)
    expect(policy.minimumHours).toEqual({ CLEAR_FLUIDS: 1, NON_HUMAN_MILK: 6, LIGHT_MEAL: 6, FATTY_MEAL: 8 })
    // The guideline's own times are still the guideline.
    expect(fastingPolicyFor("ADULT", { CLEAR_FLUIDS: 2 })).toBe(ADULT_FASTING_POLICY)
  })

  it("warns on an assignment shorter than the policy", () => {
    expect(isAssignmentBelowPolicy({ category: "FATTY_MEAL", hoursBefore: 6 }, ADULT_FASTING_POLICY)).toBe(true)
    expect(isAssignmentBelowPolicy({ category: "CLEAR_FLUIDS", hoursBefore: 2 }, ADULT_FASTING_POLICY)).toBe(false)
  })

  it("reads a typed last intake as the latest such time not after now", () => {
    const now = new Date("2026-12-12T01:00:00Z") // 03:00 in Sofia
    expect(lastIntakeInstant("22:30", now, SOFIA)).toBe("2026-12-11T20:30:00.000Z")
    expect(lastIntakeInstant("02:15", now, SOFIA)).toBe("2026-12-12T00:15:00.000Z")
    expect(lastIntakeInstant("25:00", now, SOFIA)).toBeNull()
  })

  it("says from when an emergency counts as fasted, longest wait first", () => {
    const rows = fastedFromTimes([
      { category: "CLEAR_FLUIDS", lastAt: "2026-12-11T20:30:00Z" },
      { category: "FATTY_MEAL", lastAt: "2026-12-11T18:00:00Z" },
    ], ADULT_FASTING_POLICY, SOFIA)
    expect(rows.map(row => [row.category, row.lastClock, row.fastedClock, row.nextDay])).toEqual([
      ["FATTY_MEAL", "20:00", "04:00", true],
      ["CLEAR_FLUIDS", "22:30", "00:30", true],
    ])
  })

  it("suggests risk factors from the record but ticks nothing", () => {
    expect(suggestedAspirationRisks({
      medications: [{ label: "Ozempic", atcCode: "A10BJ06" }, { label: "Tramadol", atcCode: "N02AX02" }],
      comorbidities: [{ label: "ГЕРБ", code: "K21.9" }],
      diagnoses: [{ label: "Илеус", code: "K56.7" }],
      pregnant: true,
    })).toEqual(["GLP1_AGONIST", "GERD_HIATAL_HERNIA", "BOWEL_OBSTRUCTION", "PREGNANCY", "OPIOIDS"])
    expect(suggestedAspirationRisks({})).toEqual([])
  })

  it("treats an emergency, an unknown intake and any tick as a full stomach", () => {
    expect(fullStomachReasons({})).toEqual([])
    expect(fullStomachReasons({ emergency: true, intakeUnknown: true, risks: ["OPIOIDS", "NOT_A_FACTOR", "OPIOIDS"] })).toEqual(["EMERGENCY", "INTAKE_UNKNOWN", "OPIOIDS"])
    // Unknown only counts in an emergency: a planned case has an assignment, not a record.
    expect(fullStomachReasons({ intakeUnknown: true })).toEqual([])
    expect(aspirationRiskTicksOf(["EMERGENCY", "PREGNANCY"])).toEqual(["PREGNANCY"])
  })

  it("writes the ward's order in words, shortest first", () => {
    expect(fastingOrderText(fastingAssignmentsFor(ADULT_FASTING_POLICY), "bg")).toBe(
      "Бистри течности 2 h, мляко 6 h, лека храна 6 h, мазна или пържена храна 8 h преди операцията",
    )
    expect(fastingOrderText([], "en")).toBe("")
  })

  it("switches adult fasting separately from the children's", () => {
    expect(preopSectionConfigFor(null, "ADULT").sections.ADULT_FASTING).toBe(true)
    expect(preopSectionConfigFor(null, "ADULT").sections.PEDIATRIC_FASTING).toBe(false)
    expect(preopSectionConfigFor(null, "PEDIATRIC").sections.ADULT_FASTING).toBe(false)
    expect(defaultPreopSectionConfig("ADULT").fastingMinimumHours).toBeUndefined()
  })
})

describe("fastingOverview (10.14.0)", () => {
  it("reads a planned adult's order, shortest first", () => {
    const overview = fastingOverview({ adultFasting: [{ category: "FATTY_MEAL", hoursBefore: 8 }, { category: "CLEAR_FLUIDS", hoursBefore: 2 }] })
    expect(overview.population).toBe("ADULT")
    expect(overview.order.map(row => row.category)).toEqual(["CLEAR_FLUIDS", "FATTY_MEAL"])
    expect(overview.fullStomach).toEqual([])
  })

  it("reads an emergency's record and flags an intake not fasted from by the start of surgery", () => {
    const overview = fastingOverview({
      emergencySurgery: true, adultFasting: [{ category: "CLEAR_FLUIDS", hoursBefore: 2 }],
      fastingIntake: [{ category: "CLEAR_FLUIDS", lastAt: "2026-12-11T04:00:00.000Z" }, { category: "FATTY_MEAL", lastAt: "2026-12-11T04:00:00.000Z" }],
    }, { timeZone: "Europe/Sofia", surgeryStart: "2026-12-11T07:00:00.000Z" })
    expect(overview.order).toEqual([])
    expect(overview.fastedFrom.map(row => [row.category, row.fastedClock, row.notFastedAtStart])).toEqual([
      ["FATTY_MEAL", "14:00", true], ["CLEAR_FLUIDS", "08:00", false],
    ])
    expect(overview.fullStomach).toEqual(["EMERGENCY"])
  })

  it("keeps an emergency's order when it has no record, and says when nobody knows", () => {
    expect(fastingOverview({ emergencySurgery: true, pediatricFasting: [{ category: "CLEAR_FLUIDS", hoursBefore: 1 }] }).order).toHaveLength(1)
    const unknown = fastingOverview({ emergencySurgery: true, fastingIntakeUnknown: true, aspirationRiskFactors: ["GLP1_AGONIST", "nonsense"] })
    expect(unknown.intakeUnknown).toBe(true)
    expect(unknown.fullStomach).toEqual(["EMERGENCY", "INTAKE_UNKNOWN", "GLP1_AGONIST"])
  })
})
