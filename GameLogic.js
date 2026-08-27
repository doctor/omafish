var WIDTH = 960
var HEIGHT = 600
var HUD_HEIGHT = 70
var FLOOR_Y = 570
var MAX_HEARTS = 3
var DASH_COOLDOWN = 1.25
var FRENZY_WINDOW = 1.65

var STAGES = [
  { name: "CORAL GARDEN", biome: "reef", goal: 80, startTier: 1, spawnRate: 0.72, speed: 0.85, boss: false },
  { name: "KELP HIGHWAY", biome: "reef", goal: 100, startTier: 2, spawnRate: 0.62, speed: 1.00, boss: false },
  { name: "BARRACUDA BAY", biome: "sunset", goal: 120, startTier: 3, spawnRate: 0.56, speed: 1.10, boss: true },
  { name: "MOONLIT CURRENT", biome: "sunset", goal: 130, startTier: 4, spawnRate: 0.50, speed: 1.20, boss: false },
  { name: "THE BLUE BELOW", biome: "deep", goal: 145, startTier: 5, spawnRate: 0.45, speed: 1.32, boss: false },
  { name: "MOUTH OF MIDNIGHT", biome: "deep", goal: 165, startTier: 6, spawnRate: 0.40, speed: 1.46, boss: true }
]

function number(value, fallback) {
  var parsed = Number(value)
  return isFinite(parsed) ? parsed : fallback
}

function clamp(value, low, high) { return Math.max(low, Math.min(high, value)) }

function nextRandom(state) {
  var next = (Math.imul(state >>> 0, 1664525) + 1013904223) >>> 0
  return { state: next, value: next / 4294967296 }
}

function random(state) {
  var result = nextRandom(state.seed)
  state.seed = result.state
  return result.value
}

function clonePlayer(player) {
  return {
    x: player.x, y: player.y, vx: player.vx, vy: player.vy,
    targetX: player.targetX, targetY: player.targetY, targetActive: player.targetActive,
    facing: player.facing, tier: player.tier, hearts: player.hearts,
    invulnerable: player.invulnerable, dashCooldown: player.dashCooldown,
    dashTime: player.dashTime, tail: player.tail
  }
}

function cloneEntity(entity) {
  return {
    id: entity.id, role: entity.role, species: entity.species, tier: entity.tier,
    x: entity.x, y: entity.y, vx: entity.vx, baseY: entity.baseY,
    amplitude: entity.amplitude, frequency: entity.frequency, phase: entity.phase,
    age: entity.age, facing: entity.facing, alive: entity.alive,
    boss: entity.boss, worth: entity.worth, radius: entity.radius
  }
}

function cloneState(state) {
  return {
    phase: state.phase, resumePhase: state.resumePhase, mode: state.mode,
    seed: state.seed >>> 0, stage: state.stage, score: state.score,
    stageGrowth: state.stageGrowth, totalEaten: state.totalEaten,
    frenzy: state.frenzy, multiplier: state.multiplier, bestMultiplier: state.bestMultiplier,
    elapsed: state.elapsed, countdown: state.countdown, transition: state.transition,
    spawnTimer: state.spawnTimer, entityId: state.entityId,
    campaignUnlocked: state.campaignUnlocked === true,
    player: clonePlayer(state.player), entities: state.entities.map(cloneEntity)
  }
}

function initialState(seed, campaignUnlocked) {
  return {
    phase: "ready", resumePhase: "playing", mode: "campaign",
    seed: (number(seed, 0x0f15f15) >>> 0) || 0x0f15f15,
    stage: 1, score: 0, stageGrowth: 0, totalEaten: 0,
    frenzy: 0, multiplier: 1, bestMultiplier: 1,
    elapsed: 0, countdown: 0, transition: 0, spawnTimer: 0, entityId: 0,
    campaignUnlocked: campaignUnlocked === true,
    player: {
      x: WIDTH / 2, y: HEIGHT / 2 + 20, vx: 0, vy: 0,
      targetX: WIDTH / 2, targetY: HEIGHT / 2 + 20, targetActive: false,
      facing: 1, tier: 1, hearts: MAX_HEARTS, invulnerable: 0,
      dashCooldown: 0, dashTime: 0, tail: 0
    },
    entities: []
  }
}

function stageConfig(state) {
  if (state.mode === "endless") {
    var level = Math.max(1, state.stage)
    var cycle = STAGES[(level - 1) % STAGES.length]
    return {
      name: "ENDLESS CURRENT " + level, biome: cycle.biome,
      goal: 105 + Math.min(120, level * 8), startTier: 1 + Math.floor((level - 1) / 2),
      spawnRate: Math.max(0.25, 0.58 - level * 0.012),
      speed: Math.min(2.15, 1 + level * 0.055), boss: level % 3 === 0
    }
  }
  return STAGES[clamp(state.stage - 1, 0, STAGES.length - 1)]
}

function startGame(seed, mode, campaignUnlocked) {
  var next = initialState(seed, campaignUnlocked)
  next.mode = mode === "endless" && campaignUnlocked === true ? "endless" : "campaign"
  next.phase = "countdown"
  next.countdown = 2.4
  next.player.tier = stageConfig(next).startTier
  return next
}

function radiusForTier(tier, boss) {
  return (boss ? 31 : 11) + Math.max(0, tier) * (boss ? 5 : 4.2)
}

function playerRadius(state) { return 14 + state.player.tier * 4.4 }

function setTarget(state, x, y, active) {
  var next = cloneState(state)
  next.player.targetX = clamp(number(x, next.player.targetX), 24, WIDTH - 24)
  next.player.targetY = clamp(number(y, next.player.targetY), HUD_HEIGHT + 24, FLOOR_Y - 20)
  next.player.targetActive = active !== false
  return next
}

function steer(state, dx, dy, seconds) {
  var next = cloneState(state)
  if (next.phase !== "playing") return next
  var x = number(dx, 0), y = number(dy, 0)
  var length = Math.sqrt(x * x + y * y)
  if (length > 0) {
    x /= length; y /= length
    var speed = 250 + next.player.tier * 4
    next.player.vx += x * speed * clamp(number(seconds, 0), 0, 0.034) * 7.5
    next.player.vy += y * speed * clamp(number(seconds, 0), 0, 0.034) * 7.5
    next.player.targetActive = false
  }
  return next
}

function dash(state, dx, dy) {
  var next = cloneState(state)
  var events = { dash: false }
  if (next.phase !== "playing" || next.player.dashCooldown > 0) return { state: next, events: events }
  var x = number(dx, 0), y = number(dy, 0)
  if (!x && !y && next.player.targetActive) {
    x = next.player.targetX - next.player.x
    y = next.player.targetY - next.player.y
  }
  if (!x && !y) x = next.player.facing
  var length = Math.sqrt(x * x + y * y) || 1
  next.player.vx = x / length * 610
  next.player.vy = y / length * 610
  next.player.dashCooldown = DASH_COOLDOWN
  next.player.dashTime = 0.18
  events.dash = true
  return { state: next, events: events }
}

function pause(state) {
  var next = cloneState(state)
  if (next.phase === "paused") next.phase = next.resumePhase || "playing"
  else if (next.phase === "playing" || next.phase === "countdown") {
    next.resumePhase = next.phase
    next.phase = "paused"
  }
  return next
}

function spawnFish(state) {
  var config = stageConfig(state)
  var roll = random(state)
  var role = "fish"
  var tier
  if (roll < 0.57) tier = Math.max(0, state.player.tier - 1 - (random(state) < 0.18 ? 1 : 0))
  else if (roll < 0.90) tier = state.player.tier + (random(state) < 0.68 ? 1 : 2)
  else role = "jelly"
  if (role === "jelly") tier = state.player.tier

  var boss = config.boss && state.entities.every(function(entity) { return !entity.boss }) && random(state) < 0.18
  if (boss) { role = "fish"; tier = state.player.tier + 3 }
  var facing = random(state) < 0.5 ? 1 : -1
  var radius = radiusForTier(tier, boss)
  var y = HUD_HEIGHT + 48 + random(state) * (FLOOR_Y - HUD_HEIGHT - 95)
  var baseSpeed = (78 + random(state) * 82) * config.speed * (boss ? 0.62 : 1)
  var species = role === "jelly" ? 5 : Math.floor(random(state) * 5)
  state.entityId += 1
  state.entities.push({
    id: state.entityId, role: role, species: species, tier: tier,
    x: facing > 0 ? -radius - 8 : WIDTH + radius + 8,
    y: y, baseY: y, vx: facing * baseSpeed, amplitude: 5 + random(state) * 18,
    frequency: 1.1 + random(state) * 2.2, phase: random(state) * Math.PI * 2,
    age: 0, facing: facing, alive: true, boss: boss,
    worth: 5 + Math.max(0, tier) * 3, radius: radius
  })
}

function collide(aX, aY, aR, bX, bY, bR) {
  var dx = aX - bX, dy = aY - bY
  var reach = aR + bR
  return dx * dx + dy * dy <= reach * reach
}

function nearestThreatDistance(state) {
  var nearest = Infinity
  var pRadius = playerRadius(state)
  for (var i = 0; i < state.entities.length; i++) {
    var entity = state.entities[i]
    if (!entity.alive) continue
    var dangerous = entity.role === "jelly" || (entity.role === "fish" && entity.tier >= state.player.tier)
    if (!dangerous) continue
    var dx = entity.x - state.player.x
    var dy = entity.y - state.player.y
    var surfaceDistance = Math.sqrt(dx * dx + dy * dy) - pRadius - entity.radius
    nearest = Math.min(nearest, surfaceDistance)
  }
  return nearest
}

function isThreatNear(state, distance) {
  return state.phase === "playing" && nearestThreatDistance(state) <= Math.max(0, number(distance, 110))
}

function hitPlayer(state, events) {
  if (state.player.invulnerable > 0) return
  state.player.hearts -= 1
  state.player.invulnerable = 1.25
  state.player.vx = -state.player.facing * 260
  state.player.vy = -120
  state.frenzy = 0
  state.multiplier = 1
  state.stageGrowth = Math.max(0, state.stageGrowth - 12)
  events.hurt = true
  if (state.player.hearts <= 0) {
    state.phase = "gameover"
    events.gameover = true
  }
}

function eatFish(state, entity, events) {
  entity.alive = false
  state.totalEaten += 1
  state.frenzy = FRENZY_WINDOW
  state.multiplier = Math.min(5, state.multiplier + (state.totalEaten === 1 ? 0 : 1))
  state.bestMultiplier = Math.max(state.bestMultiplier, state.multiplier)
  var gain = entity.worth
  state.stageGrowth += gain
  state.score += gain * 10 * state.multiplier
  events.eaten += 1

  var config = stageConfig(state)
  var progress = clamp(state.stageGrowth / config.goal, 0, 1)
  var desiredTier = config.startTier + Math.min(2, Math.floor(progress * 3))
  if (desiredTier > state.player.tier) {
    state.player.tier = desiredTier
    events.grow = true
  }
}

function finishStage(state, events) {
  state.entities = []
  state.transition = 0
  if (state.mode === "campaign" && state.stage >= STAGES.length) {
    state.phase = "campaignComplete"
    state.campaignUnlocked = true
    state.score += 2500
    events.campaign = true
  } else {
    state.phase = "stageSummary"
    state.score += 350 * state.stage
    events.stage = true
  }
}

function continueStage(state) {
  var next = cloneState(state)
  if (next.phase !== "stageSummary") return next
  next.stage += 1
  next.stageGrowth = 0
  next.frenzy = 0
  next.multiplier = 1
  next.entities = []
  next.spawnTimer = 0
  next.player.x = WIDTH / 2
  next.player.y = HEIGHT / 2 + 20
  next.player.vx = 0
  next.player.vy = 0
  next.player.tier = stageConfig(next).startTier
  next.player.invulnerable = 0
  next.player.dashCooldown = 0
  next.phase = "countdown"
  next.countdown = 1.8
  return next
}

function step(state, seconds) {
  var next = cloneState(state)
  var events = { eaten: 0, hurt: false, grow: false, stage: false, campaign: false, gameover: false }
  var dt = clamp(number(seconds, 0), 0, 0.034)

  if (next.phase === "countdown") {
    next.countdown -= dt
    if (next.countdown <= 0) next.phase = "playing"
    return { state: next, events: events }
  }
  if (next.phase !== "playing") return { state: next, events: events }

  next.elapsed += dt
  next.player.invulnerable = Math.max(0, next.player.invulnerable - dt)
  next.player.dashCooldown = Math.max(0, next.player.dashCooldown - dt)
  next.player.dashTime = Math.max(0, next.player.dashTime - dt)
  next.player.tail += dt * (next.player.dashTime > 0 ? 24 : 11)

  if (next.frenzy > 0) {
    next.frenzy -= dt
    if (next.frenzy <= 0) { next.frenzy = 0; next.multiplier = 1 }
  }

  if (next.player.targetActive && next.player.dashTime <= 0) {
    var tx = next.player.targetX - next.player.x
    var ty = next.player.targetY - next.player.y
    var distance = Math.sqrt(tx * tx + ty * ty)
    if (distance > 3) {
      var pull = Math.min(1, distance / 90)
      next.player.vx += tx / distance * 590 * pull * dt
      next.player.vy += ty / distance * 590 * pull * dt
    }
  }

  var drag = Math.pow(next.player.dashTime > 0 ? 0.33 : 0.055, dt)
  next.player.vx *= drag
  next.player.vy *= drag
  var maxSpeed = next.player.dashTime > 0 ? 650 : 275
  var velocity = Math.sqrt(next.player.vx * next.player.vx + next.player.vy * next.player.vy)
  if (velocity > maxSpeed) {
    next.player.vx = next.player.vx / velocity * maxSpeed
    next.player.vy = next.player.vy / velocity * maxSpeed
  }
  next.player.x = clamp(next.player.x + next.player.vx * dt, 22, WIDTH - 22)
  next.player.y = clamp(next.player.y + next.player.vy * dt, HUD_HEIGHT + 22, FLOOR_Y - 18)
  if (Math.abs(next.player.vx) > 8) next.player.facing = next.player.vx >= 0 ? 1 : -1

  var config = stageConfig(next)
  next.spawnTimer -= dt
  if (next.spawnTimer <= 0 && next.entities.length < (config.boss ? 13 : 11)) {
    spawnFish(next)
    next.spawnTimer = config.spawnRate * (0.7 + random(next) * 0.65)
  }

  var pRadius = playerRadius(next)
  for (var i = 0; i < next.entities.length; i++) {
    var entity = next.entities[i]
    if (!entity.alive) continue
    entity.age += dt
    entity.x += entity.vx * dt
    entity.y = entity.baseY + Math.sin(entity.age * entity.frequency + entity.phase) * entity.amplitude
    if (collide(next.player.x, next.player.y, pRadius * 0.70, entity.x, entity.y, entity.radius * 0.72)) {
      if (entity.role === "fish" && entity.tier < next.player.tier) eatFish(next, entity, events)
      else {
        hitPlayer(next, events)
        if (!entity.boss) entity.alive = false
      }
    }
  }
  next.entities = next.entities.filter(function(entity) {
    return entity.alive && entity.x > -entity.radius - 80 && entity.x < WIDTH + entity.radius + 80
  })

  if (next.phase === "playing" && next.stageGrowth >= config.goal) finishStage(next, events)
  return { state: next, events: events }
}

function growthPercent(state) {
  return Math.round(clamp(state.stageGrowth / stageConfig(state).goal, 0, 1) * 100)
}

function parsePreferences(raw) {
  var defaults = { version: 1, bestScore: 0, furthestStage: 0, campaignCleared: false, endlessBest: 0, muted: false }
  if (!raw) return defaults
  try {
    var value = JSON.parse(raw)
    return {
      version: 1,
      bestScore: Math.max(0, Math.floor(number(value.bestScore, 0))),
      furthestStage: Math.max(0, Math.floor(number(value.furthestStage, 0))),
      campaignCleared: value.campaignCleared === true,
      endlessBest: Math.max(0, Math.floor(number(value.endlessBest, 0))),
      muted: value.muted === true
    }
  } catch (error) { return defaults }
}

function serializePreferences(preferences) {
  var value = preferences || {}
  return JSON.stringify({
    version: 1,
    bestScore: Math.max(0, Math.floor(number(value.bestScore, 0))),
    furthestStage: Math.max(0, Math.floor(number(value.furthestStage, 0))),
    campaignCleared: value.campaignCleared === true,
    endlessBest: Math.max(0, Math.floor(number(value.endlessBest, 0))),
    muted: value.muted === true
  }, null, 2) + "\n"
}

if (typeof module !== "undefined") module.exports = {
  WIDTH: WIDTH, HEIGHT: HEIGHT, HUD_HEIGHT: HUD_HEIGHT, FLOOR_Y: FLOOR_Y,
  MAX_HEARTS: MAX_HEARTS, DASH_COOLDOWN: DASH_COOLDOWN, FRENZY_WINDOW: FRENZY_WINDOW,
  STAGES: STAGES, initialState: initialState, startGame: startGame, stageConfig: stageConfig,
  radiusForTier: radiusForTier, playerRadius: playerRadius, setTarget: setTarget,
  steer: steer, dash: dash, pause: pause, spawnFish: spawnFish, continueStage: continueStage,
  step: step, growthPercent: growthPercent, nearestThreatDistance: nearestThreatDistance,
  isThreatNear: isThreatNear,
  parsePreferences: parsePreferences, serializePreferences: serializePreferences
}
