import { download, fileName } from '../io/share.ts'
import { board, say, ui } from './state.ts'

let recorder: MediaRecorder | null = null

/** Records the screen, with the microphone when it is allowed. The file never leaves this computer. */
export async function startRecording(): Promise<void> {
  if (!navigator.mediaDevices?.getDisplayMedia) { say('This browser cannot record the screen. Try Chrome, Edge or Firefox on a computer, over https or on localhost.', true); return }
  const tracks: MediaStreamTrack[] = []
  try {
    const screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions)
    tracks.push(...screen.getTracks())
    try { tracks.push(...(await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })).getTracks()) } catch { say('Recording without sound, because the microphone is not available.') }
    const type = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'].find((each) => MediaRecorder.isTypeSupported(each))
    const chunks: Blob[] = []
    recorder = new MediaRecorder(new MediaStream(tracks), type ? { mimeType: type } : undefined)
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    recorder.onstop = () => {
      tracks.forEach((track) => track.stop())
      ui.set({ recording: false })
      const kind = recorder?.mimeType || 'video/webm'
      recorder = null
      if (chunks.length) { download(new Blob(chunks, { type: kind }), fileName(board.doc.title, kind.includes('mp4') ? 'mp4' : 'webm')); say('Recording saved to your downloads.') }
    }
    // Ending the capture from the browser's own bar must also finish the file.
    screen.getVideoTracks()[0].onended = stopRecording
    recorder.start(1000)
    ui.set({ recording: true })
  } catch (error) {
    tracks.forEach((track) => track.stop())
    if ((error as Error).name !== 'NotAllowedError') say('The recording could not start.', true)
  }
}
export function stopRecording() { if (recorder && recorder.state !== 'inactive') recorder.stop() }
