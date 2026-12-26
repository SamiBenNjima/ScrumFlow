import { z } from 'zod'

export const attachment = z.object({ filename: z.string(), contentType: z.string(), contents: z.string() })
export type Attachment = z.infer<typeof attachment>

export async function encodeFile(file: File): Promise<Attachment> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let contents = ''
  for (let i = 0; i < bytes.length; i += 8192) contents += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { filename: file.name, contentType: file.type, contents: btoa(contents) }
}

export function fileBlob(file: Attachment) {
  const bytes = Uint8Array.from(atob(file.contents), c => c.charCodeAt(0))
  return new Blob([bytes], { type: file.contentType })
}
