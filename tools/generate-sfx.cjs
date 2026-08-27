const fs = require("node:fs")
const path = require("node:path")

const RATE = 22050
const outDir = path.join(__dirname, "..", "assets")

function seededNoise() {
  let state = 0x0f15f15
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2147483648 - 1
  }
}

function writeWav(name, duration, sample) {
  const count = Math.floor(RATE * duration)
  const dataSize = count * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write("RIFF", 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write("WAVEfmt ", 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(RATE, 24)
  buffer.writeUInt32LE(RATE * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write("data", 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < count; i++) {
    const t = i / RATE
    const value = Math.max(-1, Math.min(1, sample(t, duration)))
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2)
  }
  fs.writeFileSync(path.join(outDir, name), buffer)
}

const noise = seededNoise()

writeWav("eat.wav", 0.13, (t, d) => {
  const f = 520 + 280 * t / d
  return (Math.sin(Math.PI * 2 * f * t) * 0.34 + noise() * 0.05) * Math.pow(1 - t / d, 2)
})

writeWav("hurt.wav", 0.30, (t, d) => {
  const f = 180 - 95 * t / d
  return (Math.sin(Math.PI * 2 * f * t) * 0.42 + noise() * 0.12) * Math.pow(1 - t / d, 1.5)
})

writeWav("grow.wav", 0.42, (t, d) => {
  const f = 300 + 620 * t / d
  return (Math.sin(Math.PI * 2 * f * t) * 0.29 + Math.sin(Math.PI * 4 * f * t) * 0.09) * Math.sin(Math.PI * t / d)
})

writeWav("dash.wav", 0.18, (t, d) => {
  return (noise() * 0.20 + Math.sin(Math.PI * 2 * (240 + 420 * t / d) * t) * 0.18) * Math.pow(1 - t / d, 2)
})

function arpeggio(notes, strength) {
  return (t, d) => {
    const partLength = d / notes.length
    const part = Math.min(notes.length - 1, Math.floor(t / partLength))
    const local = t - part * partLength
    return Math.sin(Math.PI * 2 * notes[part] * t) * Math.exp(-local * 8) * strength
  }
}

writeWav("stage.wav", 0.54, arpeggio([392, 523.25, 659.25], 0.31))
writeWav("start.wav", 0.34, arpeggio([261.63, 392], 0.26))
writeWav("win.wav", 0.82, arpeggio([392, 523.25, 659.25, 783.99, 1046.5], 0.29))
writeWav("lose.wav", 0.62, arpeggio([293.66, 246.94, 196], 0.28))

console.log("Generated eight original OMAFISH sound effects")
