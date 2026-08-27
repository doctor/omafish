const test = require("node:test")
const assert = require("node:assert/strict")
const Game = require("../GameLogic.js")

function playing(seed = 1234, mode = "campaign", unlocked = false) {
  let state = Game.startGame(seed, mode, unlocked)
  for (let i = 0; i < 170; i++) state = Game.step(state, 0.016).state
  state.spawnTimer = 99
  state.entities = []
  return state
}

function fish(overrides = {}) {
  return {
    id: 1, role: "fish", species: 0, tier: 0,
    x: 480, y: 320, baseY: 320, vx: 0,
    amplitude: 0, frequency: 1, phase: 0, age: 0,
    facing: 1, alive: true, boss: false, worth: 8, radius: 12,
    ...overrides
  }
}

test("campaign starts with a countdown and deterministic state", () => {
  const first = Game.startGame(42, "campaign", false)
  const second = Game.startGame(42, "campaign", false)
  assert.equal(first.phase, "countdown")
  assert.deepEqual(first, second)
  assert.equal(first.player.hearts, 3)
  assert.equal(Game.stageConfig(first).name, "CORAL GARDEN")
})

test("endless mode remains locked until campaign completion", () => {
  assert.equal(Game.startGame(4, "endless", false).mode, "campaign")
  assert.equal(Game.startGame(4, "endless", true).mode, "endless")
})

test("spawning is deterministic and produces valid encounters", () => {
  const first = playing(77)
  const second = playing(77)
  Game.spawnFish(first)
  Game.spawnFish(second)
  assert.deepEqual(first.entities, second.entities)
  assert.ok(["fish", "jelly"].includes(first.entities[0].role))
  assert.ok(first.entities[0].radius > 0)
})

test("mouse targets and keyboard steering stay inside the playfield", () => {
  let state = playing(2)
  state = Game.setTarget(state, -500, 5000, true)
  assert.equal(state.player.targetX, 24)
  assert.equal(state.player.targetY, Game.FLOOR_Y - 20)
  const steered = Game.steer(state, 1, 1, 0.016)
  assert.equal(steered.player.targetActive, false)
  assert.ok(steered.player.vx > 0)
  assert.ok(steered.player.vy > 0)
})

test("dash applies an impulse and enforces its cooldown", () => {
  const state = playing(3)
  const first = Game.dash(state, 1, 0)
  assert.equal(first.events.dash, true)
  assert.equal(first.state.player.dashCooldown, Game.DASH_COOLDOWN)
  assert.ok(first.state.player.vx > 600)
  const blocked = Game.dash(first.state, 1, 0)
  assert.equal(blocked.events.dash, false)
})

test("smaller fish are eaten and build score, growth, and frenzy", () => {
  const state = playing(5)
  state.player.x = 480
  state.player.y = 320
  state.player.tier = 2
  state.entities = [fish({ tier: 1, worth: 9 })]
  const result = Game.step(state, 0.016)
  assert.equal(result.events.eaten, 1)
  assert.equal(result.state.entities.length, 0)
  assert.equal(result.state.stageGrowth, 9)
  assert.equal(result.state.totalEaten, 1)
  assert.ok(result.state.score > 0)
  assert.equal(result.state.frenzy, Game.FRENZY_WINDOW)
})

test("a feeding chain raises multiplier and it later decays", () => {
  let state = playing(6)
  state.player.x = 480
  state.player.y = 320
  state.player.tier = 3
  state.entities = [fish({ tier: 1 })]
  state = Game.step(state, 0.016).state
  state.entities = [fish({ id: 2, tier: 1 })]
  state = Game.step(state, 0.016).state
  assert.equal(state.multiplier, 2)
  for (let i = 0; i < 120; i++) state = Game.step(state, 0.016).state
  assert.equal(state.multiplier, 1)
})

test("larger predators damage once during the recovery window", () => {
  let state = playing(8)
  state.player.x = 480
  state.player.y = 320
  state.entities = [fish({ tier: state.player.tier + 1, radius: 28 })]
  let result = Game.step(state, 0.016)
  assert.equal(result.events.hurt, true)
  assert.equal(result.state.player.hearts, 2)
  result.state.entities = [fish({ id: 2, tier: 9, radius: 30 })]
  result = Game.step(result.state, 0.016)
  assert.equal(result.events.hurt, false)
  assert.equal(result.state.player.hearts, 2)
})

test("nearby dangerous creatures scare the player but edible fish do not", () => {
  const state = playing(81)
  state.player.x = 480
  state.player.y = 320
  state.player.tier = 3

  state.entities = [fish({ x: 560, y: 320, tier: 4, radius: 24 })]
  assert.equal(Game.isThreatNear(state, 110), true)

  state.entities = [fish({ x: 560, y: 320, tier: 2, radius: 24 })]
  assert.equal(Game.isThreatNear(state, 110), false)

  state.entities = [fish({ role: "jelly", x: 555, y: 320, tier: 0, radius: 20 })]
  assert.equal(Game.isThreatNear(state, 110), true)

  state.entities[0].x = 900
  assert.equal(Game.isThreatNear(state, 110), false)
})

test("three separated predator hits end the run", () => {
  let state = playing(9)
  state.player.x = 480
  state.player.y = 320
  for (let hit = 0; hit < 3; hit++) {
    state.player.invulnerable = 0
    state.entities = [fish({ id: hit + 1, tier: 9, radius: 35 })]
    state = Game.step(state, 0.016).state
  }
  assert.equal(state.phase, "gameover")
  assert.equal(state.player.hearts, 0)
})

test("growth goals end a stage and continuing resets stage state", () => {
  let state = playing(10)
  state.stageGrowth = Game.stageConfig(state).goal
  state = Game.step(state, 0.016).state
  assert.equal(state.phase, "stageSummary")
  const next = Game.continueStage(state)
  assert.equal(next.stage, 2)
  assert.equal(next.stageGrowth, 0)
  assert.equal(next.phase, "countdown")
  assert.equal(next.player.tier, Game.stageConfig(next).startTier)
})

test("clearing stage six completes campaign and unlocks endless", () => {
  let state = playing(11)
  state.stage = 6
  state.player.tier = Game.stageConfig(state).startTier
  state.stageGrowth = Game.stageConfig(state).goal
  const result = Game.step(state, 0.016)
  assert.equal(result.state.phase, "campaignComplete")
  assert.equal(result.state.campaignUnlocked, true)
  assert.equal(result.events.campaign, true)
})

test("endless stages cycle biomes while scaling difficulty", () => {
  const early = playing(12, "endless", true)
  const later = { ...early, stage: 20 }
  assert.ok(Game.stageConfig(later).speed > Game.stageConfig(early).speed)
  assert.ok(Game.stageConfig(later).spawnRate < Game.stageConfig(early).spawnRate)
  assert.match(Game.stageConfig(later).name, /ENDLESS CURRENT 20/)
})

test("pause freezes simulation and resumes its previous phase", () => {
  const state = playing(14)
  const paused = Game.pause(state)
  assert.equal(paused.phase, "paused")
  assert.deepEqual(Game.step(paused, 0.034).state, paused)
  assert.equal(Game.pause(paused).phase, "playing")
})

test("long frames are clamped", () => {
  const state = playing(15)
  state.player.vx = 200
  const next = Game.step(state, 10).state
  assert.ok(next.player.x - state.player.x < 10)
})

test("preference persistence normalizes malformed and unsafe values", () => {
  assert.deepEqual(Game.parsePreferences("broken"), {
    version: 1, bestScore: 0, furthestStage: 0, campaignCleared: false, endlessBest: 0, muted: false
  })
  const parsed = JSON.parse(Game.serializePreferences({
    bestScore: 123.9, furthestStage: 4.8, campaignCleared: true, endlessBest: 99.2, muted: true
  }))
  assert.deepEqual(parsed, {
    version: 1, bestScore: 123, furthestStage: 4, campaignCleared: true, endlessBest: 99, muted: true
  })
})
