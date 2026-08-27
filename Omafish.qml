import QtQuick
import QtMultimedia
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import qs.Commons
import "GameLogic.js" as Game

Item {
  id: root

  property var shell: null
  property var manifest: null
  property bool opened: false
  property var game: Game.initialState(Date.now(), false)
  property var preferences: ({ version: 1, bestScore: 0, furthestStage: 0, campaignCleared: false, endlessBest: 0, muted: false })
  property bool preferencesLoaded: false
  property double lastTick: 0
  property bool leftHeld: false
  property bool rightHeld: false
  property bool upHeld: false
  property bool downHeld: false

  readonly property string pluginId: "io.github.doctor.omafish"
  readonly property string homeDir: Quickshell.env("HOME")
  readonly property string stateHome: Quickshell.env("XDG_STATE_HOME") || (homeDir + "/.local/state")
  readonly property string stateDir: stateHome + "/omafish"
  readonly property string statePath: stateDir + "/state.json"
  readonly property string stateReader: decodeURIComponent(Qt.resolvedUrl("tools/read-state.py").toString().replace(/^file:\/\//, ""))

  readonly property color ink: Color.foreground
  readonly property color night: Color.background
  readonly property color accent: Color.accent
  readonly property color danger: Color.urgent
  readonly property color waterLight: Qt.tint(Color.background, Qt.rgba(Color.accent.r, Color.accent.g, Color.accent.b, 0.34))
  readonly property color waterMid: Qt.tint(Color.background, Qt.rgba(Color.foreground.r, Color.foreground.g, Color.foreground.b, 0.12))
  readonly property color foam: Qt.rgba(Color.foreground.r, Color.foreground.g, Color.foreground.b, 0.48)

  function open(payloadJson) {
    opened = true
    game = Game.initialState(Date.now(), preferences.campaignCleared)
    lastTick = Date.now()
    clearMovement()
    Qt.callLater(function() { keyCatcher.forceActiveFocus() })
    playfield.requestPaint()
  }

  function close() {
    syncRecords()
    opened = false
    clearMovement()
    savePreferencesNow()
  }

  function dismiss() {
    close()
    if (shell && typeof shell.hide === "function") shell.hide(pluginId)
  }

  function toggle() {
    if (opened) dismiss()
    else open("{}")
  }

  function clearMovement() {
    leftHeld = false; rightHeld = false; upHeld = false; downHeld = false
  }

  function start(mode) {
    if (mode === "endless" && !preferences.campaignCleared) return
    game = Game.startGame(Date.now() ^ Math.floor(Math.random() * 0x7fffffff), mode, preferences.campaignCleared)
    lastTick = Date.now()
    startSound.play()
    playfield.requestPaint()
  }

  function act() {
    if (game.phase === "ready" || game.phase === "gameover") start("campaign")
    else if (game.phase === "stageSummary") {
      game = Game.continueStage(game)
      stageSound.play()
    } else if (game.phase === "campaignComplete") {
      syncRecords()
      game = Game.initialState(Date.now(), true)
    } else return
    lastTick = Date.now()
    playfield.requestPaint()
  }

  function doDash(dx, dy) {
    var result = Game.dash(game, dx, dy)
    game = result.state
    if (result.events.dash) dashSound.play()
    playfield.requestPaint()
  }

  function togglePause() {
    if (game.phase !== "playing" && game.phase !== "countdown" && game.phase !== "paused") return
    game = Game.pause(game)
    lastTick = Date.now()
    clearMovement()
    playfield.requestPaint()
  }

  function toggleMute() {
    updatePreferences({ muted: !preferences.muted })
    playfield.requestPaint()
  }

  function restart() {
    syncRecords()
    game = Game.initialState(Date.now(), preferences.campaignCleared)
    clearMovement()
    playfield.requestPaint()
  }

  function updatePreferences(changes) {
    preferences = {
      version: 1,
      bestScore: changes.bestScore === undefined ? preferences.bestScore : changes.bestScore,
      furthestStage: changes.furthestStage === undefined ? preferences.furthestStage : changes.furthestStage,
      campaignCleared: changes.campaignCleared === undefined ? preferences.campaignCleared : changes.campaignCleared,
      endlessBest: changes.endlessBest === undefined ? preferences.endlessBest : changes.endlessBest,
      muted: changes.muted === undefined ? preferences.muted : changes.muted
    }
    scheduleSave()
  }

  function syncRecords() {
    updatePreferences({
      bestScore: game.mode === "campaign" ? Math.max(preferences.bestScore, game.score) : preferences.bestScore,
      furthestStage: game.mode === "campaign" ? Math.max(preferences.furthestStage, game.stage) : preferences.furthestStage,
      campaignCleared: preferences.campaignCleared || game.campaignUnlocked,
      endlessBest: game.mode === "endless" ? Math.max(preferences.endlessBest, game.score) : preferences.endlessBest
    })
  }

  function tick() {
    if (!opened) return
    var now = Date.now()
    var dt = (now - lastTick) / 1000
    lastTick = now

    if (game.phase === "playing") {
      var dx = (rightHeld ? 1 : 0) - (leftHeld ? 1 : 0)
      var dy = (downHeld ? 1 : 0) - (upHeld ? 1 : 0)
      if (dx || dy) game = Game.steer(game, dx, dy, dt)
    }

    var result = Game.step(game, dt)
    game = result.state
    if (result.events.eaten > 0) eatSound.play()
    if (result.events.hurt) hurtSound.play()
    if (result.events.grow) growSound.play()
    if (result.events.stage) { syncRecords(); stageSound.play() }
    if (result.events.campaign) { syncRecords(); winSound.play() }
    if (result.events.gameover) { syncRecords(); loseSound.play() }
    playfield.requestPaint()
  }

  function scheduleSave() { if (preferencesLoaded) saveTimer.restart() }

  function loadPreferences(raw) {
    if (preferencesLoaded) return
    preferences = Game.parsePreferences(raw)
    preferencesLoaded = true
    game = Game.initialState(Date.now(), preferences.campaignCleared)
  }

  function savePreferencesNow() {
    if (!preferencesLoaded) return
    preferencesFile.setText(Game.serializePreferences(preferences))
  }

  Process {
    id: ensureStateDir
    command: ["mkdir", "-p", root.stateDir]
    onExited: safeStateReader.running = true
  }

  Process {
    id: safeStateReader
    command: ["python3", root.stateReader, root.statePath]
    stdout: StdioCollector {
      onStreamFinished: root.loadPreferences(text)
    }
    onExited: function(exitCode) {
      if (exitCode !== 0) root.loadPreferences("")
    }
  }

  FileView {
    id: preferencesFile
    path: root.statePath
    preload: false
    watchChanges: false
    atomicWrites: true
    printErrors: false
  }

  Timer { id: saveTimer; interval: 180; repeat: false; onTriggered: root.savePreferencesNow() }
  Timer { interval: 16; repeat: true; running: root.opened; onTriggered: root.tick() }

  SoundEffect { id: eatSound; source: Qt.resolvedUrl("assets/eat.wav"); volume: root.preferences.muted ? 0 : 0.30 }
  SoundEffect { id: hurtSound; source: Qt.resolvedUrl("assets/hurt.wav"); volume: root.preferences.muted ? 0 : 0.38 }
  SoundEffect { id: growSound; source: Qt.resolvedUrl("assets/grow.wav"); volume: root.preferences.muted ? 0 : 0.32 }
  SoundEffect { id: dashSound; source: Qt.resolvedUrl("assets/dash.wav"); volume: root.preferences.muted ? 0 : 0.24 }
  SoundEffect { id: stageSound; source: Qt.resolvedUrl("assets/stage.wav"); volume: root.preferences.muted ? 0 : 0.30 }
  SoundEffect { id: startSound; source: Qt.resolvedUrl("assets/start.wav"); volume: root.preferences.muted ? 0 : 0.25 }
  SoundEffect { id: winSound; source: Qt.resolvedUrl("assets/win.wav"); volume: root.preferences.muted ? 0 : 0.34 }
  SoundEffect { id: loseSound; source: Qt.resolvedUrl("assets/lose.wav"); volume: root.preferences.muted ? 0 : 0.30 }

  Component.onCompleted: ensureStateDir.running = true

  PanelWindow {
    id: panel
    visible: root.opened
    anchors { top: true; right: true; bottom: true; left: true }
    color: "transparent"
    exclusionMode: ExclusionMode.Ignore
    WlrLayershell.namespace: "omafish"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

    Rectangle { anchors.fill: parent; color: Qt.rgba(0, 0, 0, 0.80) }
    MouseArea { anchors.fill: parent; onClicked: root.dismiss() }

    Item {
      id: gameFrame
      width: Game.WIDTH
      height: Game.HEIGHT
      anchors.centerIn: parent
      scale: Math.min(1, (panel.width - 40) / width, (panel.height - 40) / height)

      Rectangle {
        anchors.fill: parent
        color: root.night
        border.color: Qt.rgba(root.ink.r, root.ink.g, root.ink.b, 0.62)
        border.width: 2
        radius: 7
      }

      Canvas {
        id: playfield
        anchors.fill: parent

        function text(ctx, value, x, y, size, align, color) {
          ctx.save()
          ctx.font = "bold " + size + "px monospace"
          ctx.textAlign = align || "center"
          ctx.textBaseline = "middle"
          ctx.lineWidth = Math.max(2, Math.floor(size / 9))
          ctx.strokeStyle = root.night
          ctx.strokeText(value, x, y)
          ctx.fillStyle = color || root.ink
          ctx.fillText(value, x, y)
          ctx.restore()
        }

        function block(ctx, x, y, w, h, color) {
          ctx.fillStyle = color
          ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
        }

        function drawBackground(ctx) {
          var config = Game.stageConfig(root.game)
          block(ctx, 0, 0, width, height, root.night)
          block(ctx, 0, Game.HUD_HEIGHT, width, height - Game.HUD_HEIGHT, root.waterLight)
          if (config.biome === "sunset") {
            block(ctx, 0, Game.HUD_HEIGHT, width, 175, Qt.rgba(root.danger.r, root.danger.g, root.danger.b, 0.13))
            block(ctx, 0, 245, width, 250, root.waterMid)
          } else if (config.biome === "deep") {
            block(ctx, 0, Game.HUD_HEIGHT, width, 145, root.waterMid)
            block(ctx, 0, 215, width, 355, Qt.rgba(root.night.r, root.night.g, root.night.b, 0.56))
          } else {
            block(ctx, 0, Game.HUD_HEIGHT, width, 125, Qt.rgba(root.ink.r, root.ink.g, root.ink.b, 0.07))
          }

          ctx.globalAlpha = 0.17
          block(ctx, 90, Game.HUD_HEIGHT, 55, 385, root.ink)
          block(ctx, 365, Game.HUD_HEIGHT, 32, 420, root.ink)
          block(ctx, 722, Game.HUD_HEIGHT, 68, 370, root.ink)
          ctx.globalAlpha = 1

          for (var i = 0; i < 17; i++) {
            var bx = (i * 149 + Math.floor(root.game.elapsed * (8 + i % 4))) % 1000 - 20
            var by = Game.HUD_HEIGHT + 28 + (i * 73) % 420
            var bs = 2 + (i % 3) * 2
            block(ctx, bx, by, bs, bs, root.foam)
          }

          block(ctx, 0, Game.FLOOR_Y, width, height - Game.FLOOR_Y, root.night)
          block(ctx, 0, Game.FLOOR_Y, width, 5, root.accent)
          for (var c = 0; c < 14; c++) {
            var cx = 20 + c * 73
            var ch = 12 + (c * 19) % 38
            block(ctx, cx, Game.FLOOR_Y - ch, 7, ch, c % 3 === 0 ? root.danger : root.accent)
            block(ctx, cx - 5, Game.FLOOR_Y - ch, 17, 6, c % 3 === 0 ? root.danger : root.accent)
          }
        }

        function drawFish(ctx, fish, player) {
          var radius = player ? Game.playerRadius(root.game) : fish.radius
          var scale = radius / 22
          var facing = player ? root.game.player.facing : fish.facing
          var species = player ? 0 : fish.species
          var goofAge = player ? root.game.elapsed % 8.5 : 0
          var scared = player && Game.isThreatNear(root.game, 110)
          var goofy = player && !scared && root.game.phase === "playing" && goofAge > 7.1
          var expressive = goofy || scared
          var goofTime = goofy ? goofAge - 7.1 : 0
          var motionTime = scared ? root.game.elapsed : goofTime
          var tailKick = expressive ? Math.round(Math.sin(motionTime * (scared ? 34 : 22)) * (scared ? 5 : 4)) : 0
          var blink = player && root.game.player.invulnerable > 0 && Math.floor(root.game.player.invulnerable * 12) % 2 === 0
          if (blink) return
          ctx.save()
          ctx.translate(Math.round(fish.x), Math.round(fish.y))
          if (scared) ctx.translate(Math.sin(motionTime * 47) * 2, Math.cos(motionTime * 39) * 1.5)
          if (expressive) ctx.rotate(Math.sin(motionTime * (scared ? 31 : 20)) * (scared ? 0.13 : 0.10))
          ctx.scale(facing * scale, scale)

          var body = player ? root.accent : (species % 3 === 0 ? root.ink : species % 3 === 1 ? root.accent : root.danger)
          var detail = player ? root.ink : root.night
          if (!player && fish.boss) body = root.danger

          block(ctx, -18, -10, 31, 21, body)
          block(ctx, -12, -15, 19, 31, body)
          block(ctx, 10, -7, 10, 15, body)
          block(ctx, 18, -4, 6, 9, body)
          block(ctx, -27, -13 + tailKick, 10, 10, body)
          block(ctx, -30, 4 - tailKick, 13, 10, body)
          if (species === 1 || (!player && fish.boss)) {
            block(ctx, -7, -19, 9, 7, body)
            block(ctx, -5, 13, 10, 7, body)
          }
          if (species === 2) {
            block(ctx, -14, -4, 7, 4, detail)
            block(ctx, -3, 4, 9, 4, detail)
          }
          if (species === 3) {
            block(ctx, -17, -9, 4, 20, detail)
            block(ctx, -7, -13, 4, 27, detail)
          }
          if (expressive) {
            // A nearby threat causes panic; otherwise this is an idle goofy face.
            block(ctx, 6, -10, 8, 8, root.ink)
            block(ctx, 10, -7, 3, 3, root.night)
            block(ctx, 18, -2, 7, 8, root.night)
            block(ctx, 21, 3, 4, 3, root.danger)
          } else {
            block(ctx, 8, -7, 4, 4, detail)
            block(ctx, 19, 1, 5, 3, detail)
          }
          if (player && root.game.player.dashTime > 0) {
            block(ctx, -46, -6, 13, 4, root.foam)
            block(ctx, -41, 5, 8, 3, root.foam)
          }
          ctx.restore()

          if (expressive) {
            var bubbleX = fish.x + facing * radius * 1.35
            var bubbleY = fish.y - radius * 0.30
            var bubbleTime = scared ? root.game.elapsed % 1.1 : goofTime
            var drift = bubbleTime * radius * 0.55
            block(ctx, bubbleX + facing * drift, bubbleY - drift, 5, 5, root.foam)
            block(ctx, bubbleX + facing * (8 + drift * 0.65), bubbleY - 12 - drift * 0.7, 3, 3, root.foam)
            block(ctx, bubbleX + facing * (2 + drift * 0.35), bubbleY - 21 - drift * 0.45, 2, 2, root.foam)
            if (scared) {
              block(ctx, fish.x - facing * radius * 0.3, fish.y - radius * 1.35, 4, 7, root.danger)
              block(ctx, fish.x - facing * radius * 0.18, fish.y - radius * 1.58, 3, 4, root.danger)
            }
          }
        }

        function drawJelly(ctx, jelly) {
          var scale = jelly.radius / 20
          ctx.save()
          ctx.translate(Math.round(jelly.x), Math.round(jelly.y))
          ctx.scale(scale, scale)
          block(ctx, -14, -11, 28, 15, root.danger)
          block(ctx, -10, -16, 20, 7, root.danger)
          block(ctx, -12, 4, 5, 17, root.danger)
          block(ctx, -2, 4, 5, 24, root.danger)
          block(ctx, 8, 4, 5, 17, root.danger)
          block(ctx, -7, -8, 4, 4, root.night)
          block(ctx, 6, -8, 4, 4, root.night)
          ctx.restore()
        }

        function drawHud(ctx) {
          var config = Game.stageConfig(root.game)
          block(ctx, 0, 0, width, Game.HUD_HEIGHT, Qt.rgba(root.night.r, root.night.g, root.night.b, 0.91))
          text(ctx, "OMAFISH", 22, 22, 20, "left", root.accent)
          text(ctx, root.game.mode === "endless" ? "ENDLESS " + root.game.stage : "STAGE " + root.game.stage + "/6", 22, 48, 12, "left")
          text(ctx, "SCORE " + root.game.score, width / 2, 21, 20)
          text(ctx, config.name, width / 2, 48, 11, "center", root.foam)

          var hearts = ""
          for (var h = 0; h < Game.MAX_HEARTS; h++) hearts += h < root.game.player.hearts ? "♥ " : "♡ "
          text(ctx, hearts, width - 22, 21, 17, "right", root.danger)
          text(ctx, "FRENZY x" + root.game.multiplier, width - 22, 48, 12, "right", root.game.multiplier > 1 ? root.accent : root.ink)

          var barX = 250, barY = 57, barW = 460
          block(ctx, barX, barY, barW, 7, Qt.rgba(root.ink.r, root.ink.g, root.ink.b, 0.20))
          block(ctx, barX, barY, barW * Game.growthPercent(root.game) / 100, 7, root.accent)
        }

        function panelBox(ctx, top, boxHeight) {
          block(ctx, 190, top, width - 380, boxHeight, Qt.rgba(root.night.r, root.night.g, root.night.b, 0.91))
          ctx.strokeStyle = Qt.rgba(root.ink.r, root.ink.g, root.ink.b, 0.58)
          ctx.lineWidth = 2
          ctx.strokeRect(190, top, width - 380, boxHeight)
        }

        function drawOverlay(ctx) {
          if (root.game.phase === "ready") {
            panelBox(ctx, 135, root.preferences.campaignCleared ? 330 : 300)
            text(ctx, "OMAFISH", width / 2, 190, 50, "center", root.accent)
            text(ctx, "EAT SMALL. DODGE BIG. GROW WILD.", width / 2, 240, 15)
            text(ctx, "ENTER / CLICK — CAMPAIGN", width / 2, 302, 17, "center", root.danger)
            if (root.preferences.campaignCleared)
              text(ctx, "E — ENDLESS CURRENT", width / 2, 338, 15, "center", root.accent)
            else
              text(ctx, "CLEAR THE ABYSS TO UNLOCK ENDLESS", width / 2, 338, 12, "center", root.foam)
            text(ctx, "SWIM: MOUSE OR WASD  •  DASH: CLICK OR SPACE", width / 2, 393, 12)
            text(ctx, "P PAUSE  •  M MUTE  •  ESC CLOSE", width / 2, 426, 11)
          } else if (root.game.phase === "countdown") {
            panelBox(ctx, 215, 165)
            text(ctx, Game.stageConfig(root.game).name, width / 2, 257, 20, "center", root.accent)
            text(ctx, String(Math.max(1, Math.ceil(root.game.countdown))), width / 2, 320, 52)
            text(ctx, Game.stageConfig(root.game).boss ? "SOMETHING HUGE IS HUNTING..." : "FIND THE SMALL FRY", width / 2, 360, 12, "center", root.danger)
          } else if (root.game.phase === "paused") {
            panelBox(ctx, 220, 150)
            text(ctx, "CURRENT PAUSED", width / 2, 270, 34, "center", root.accent)
            text(ctx, "PRESS P TO DIVE BACK IN", width / 2, 330, 13)
          } else if (root.game.phase === "stageSummary") {
            panelBox(ctx, 175, 235)
            text(ctx, "WATERS CLEARED", width / 2, 220, 32, "center", root.accent)
            text(ctx, "SCORE " + root.game.score + "  •  FISH " + root.game.totalEaten, width / 2, 276, 17)
            text(ctx, "BEST FRENZY x" + root.game.bestMultiplier, width / 2, 316, 14)
            text(ctx, "CLICK / ENTER FOR THE NEXT CURRENT", width / 2, 373, 13, "center", root.danger)
          } else if (root.game.phase === "gameover") {
            panelBox(ctx, 165, 270)
            text(ctx, "LOST TO THE DEEP", width / 2, 214, 34, "center", root.danger)
            text(ctx, "SCORE " + root.game.score, width / 2, 273, 24)
            text(ctx, "STAGE " + root.game.stage + "  •  FISH " + root.game.totalEaten, width / 2, 316, 15)
            text(ctx, "BEST FRENZY x" + root.game.bestMultiplier, width / 2, 350, 14)
            text(ctx, "CLICK / ENTER TO TRY AGAIN", width / 2, 402, 14, "center", root.accent)
          } else if (root.game.phase === "campaignComplete") {
            panelBox(ctx, 145, 320)
            text(ctx, "RULER OF THE ABYSS", width / 2, 195, 34, "center", root.accent)
            text(ctx, "THE MIDNIGHT MOUTH BLINKED FIRST", width / 2, 242, 13)
            text(ctx, "FINAL SCORE " + root.game.score, width / 2, 292, 23, "center", root.danger)
            text(ctx, "ENDLESS CURRENT UNLOCKED", width / 2, 343, 17, "center", root.accent)
            text(ctx, "PRESS ENTER — THEN E TO DIVE FOREVER", width / 2, 408, 13)
          }
        }

        onPaint: {
          var ctx = getContext("2d")
          ctx.reset()
          ctx.imageSmoothingEnabled = false
          drawBackground(ctx)
          for (var i = 0; i < root.game.entities.length; i++) {
            var entity = root.game.entities[i]
            if (entity.role === "jelly") drawJelly(ctx, entity)
            else drawFish(ctx, entity, false)
          }
          drawFish(ctx, root.game.player, true)
          drawHud(ctx)
          drawOverlay(ctx)
          text(ctx, root.preferences.muted ? "MUTED" : "SOUND ON", 12, height - 11, 10, "left")
          var dashReady = root.game.player.dashCooldown <= 0 ? "DASH READY" : "DASH " + Math.ceil(root.game.player.dashCooldown * 10) / 10
          text(ctx, dashReady, width - 12, height - 11, 10, "right", root.game.player.dashCooldown <= 0 ? root.accent : root.ink)
        }
      }

      MouseArea {
        anchors.fill: parent
        hoverEnabled: true
        cursorShape: root.game.phase === "playing" ? Qt.BlankCursor : Qt.PointingHandCursor
        onPositionChanged: function(mouse) {
          if (root.game.phase === "playing") {
            root.game = Game.setTarget(root.game, mouse.x, mouse.y, true)
            playfield.requestPaint()
          }
        }
        onPressed: function(mouse) {
          keyCatcher.forceActiveFocus()
          if (root.game.phase === "playing") root.doDash(mouse.x - root.game.player.x, mouse.y - root.game.player.y)
          else root.act()
          mouse.accepted = true
        }
      }

      Item {
        id: keyCatcher
        anchors.fill: parent
        focus: true

        Keys.priority: Keys.BeforeItem
        Keys.onPressed: function(event) {
          if (event.isAutoRepeat && (event.key === Qt.Key_Space || event.key === Qt.Key_Return || event.key === Qt.Key_Enter)) {
            event.accepted = true
            return
          }
          if (event.key === Qt.Key_Escape) root.dismiss()
          else if (event.key === Qt.Key_P) root.togglePause()
          else if (event.key === Qt.Key_M) root.toggleMute()
          else if (event.key === Qt.Key_R) root.restart()
          else if (event.key === Qt.Key_E && root.game.phase === "ready") root.start("endless")
          else if (event.key === Qt.Key_Left || event.key === Qt.Key_A) root.leftHeld = true
          else if (event.key === Qt.Key_Right || event.key === Qt.Key_D) root.rightHeld = true
          else if (event.key === Qt.Key_Up || event.key === Qt.Key_W) root.upHeld = true
          else if (event.key === Qt.Key_Down || event.key === Qt.Key_S) root.downHeld = true
          else if (event.key === Qt.Key_Space) {
            var dx = (root.rightHeld ? 1 : 0) - (root.leftHeld ? 1 : 0)
            var dy = (root.downHeld ? 1 : 0) - (root.upHeld ? 1 : 0)
            if (root.game.phase === "playing") root.doDash(dx, dy)
            else root.act()
          } else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) root.act()
          else return
          event.accepted = true
        }

        Keys.onReleased: function(event) {
          if (event.key === Qt.Key_Left || event.key === Qt.Key_A) root.leftHeld = false
          else if (event.key === Qt.Key_Right || event.key === Qt.Key_D) root.rightHeld = false
          else if (event.key === Qt.Key_Up || event.key === Qt.Key_W) root.upHeld = false
          else if (event.key === Qt.Key_Down || event.key === Qt.Key_S) root.downHeld = false
          else return
          event.accepted = true
        }

        onActiveFocusChanged: {
          if (!activeFocus && root.opened && (root.game.phase === "playing" || root.game.phase === "countdown")) root.togglePause()
        }
      }
    }
  }
}
