const writeString = (view: DataView, offset: number, text: string) => {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i))
  }
}

const floatTo16BitPCM = (output: DataView, offset: number, input: Float32Array) => {
  for (let i = 0; i < input.length; i += 1, offset += 2) {
    const s = Math.max(-1, Math.min(1, input[i]))
    output.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
}

const interleave = (buffers: Float32Array[]) => {
  const length = buffers[0].length
  const result = new Float32Array(length * buffers.length)
  for (let i = 0; i < length; i += 1) {
    for (let channel = 0; channel < buffers.length; channel += 1) {
      result[i * buffers.length + channel] = buffers[channel][i]
    }
  }
  return result
}

export const encodeAudioBufferToWav = (buffer: AudioBuffer): Blob => {
  const numChannels = buffer.numberOfChannels
  const channels: Float32Array[] = []
  for (let i = 0; i < numChannels; i += 1) {
    channels.push(buffer.getChannelData(i))
  }

  const interleaved = interleave(channels)
  const dataLength = interleaved.length * 2
  const bufferLength = 44 + dataLength

  const arrayBuffer = new ArrayBuffer(bufferLength)
  const view = new DataView(arrayBuffer)

  writeString(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataLength, true)
  writeString(view, 8, 'WAVE')
  writeString(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numChannels, true)
  view.setUint32(24, buffer.sampleRate, true)
  view.setUint32(28, buffer.sampleRate * numChannels * 2, true)
  view.setUint16(32, numChannels * 2, true)
  view.setUint16(34, 16, true)
  writeString(view, 36, 'data')
  view.setUint32(40, dataLength, true)

  floatTo16BitPCM(view, 44, interleaved)

  return new Blob([arrayBuffer], { type: 'audio/wav' })
}
